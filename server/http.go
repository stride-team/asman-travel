package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"mime"
	"net/http"
	"net/netip"
	"net/url"
	"os"
	"path"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgconn"
)

type appConfig struct {
	DB               store
	Web              *os.Root
	Preview          bool
	InsecureLoopback bool
	Token            string
	ProxyCIDRs       []netip.Prefix
	Logger           *slog.Logger
	Clock            func() time.Time
}

type app struct {
	appConfig
	api                   *http.ServeMux
	leads, auth, accounts limiter
	passwordSlots         chan struct{}
	mediaSlots            chan struct{}
}

type errorPayload struct {
	Code    string            `json:"code"`
	Message string            `json:"message"`
	Fields  map[string]string `json:"fields,omitempty"`
}

func newApp(cfg appConfig) *app {
	a := &app{appConfig: cfg, api: http.NewServeMux(), leads: limiter{perKey: 8, window: 10 * time.Minute}, auth: limiter{perKey: 15, window: 10 * time.Minute}, accounts: limiter{perKey: 12, window: 15 * time.Minute}, passwordSlots: make(chan struct{}, 4)}
	if a.Clock == nil {
		a.Clock = time.Now
	}
	if a.Logger == nil {
		a.Logger = slog.Default()
	}
	a.api.HandleFunc("/config", method("GET", a.publicConfig))
	a.api.HandleFunc("/tours", method("GET", a.publicTours))
	a.api.HandleFunc("/tours/{slug}", method("GET", a.publicTour))
	a.api.HandleFunc("/leads", method("POST", a.createLead))
	a.api.HandleFunc("/admin/tours", a.admin("editorial", methods(map[string]http.HandlerFunc{"GET": a.adminTours, "POST": a.saveTour})))
	a.api.HandleFunc("/admin/tours/{slug}", a.admin("editorial", methods(map[string]http.HandlerFunc{"GET": a.adminTour, "PUT": a.saveTour, "DELETE": a.deleteTour})))
	a.api.HandleFunc("/admin/leads", a.admin("leads", method("GET", a.adminLeads)))
	a.api.HandleFunc("/admin/leads/{id}", a.admin("leads", method("PATCH", a.updateLeadStatus)))
	a.mediaSlots = make(chan struct{}, 2)
	a.authRoutes()
	a.siteSettingsRoutes()
	a.editorialRoutes()
	a.api.HandleFunc("/", func(w http.ResponseWriter, _ *http.Request) {
		writeErr(w, 404, "not_found", "Адрес API не найден.", nil)
	})
	return a
}

func method(m string, fn http.HandlerFunc) http.HandlerFunc {
	return methods(map[string]http.HandlerFunc{m: fn})
}
func methods(f map[string]http.HandlerFunc) http.HandlerFunc {
	var allow []string
	for _, m := range []string{"GET", "POST", "PUT", "PATCH", "DELETE"} {
		if f[m] != nil {
			allow = append(allow, m)
			if m == "GET" {
				allow = append(allow, "HEAD")
			}
		}
	}
	return func(w http.ResponseWriter, r *http.Request) {
		m := r.Method
		if m == "HEAD" {
			m = "GET"
		}
		if fn := f[m]; fn != nil {
			fn(w, r)
			return
		}
		w.Header().Set("Allow", strings.Join(allow, ", "))
		writeErr(w, 405, "method_not_allowed", "Метод запроса не поддерживается.", nil)
	}
}
func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}
func writeErr(w http.ResponseWriter, status int, code, message string, fields map[string]string) {
	writeJSON(w, status, map[string]any{"error": errorPayload{Code: code, Message: message, Fields: fields}})
}
func decodeJSON(w http.ResponseWriter, r *http.Request, data any, limit int64) bool {
	contentType, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if err != nil || contentType != "application/json" {
		writeErr(w, 415, "unsupported_media", "Ожидается application/json.", nil)
		return false
	}
	r.Body = http.MaxBytesReader(w, r.Body, limit)
	defer r.Body.Close()
	decoder := json.NewDecoder(r.Body)
	decoder.DisallowUnknownFields()
	err = decoder.Decode(data)
	if err == nil {
		if more := decoder.Decode(new(any)); !errors.Is(more, io.EOF) {
			if more != nil {
				err = more
			} else {
				err = errors.New("multiple JSON values")
			}
		}
	}
	if err != nil {
		var large *http.MaxBytesError
		if errors.As(err, &large) {
			writeErr(w, 413, "request_too_large", "Запрос слишком большой.", nil)
		} else {
			writeErr(w, 400, "invalid_json", "Некорректный JSON.", nil)
		}
		return false
	}
	return true
}
func originAllowed(r *http.Request) bool {
	if r.Header.Get("Sec-Fetch-Site") == "cross-site" {
		return false
	}
	v := r.Header.Get("Origin")
	if v == "" {
		return true
	}
	u, err := url.Parse(v)
	return err == nil && (u.Scheme == "https" || u.Scheme == "http") && strings.EqualFold(u.Host, r.Host) && u.Path == "" && u.RawQuery == "" && u.Fragment == "" && u.User == nil
}
func checkOrigin(w http.ResponseWriter, r *http.Request) bool {
	if originAllowed(r) {
		return true
	}
	writeErr(w, 403, "forbidden_origin", "Запрос разрешён только с сайта Asman Travel.", nil)
	return false
}
func limited(w http.ResponseWriter, r *http.Request, l *limiter, a *app) bool {
	ok, wait := allowRate(l, clientAddress(r, a.ProxyCIDRs), a.Clock())
	if ok {
		return false
	}
	w.Header().Set("Retry-After", strconv.Itoa(int((wait+time.Second-1)/time.Second)))
	writeErr(w, 429, "rate_limited", "Слишком много запросов. Попробуйте позже.", nil)
	return true
}
func unavailable(w http.ResponseWriter) {
	writeErr(w, 503, "service_unavailable", "Сервис временно недоступен. Попробуйте позже.", nil)
}
func (a *app) dbReady(parent context.Context) bool {
	if a.DB == nil {
		return false
	}
	ctx, cancel := context.WithTimeout(parent, 900*time.Millisecond)
	defer cancel()
	return a.DB.Ping(ctx) == nil
}
func (a *app) publicConfig(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, 200, map[string]bool{"leadsEnabled": a.dbReady(r.Context())})
}

