package main

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"image"
	"image/jpeg"
	"image/png"
	"io"
	"mime"
	"net/http"
	"path"
	"regexp"
	"strings"
	"time"
)

var collections = []string{"destinations", "resorts", "hotels", "services", "articles", "reviews"}
var mediaID = regexp.MustCompile(`^[a-f0-9]{32}\.(jpg|png)$`)

func knownCollection(c string) bool {
	for _, v := range collections {
		if c == v {
			return true
		}
	}
	return false
}

type Editorial struct {
	Slug            string `json:"slug"`
	Title           string `json:"title"`
	Summary         string `json:"summary"`
	Body            string `json:"body"`
	Image           string `json:"image"`
	SEOTitle        string `json:"seoTitle"`
	SEODescription  string `json:"seoDescription"`
	ContentLanguage string `json:"contentLanguage,omitempty"`
}
type EditorialInput struct {
	Editorial
	Source              string                          `json:"source"`
	Published           bool                            `json:"published"`
	Translations        map[string]EditorialTranslation `json:"translations,omitempty"`
	PermissionConfirmed bool                            `json:"permissionConfirmed"`
}
type AdminEditorial struct {
	EditorialInput
	ID        int64     `json:"id"`
	UpdatedAt time.Time `json:"updatedAt"`
}
type Media struct {
	ID          int64     `json:"id"`
	Name        string    `json:"name"`
	URL         string    `json:"url"`
	ContentType string    `json:"contentType"`
	Width       int       `json:"width"`
	Height      int       `json:"height"`
	CreatedAt   time.Time `json:"createdAt"`
}
type editorialStore interface {
	ListEditorial(context.Context, string, bool) ([]AdminEditorial, error)
	GetEditorial(context.Context, string, string, bool) (AdminEditorial, error)
	SaveEditorial(context.Context, string, string, EditorialInput) (AdminEditorial, error)
	DeleteEditorial(context.Context, string, string) error
	ListMedia(context.Context) ([]Media, error)
	SaveMedia(context.Context, string, string, int, int, []byte) (Media, error)
	GetMedia(context.Context, string) (Media, []byte, error)
}