func (a *app) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	h := w.Header()
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("X-Frame-Options", "DENY")
	if a.Preview {
		h.Set("X-Robots-Tag", "noindex, nofollow")
	}
	h.Set("Referrer-Policy", "strict-origin-when-cross-origin")
	h.Set("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
	// Content edited through the CMS is rendered as text rather than HTML.
	h.Set("Content-Security-Policy", "default-src 'self'; base-uri 'self'; frame-ancestors 'none'; object-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; form-action 'self'")
	if strings.HasPrefix(r.URL.Path, "/admin") {
		h.Set("Cache-Control", "no-store")
		h.Set("X-Robots-Tag", "noindex, nofollow")
	}
	switch r.URL.Path {
	case "/healthz":
		h.Set("Cache-Control", "no-store")
		method("GET", func(w http.ResponseWriter, _ *http.Request) { writeJSON(w, 200, map[string]string{"status": "ok"}) })(w, r)
		return
	case "/readyz":
		h.Set("Cache-Control", "no-store")
		method("GET", func(w http.ResponseWriter, r *http.Request) {
			if a.DB == nil {
				writeErr(w, 503, "db_not_configured", "Подключение базы данных не настроено.", nil)
				return
			}
			if !a.dbReady(r.Context()) {
				unavailable(w)
				return
			}
			writeJSON(w, 200, map[string]string{"status": "ready"})
		})(w, r)
		return
	}
	if r.URL.Path == "/api" || strings.HasPrefix(r.URL.Path, "/api/") {
		h.Set("Cache-Control", "no-store")
		if !a.Preview {
			h.Set("X-Robots-Tag", "noindex")
		}
		apiPath := strings.TrimPrefix(r.URL.Path, "/api")
		if apiPath == "/v1" || strings.HasPrefix(apiPath, "/v1/") {
			apiPath = strings.TrimPrefix(apiPath, "/v1")
		}
		if apiPath == "" {
			apiPath = "/"
		}
		if path.Clean(apiPath) != strings.TrimSuffix(apiPath, "/") && apiPath != "/" {
			writeErr(w, 404, "not_found", "Адрес API не найден.", nil)
			return
		}
		local := r.Clone(r.Context())
		local.URL.Path = apiPath
		local.URL.RawPath = ""
		a.api.ServeHTTP(w, local)
		return
	}
	if r.Method != "GET" && r.Method != "HEAD" {
		h.Set("Allow", "GET, HEAD")
		writeErr(w, 405, "method_not_allowed", "Метод запроса не поддерживается.", nil)
		return
	}
	if strings.HasPrefix(r.URL.Path, "/media/") && a.serveMedia(w, r) {
		return
	}
	a.serveWeb(w, r)
}