func (a *app) editorialRoutes() {
	for _, collection := range collections {
		a.api.HandleFunc("/"+collection, method("GET", func(w http.ResponseWriter, r *http.Request) { a.publicEditorial(w, r, collection, "") }))
		a.api.HandleFunc("/"+collection+"/{slug}", method("GET", func(w http.ResponseWriter, r *http.Request) { a.publicEditorial(w, r, collection, r.PathValue("slug")) }))
	}
	a.api.HandleFunc("/admin/content/{collection}", a.admin("editorial", methods(map[string]http.HandlerFunc{"GET": a.adminEditorial, "POST": a.saveEditorial})))
	a.api.HandleFunc("/admin/content/{collection}/{slug}", a.admin("editorial", methods(map[string]http.HandlerFunc{"GET": a.adminEditorial, "PUT": a.saveEditorial, "DELETE": a.deleteEditorial})))
	a.api.HandleFunc("/admin/media", a.admin("editorial", methods(map[string]http.HandlerFunc{"GET": a.listMedia, "POST": a.uploadMedia})))
}
func (v *EditorialInput) validate(c string) map[string]string {
	e := make(map[string]string)
	for _, value := range []*string{&v.Slug, &v.Title, &v.Summary, &v.Body, &v.Image, &v.SEOTitle, &v.SEODescription, &v.Source} {
		*value = strings.TrimSpace(*value)
	}
	if !validSlug(v.Slug) {
		e["slug"] = "Используйте 2–80 латинских букв, цифр и дефисов."
	}
	for _, f := range []struct {
		k, v     string
		min, max int
		multi    bool
	}{
		{"title", v.Title, 2, 120, false}, {"summary", v.Summary, 0, 500, true}, {"body", v.Body, 0, 18000, true},
		{"image", v.Image, 0, 250, false}, {"seoTitle", v.SEOTitle, 0, 120, false}, {"seoDescription", v.SEODescription, 0, 250, false},
		{"source", v.Source, 0, 500, false},
	} {
		if !validText(f.v, f.min, f.max, f.multi) {
			e[f.k] = "Проверьте длину и символы поля."
		}
	}
	if !isLocalImage(v.Image) {
		e["image"] = "Укажите локальный файл изображения."
	}
	if v.Published {
		if v.Source == "" {
			e["source"] = "Добавьте источник или внутреннее подтверждение."
		}
		if v.Summary == "" && v.Body == "" {
			e["body"] = "Добавьте текст перед публикацией."
		}
		if c == "reviews" && !v.PermissionConfirmed {
			e["permissionConfirmed"] = "Подтвердите согласие клиента на публикацию."
		}
	}
	v.ContentLanguage = ""
	validateTranslations(v.Translations, e)
	return e
}
func (a *app) publicEditorial(w http.ResponseWriter, r *http.Request, collection, slug string) {
	p, ok := a.DB.(editorialStore)
	lang := r.URL.Query().Get("lang")
	if lang == "" {
		lang = "ru"
	}
	if !knownEditorialLanguage(lang) {
		writeErr(w, 422, "invalid_language", "Поддерживаются ru, ky или en.", map[string]string{"lang": "Неизвестный язык."})
		return
	}
	if slug != "" {
		if !ok || !validSlug(slug) {
			writeErr(w, 404, "not_found", "Материал не найден.", nil)
			return
		}
		v, err := p.GetEditorial(r.Context(), collection, slug, true)
		if err != nil {
			a.dbFailure(w, "public_content", err)
			return
		}
		out := editorialForLang(v, lang)
		w.Header().Set("Content-Language", out.ContentLanguage)
		writeJSON(w, 200, map[string]Editorial{"item": out})
		return
	}
	list := make([]Editorial, 0)
	if ok {
		rows, err := p.ListEditorial(r.Context(), collection, true)
		if err != nil {
			a.dbFailure(w, "list_public_content", err)
			return
		}
		for _, v := range rows {
			list = append(list, editorialForLang(v, lang))
		}
	}
	writeJSON(w, 200, map[string][]Editorial{"items": list})
}
func editorialTarget(w http.ResponseWriter, r *http.Request) (string, string, bool) {
	c, s := r.PathValue("collection"), r.PathValue("slug")
	if !knownCollection(c) || (s != "" && !validSlug(s)) {
		writeErr(w, 404, "not_found", "Раздел или материал не найден.", nil)
		return "", "", false
	}
	return c, s, true
}
func (a *app) adminEditorial(w http.ResponseWriter, r *http.Request) {
	p, ok := a.DB.(editorialStore)
	if !ok {
		unavailable(w)
		return
	}
	c, s, ok := editorialTarget(w, r)
	if !ok {
		return
	}
	if s != "" {
		v, err := p.GetEditorial(r.Context(), c, s, false)
		if err != nil {
			a.dbFailure(w, "admin_content", err)
			return
		}
		writeJSON(w, 200, map[string]AdminEditorial{"item": v})
		return
	}
	v, err := p.ListEditorial(r.Context(), c, false)
	if err != nil {
		a.dbFailure(w, "list_admin_content", err)
		return
	}
	writeJSON(w, 200, map[string][]AdminEditorial{"items": v})
}
func (a *app) saveEditorial(w http.ResponseWriter, r *http.Request) {
	p, ok := a.DB.(editorialStore)
	if !ok {
		unavailable(w)
		return
	}
	c, s, ok := editorialTarget(w, r)
	if !ok {
		return
	}
	var in EditorialInput
	if !decodeJSON(w, r, &in, 256*1024) {
		return
	}
	if e := in.validate(c); len(e) > 0 {
		writeErr(w, 422, "validation_failed", "Проверьте поля материала.", e)
		return
	}
	v, err := p.SaveEditorial(r.Context(), c, s, in)
	if err != nil {
		a.dbFailure(w, "save_content", err)
		return
	}
	status := 200
	if s == "" {
		status = 201
		w.Header().Set("Location", "/api/v1/admin/content/"+c+"/"+v.Slug)
	}
	writeJSON(w, status, map[string]AdminEditorial{"item": v})
}
func (a *app) deleteEditorial(w http.ResponseWriter, r *http.Request) {
	p, ok := a.DB.(editorialStore)
	if !ok {
		unavailable(w)
		return
	}
	c, s, ok := editorialTarget(w, r)
	if !ok {
		return
	}
	if err := p.DeleteEditorial(r.Context(), c, s); err != nil {
		a.dbFailure(w, "delete_content", err)
		return
	}
	w.WriteHeader(204)
}