func (a *app) publicTours(w http.ResponseWriter, r *http.Request) {
	f, invalid := parseFilter(r.URL.Query())
	if len(invalid) > 0 {
		writeErr(w, 422, "invalid_filters", "Проверьте параметры фильтрации.", invalid)
		return
	}
	list, total := []Tour{}, 0
	if a.DB != nil {
		var err error
		list, total, err = a.DB.ListTours(r.Context(), f)
		if err != nil {
			a.dbFailure(w, "list_tours", err)
			return
		}
	}
	writeJSON(w, 200, map[string]any{"tours": list, "total": total, "page": f.Page, "limit": f.Limit})
}
func (a *app) publicTour(w http.ResponseWriter, r *http.Request) {
	s := r.PathValue("slug")
	if !validSlug(s) || a.DB == nil {
		writeErr(w, 404, "not_found", "Тур не найден или больше недоступен.", nil)
		return
	}
	v, err := a.DB.PublicTour(r.Context(), s)
	if err != nil {
		a.dbFailure(w, "public_tour", err)
		return
	}
	writeJSON(w, 200, map[string]Tour{"tour": v})
}
func (a *app) createLead(w http.ResponseWriter, r *http.Request) {
	if !checkOrigin(w, r) {
		return
	}
	if a.DB == nil {
		unavailable(w)
		return
	}
	if limited(w, r, &a.leads, a) {
		return
	}
	var in LeadInput
	if !decodeJSON(w, r, &in, 8*1024) {
		return
	}
	if e := in.validate(); len(e) > 0 {
		writeErr(w, 422, "validation_failed", "Проверьте поля заявки.", e)
		return
	}
	id, err := a.DB.CreateLead(r.Context(), in)
	if errors.Is(err, errNotFound) {
		writeErr(w, 409, "tour_unavailable", "Тур больше недоступен. Отправьте заявку на подбор другого варианта.", nil)
		return
	}
	if err != nil {
		a.dbFailure(w, "create_lead", err)
		return
	}
	if id <= 0 {
		a.dbFailure(w, "create_lead", errors.New("missing lead ID"))
		return
	}
	writeJSON(w, 201, map[string]int64{"id": id})
}
func (a *app) adminTours(w http.ResponseWriter, r *http.Request) {
	v, err := a.DB.AdminTours(r.Context())
	if err != nil {
		a.dbFailure(w, "admin_tours", err)
		return
	}
	writeJSON(w, 200, map[string][]AdminTour{"tours": v})
}
func (a *app) adminTour(w http.ResponseWriter, r *http.Request) {
	s := r.PathValue("slug")
	if !validSlug(s) {
		writeErr(w, 404, "not_found", "Тур не найден.", nil)
		return
	}
	v, err := a.DB.AdminTour(r.Context(), s)
	if err != nil {
		a.dbFailure(w, "admin_tour", err)
		return
	}
	writeJSON(w, 200, map[string]AdminTour{"tour": v})
}
func (a *app) saveTour(w http.ResponseWriter, r *http.Request) {
	s := r.PathValue("slug")
	if r.Method == "PUT" && !validSlug(s) {
		writeErr(w, 404, "not_found", "Тур не найден.", nil)
		return
	}
	var in TourInput
	if !decodeJSON(w, r, &in, 32*1024) {
		return
	}
	if e := in.validate(a.Clock()); len(e) > 0 {
		writeErr(w, 422, "validation_failed", "Проверьте поля тура.", e)
		return
	}
	v, err := a.DB.SaveTour(r.Context(), s, in)
	if err != nil {
		a.dbFailure(w, "save_tour", err)
		return
	}
	status := 200
	if r.Method == "POST" {
		status = 201
		w.Header().Set("Location", "/api/v1/admin/tours/"+v.Slug)
	}
	writeJSON(w, status, map[string]AdminTour{"tour": v})
}
func (a *app) deleteTour(w http.ResponseWriter, r *http.Request) {
	s := r.PathValue("slug")
	if !validSlug(s) {
		writeErr(w, 404, "not_found", "Тур не найден.", nil)
		return
	}
	if err := a.DB.DeleteTour(r.Context(), s); err != nil {
		a.dbFailure(w, "delete_tour", err)
		return
	}
	w.WriteHeader(204)
}
func (a *app) adminLeads(w http.ResponseWriter, r *http.Request) {
	page, limit := 1, 100
	status := r.URL.Query().Get("status")
	if status != "" && !statuses[status] {
		writeErr(w, 422, "invalid_status", "Неизвестный статус.", nil)
		return
	}
	for _, q := range []struct {
		key   string
		to    *int
		limit int
	}{{"page", &page, 10000}, {"limit", &limit, 200}} {
		v := r.URL.Query().Get(q.key)
		if v == "" {
			continue
		}
		n, err := strconv.Atoi(v)
		if err != nil || n < 1 || n > q.limit {
			writeErr(w, 422, "invalid_pagination", "Проверьте параметры страницы.", nil)
			return
		}
		*q.to = n
	}
	v, err := a.DB.AdminLeads(r.Context(), status, page, limit)
	if err != nil {
		a.dbFailure(w, "admin_leads", err)
		return
	}
	writeJSON(w, 200, map[string]any{"leads": v, "page": page, "limit": limit})
}
func (a *app) updateLeadStatus(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if id <= 0 || err != nil {
		writeErr(w, 404, "not_found", "Заявка не найдена.", nil)
		return
	}
	var in struct {
		Status string `json:"status"`
	}
	if !decodeJSON(w, r, &in, 2*1024) {
		return
	}
	if !statuses[in.Status] {
		writeErr(w, 422, "invalid_status", "Неизвестный статус.", nil)
		return
	}
	v, err := a.DB.UpdateLeadStatus(r.Context(), id, in.Status)
	if err != nil {
		a.dbFailure(w, "update_lead_status", err)
		return
	}
	writeJSON(w, 200, map[string]Lead{"lead": v})
}
func dbErrorClass(err error) string {
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) {
		return "postgres:" + pgErr.Code
	}
	if errors.Is(err, context.Canceled) {
		return "cancelled"
	}
	if errors.Is(err, context.DeadlineExceeded) {
		return "timeout"
	}
	return fmt.Sprintf("%T", err)
}
func (a *app) dbFailure(w http.ResponseWriter, op string, err error) {
	switch {
	case errors.Is(err, errNotFound):
		writeErr(w, 404, "not_found", "Запись не найдена или больше недоступна.", nil)
	case errors.Is(err, errConflict):
		writeErr(w, 409, "conflict", "Запись с таким адресом уже существует.", nil)
	default:
		a.Logger.Error("database request failed", "operation", op, "class", dbErrorClass(err))
		unavailable(w)
	}
}