func (a *app) listMedia(w http.ResponseWriter, r *http.Request) {
	p, ok := a.DB.(editorialStore)
	if !ok {
		unavailable(w)
		return
	}
	v, err := p.ListMedia(r.Context())
	if err != nil {
		a.dbFailure(w, "media_list", err)
		return
	}
	writeJSON(w, 200, map[string][]Media{"items": v})
}

const maxMediaBytes = 4 * 1024 * 1024

type limitedBuffer struct {
	bytes.Buffer
	max int
}

func (b *limitedBuffer) Write(p []byte) (int, error) {
	if len(p) > b.max-b.Len() {
		return 0, errors.New("encoded image exceeds maximum")
	}
	return b.Buffer.Write(p)
}

func (a *app) uploadMedia(w http.ResponseWriter, r *http.Request) {
	p, ok := a.DB.(editorialStore)
	if !ok {
		unavailable(w)
		return
	}
	kind, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if err != nil || kind != "image/jpeg" && kind != "image/png" {
		writeErr(w, 415, "unsupported_media", "Загрузите JPEG или PNG до 4 МБ.", nil)
		return
	}
	name := path.Base(strings.TrimSpace(strings.ReplaceAll(r.URL.Query().Get("name"), "\\", "/")))
	if name == "." || name == "/" {
		name = "Фото"
	}
	if !validText(name, 1, 120, false) {
		writeErr(w, 422, "invalid_filename", "Сократите название файла.", nil)
		return
	}
	select {
	case a.mediaSlots <- struct{}{}:
		defer func() { <-a.mediaSlots }()
	default:
		writeErr(w, 429, "media_busy", "Подождите завершения другой загрузки.", nil)
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, maxMediaBytes)
	defer r.Body.Close()
	raw, err := io.ReadAll(r.Body)
	if err != nil {
		var large *http.MaxBytesError
		if errors.As(err, &large) {
			writeErr(w, 413, "request_too_large", "Допустимый размер файла: 4 МБ.", nil)
		} else {
			writeErr(w, 400, "invalid_image", "Файл не удалось прочитать.", nil)
		}
		return
	}
	cfg, format, err := image.DecodeConfig(bytes.NewReader(raw))
	if err != nil || kind != "image/"+format || cfg.Width < 1 || cfg.Height < 1 || cfg.Width > 4096 || cfg.Height > 4096 || cfg.Width*cfg.Height > 12000000 {
		writeErr(w, 422, "invalid_image", "Не удалось проверить изображение. Максимум 4096 px по каждой стороне и 12 Мп.", nil)
		return
	}
	// Decode and re-encode to remove incidental metadata and trailing bytes.
	pixels, _, err := image.Decode(bytes.NewReader(raw))
	if err != nil {
		writeErr(w, 422, "invalid_image", "Изображение повреждено.", nil)
		return
	}
	processed := limitedBuffer{max: 8 * 1024 * 1024}
	if format == "jpeg" {
		err = jpeg.Encode(&processed, pixels, &jpeg.Options{Quality: 88})
	} else {
		err = png.Encode(&processed, pixels)
	}
	if err != nil {
		writeErr(w, 422, "invalid_image", "Уменьшите файл перед загрузкой.", nil)
		return
	}
	v, err := p.SaveMedia(r.Context(), name, kind, cfg.Width, cfg.Height, processed.Bytes())
	if err != nil {
		a.dbFailure(w, "media_upload", err)
		return
	}
	writeJSON(w, 201, map[string]Media{"media": v})
}
func (a *app) serveMedia(w http.ResponseWriter, r *http.Request) bool {
	p, ok := a.DB.(editorialStore)
	if !ok {
		return false
	}
	asset := r.URL.Path[len("/media/"):]
	if !mediaID.MatchString(asset) {
		return false
	}
	v, b, err := p.GetMedia(r.Context(), strings.SplitN(asset, ".", 2)[0])
	if err != nil || !strings.HasSuffix(v.URL, asset) {
		return false
	}
	w.Header().Set("Content-Type", v.ContentType)
	w.Header().Set("Cache-Control", "public, max-age=2592000, immutable")
	http.ServeContent(w, r, asset, v.CreatedAt, bytes.NewReader(b))
	return true
}
func newMediaID() string {
	var b [16]byte
	_, _ = rand.Read(b[:]) // Go's standard secure random source; Read either fills or terminates.
	return hex.EncodeToString(b[:])
}