func (a *app) serveWeb(w http.ResponseWriter, r *http.Request) {
	name := strings.TrimPrefix(path.Clean("/"+r.URL.Path), "/")
	if name == "" {
		name = "index.html"
	}
	if a.Web != nil {
		locale404 := ""
		for _, locale := range []string{"kg/", "en/"} {
			if strings.HasPrefix(name, locale) {
				locale404 = locale + "404/index.html"
				break
			}
		}
		if locale404 != "" && (name == locale404 || name == strings.TrimSuffix(locale404, "/index.html")) && a.serveFile(w, r, locale404, 404) {
			return
		}
		if name == "404.html" && a.serveFile(w, r, name, 404) {
			return
		}
		if a.serveFile(w, r, name, 200) {
			return
		}
		if a.serveFile(w, r, path.Join(name, "index.html"), 200) {
			return
		}
		if a.DB != nil {
			for _, locale := range []string{"", "kg/", "en/"} {
				if slug, ok := strings.CutPrefix(name, locale+"tours/"); ok && validSlug(slug) {
					if _, err := a.DB.PublicTour(r.Context(), slug); err == nil && a.serveFile(w, r, locale+"tour/index.html", 200) {
						return
					}
					break
				}
			}
		}
		if locale404 != "" && a.serveFile(w, r, locale404, 404) {
			return
		}
		if ed, ok := a.DB.(editorialStore); ok {
			for prefix, lang := range map[string]string{"": "ru", "kg/": "ky", "en/": "en"} {
				if slug, ok := strings.CutPrefix(name, prefix+"journal/"); ok && validSlug(slug) {
					row, err := ed.GetEditorial(r.Context(), "articles", slug, true)
					if err == nil && editorialForLang(row, lang).ContentLanguage == lang && a.serveFile(w, r, prefix+"journal/story/index.html", 200) {
						return
					}
					break
				}
			}
		}
		for _, prefix := range []string{"kg/", "en/"} {
			if strings.HasPrefix(name, prefix) && a.serveFile(w, r, prefix+"404/index.html", 404) {
				return
			}
		}

		if a.serveFile(w, r, "404.html", 404) {
			return
		}
		if a.serveFile(w, r, "404/index.html", 404) {
			return
		}
	}
	http.NotFound(w, r)
}
func (a *app) serveFile(w http.ResponseWriter, r *http.Request, name string, status int) bool {
	f, err := a.Web.Open(name)
	if err != nil {
		return false
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil || !info.Mode().IsRegular() {
		return false
	}
	if !strings.HasPrefix(name, "admin/") {
		if strings.HasPrefix(name, "_astro/") {
			w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		} else {
			w.Header().Set("Cache-Control", "no-cache")
		}
	}
	nameExt := path.Ext(name)
	if nameExt == ".webp" {
		w.Header().Set("Content-Type", "image/webp")
	}
	if nameExt == ".avif" {
		w.Header().Set("Content-Type", "image/avif")
	}
	if nameExt == ".woff2" {
		w.Header().Set("Content-Type", "font/woff2")
	}
	if status != 200 {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		if !a.Preview {
			w.Header().Set("X-Robots-Tag", "noindex")
		}
		w.WriteHeader(status)
		if r.Method != "HEAD" {
			_, _ = io.Copy(w, f)
		}
		return true
	}
	http.ServeContent(w, r, path.Base(name), info.ModTime(), f)
	return true
}
