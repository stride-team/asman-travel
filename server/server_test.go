package main

import (
	"bytes"
	"context"
	"encoding/json"
	"image"
	"image/color"
	"image/png"
	"io"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
)

const testAdmin = "test-only-bearer-token-28aa5ce550c75"

func webFixture(t *testing.T) *os.Root {
	t.Helper()
	dir := t.TempDir()
	for name, body := range map[string]string{"index.html": "<!doctype html><h1>Asman</h1>", "404.html": "<!doctype html><h1>Не найдено</h1>", "tour/index.html": "<!doctype html><h1>Карточка тура</h1>", "admin/index.html": "<!doctype html><h1>Панель</h1>", "_astro/example.abcdef.css": "h1{color:navy}"} {
		p := filepath.Join(dir, name)
		if err := os.MkdirAll(filepath.Dir(p), 0755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, []byte(body), 0600); err != nil {
			t.Fatal(err)
		}
	}
	root, err := os.OpenRoot(dir)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = root.Close() })
	return root
}
func call(t *testing.T, a http.Handler, verb, route, token string, data any) *httptest.ResponseRecorder {
	t.Helper()
	var body io.Reader
	if data != nil {
		raw, err := json.Marshal(data)
		if err != nil {
			t.Fatal(err)
		}
		body = bytes.NewReader(raw)
	}
	req := httptest.NewRequest(verb, "https://asman.example"+route, body)
	req.RemoteAddr = "127.0.0.1:53218"
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	if data != nil {
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Origin", "https://asman.example")
	}
	w := httptest.NewRecorder()
	a.ServeHTTP(w, req)
	return w
}
func checkCode(t *testing.T, w *httptest.ResponseRecorder, code int) {
	t.Helper()
	if w.Code != code {
		t.Fatalf("HTTP %d want %d: %s", w.Code, code, w.Body.String())
	}
}
func getJSON(t *testing.T, w *httptest.ResponseRecorder, data any) {
	t.Helper()
	if err := json.Unmarshal(w.Body.Bytes(), data); err != nil {
		t.Fatalf("decode: %v: %s", err, w.Body.String())
	}
}

func TestStaticAndNoDatabaseContract(t *testing.T) {
	a := newApp(appConfig{Web: webFixture(t), Token: testAdmin})
	for _, tc := range []struct {
		verb, route, token, match string
		code                      int
	}{
		{"GET", "/", "", "Asman", 200}, {"GET", "/admin/", "", "Панель", 200}, {"GET", "/nope", "", "Не найдено", 404},
		{"GET", "/tours/nope/", "", "Не найдено", 404}, {"GET", "/healthz", "", "status", 200}, {"GET", "/readyz", "", "db_not_configured", 503},
		{"GET", "/api/v1/config", "", "false", 200}, {"GET", "/api/tours", "", "[]", 200}, {"GET", "/api/v1/tours/missing", "", "not_found", 404},
		{"POST", "/api/v1/leads", "", "service_unavailable", 503}, {"GET", "/api/v1/admin/tours", "", "authentication_required", 401},
		{"GET", "/api/v1/admin/tours", "incorrect", "authentication_required", 401}, {"GET", "/api/v1/admin/tours", testAdmin, "service_unavailable", 503},
		{"POST", "/api/v1/tours", "", "method_not_allowed", 405}, {"GET", "/api/v1/tours?region=bad", "", "invalid_filters", 422},
		{"GET", "/api/v1/not-found", "", "not_found", 404}, {"GET", "/api/v1/articles", "", "[]", 200},
	} {
		t.Run(tc.verb+tc.route+map[bool]string{true: "_with_token"}[tc.token != ""], func(t *testing.T) {
			w := call(t, a, tc.verb, tc.route, tc.token, nil)
			checkCode(t, w, tc.code)
			if !strings.Contains(w.Body.String(), tc.match) {
				t.Fatalf("expected %q, response %s", tc.match, w.Body.String())
			}
		})
	}
	if w := call(t, a, "GET", "/admin/", "", nil); w.Header().Get("Cache-Control") != "no-store" || !strings.Contains(w.Header().Get("X-Robots-Tag"), "noindex") {
		t.Fatal("admin cache and indexing policy missing")
	}
	if w := call(t, a, "GET", "/_astro/example.abcdef.css", "", nil); !strings.Contains(w.Header().Get("Cache-Control"), "immutable") {
		t.Fatal("immutable asset policy missing")
	}
}
func TestPreviewHeaders(t *testing.T) {
	a := newApp(appConfig{Web: webFixture(t), Preview: true})
	for _, route := range []string{"/", "/fake/", "/api/v1/tours"} {
		w := call(t, a, "GET", route, "", nil)
		if got := w.Header().Get("X-Robots-Tag"); got != "noindex, nofollow" {
			t.Fatalf("%s: X-Robots-Tag=%q", route, got)
		}
	}
}

func TestValidation(t *testing.T) {
	t.Run("consent and contact required", func(t *testing.T) {
		v := LeadInput{}
		e := v.validate()
		for _, f := range []string{"name", "phone", "consent", "travelers"} {
			if e[f] == "" {
				t.Fatalf("missing validation %s", f)
			}
		}
	})
	t.Run("international phone and optional destination", func(t *testing.T) {
		v := LeadInput{Name: "  Тест А.", Phone: "+996 (700) 00-00-01", Region: "any", Consent: true, Travelers: 2}
		if e := v.validate(); len(e) > 0 || v.Name != "Тест А." || v.Region != "" {
			t.Fatalf("normalization failed: %+v", e)
		}
	})
	t.Run("public tour needs source and date", func(t *testing.T) {
		v := TourInput{Tour: Tour{Slug: "test-tour", Title: "Тестовый тур", Region: "egypt", Destination: "Место"}, Published: true}
		e := v.validate(time.Now())
		if e["source"] == "" || e["expiresAt"] == "" {
			t.Fatalf("expected deadline and source errors, got %+v", e)
		}
	})
	t.Run("review requires publication permission", func(t *testing.T) {
		v := EditorialInput{Editorial: Editorial{Slug: "test-review", Title: "Тестовый отзыв", Summary: "Отзыв."}, Source: "Тест", Published: true}
		if e := v.validate("reviews"); e["permissionConfirmed"] == "" {
			t.Fatal("missing permission check")
		}
	})
	t.Run("filters reject reversed dates", func(t *testing.T) {
		_, e := parseFilter(url.Values{"dateFrom": {"2030-03-01"}, "dateTo": {"2030-02-01"}, "limit": {"999"}})
		if e["dateTo"] == "" || e["limit"] == "" {
			t.Fatalf("invalid filters not detected: %+v", e)
		}
	})
}
func TestRequestBoundaries(t *testing.T) {
	r := httptest.NewRequest("POST", "https://asman.example/api/v1/leads", nil)
	r.RemoteAddr = "192.0.2.11:41000"
	r.Header.Set("X-Forwarded-For", "198.51.100.23")
	if v := clientAddress(r, nil); v != "192.0.2.11" {
		t.Fatalf("unexpected client IP %s", v)
	}
	proxy := netip.MustParsePrefix("192.0.2.0/24")
	if v := clientAddress(r, []netip.Prefix{proxy}); v != "198.51.100.23" {
		t.Fatalf("proxy client IP %s", v)
	}
	l := &limiter{perKey: 2, window: time.Minute}
	now := time.Unix(0, 0)
	for i := 0; i < 3; i++ {
		ok, _ := allowRate(l, "sample", now)
		if ok != (i < 2) {
			t.Fatalf("step %d allow=%v", i, ok)
		}
	}
	if ok, _ := allowRate(l, "sample", now.Add(time.Minute)); !ok {
		t.Fatal("expired window not released")
	}
	r.Header.Set("Origin", "https://other.example")
	if originAllowed(r) {
		t.Fatal("cross-origin mutation accepted")
	}
	r.Header.Set("Origin", "https://asman.example")
	if !originAllowed(r) {
		t.Fatal("same-origin mutation rejected")
	}
	r.Header.Set("Content-Type", "text/plain")
	w := httptest.NewRecorder()
	if decodeJSON(w, r, &LeadInput{}, 16) || w.Code != 415 {
		t.Fatalf("wrong content type status: %d", w.Code)
	}
	r = httptest.NewRequest("POST", "https://asman.example", strings.NewReader(`{"name":"long"}`))
	r.Header.Set("Content-Type", "application/json")
	w = httptest.NewRecorder()
	if decodeJSON(w, r, &LeadInput{}, 4) || w.Code != 413 {
		t.Fatalf("request size status: %d", w.Code)
	}
}
func testStore(t *testing.T) *pgStore {
	t.Helper()
	raw := os.Getenv("ASMAN_TEST_DATABASE_URL")
	if raw == "" {
		t.Skip("ASMAN_TEST_DATABASE_URL is not set")
	}
	dsn, err := url.Parse(raw)
	if err != nil || dsn.Hostname() != "127.0.0.1" && dsn.Hostname() != "localhost" && dsn.Hostname() != "::1" {
		t.Fatal("only loopback PostgreSQL is allowed in these tests")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	c, err := pgx.Connect(ctx, raw)
	if err != nil {
		t.Fatal(err)
	}
	schema := "asman_test_" + newMediaID()
	if _, err = c.Exec(ctx, "CREATE SCHEMA "+schema); err != nil {
		_ = c.Close(ctx)
		t.Fatal(err)
	}
	t.Cleanup(func() {
		cx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_, err := c.Exec(cx, "DROP SCHEMA "+schema+" CASCADE")
		if err != nil {
			t.Error(err)
		}
		_ = c.Close(cx)
	})
	q := dsn.Query()
	q.Set("search_path", schema)
	dsn.RawQuery = q.Encode()
	p, err := connect(ctx, dsn.String())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(p.pool.Close)
	return p
}

func TestPostgresCustomerAndCMS(t *testing.T) {
	p := testStore(t)
	a := newApp(appConfig{Web: webFixture(t), Token: testAdmin, DB: p})
	ctx := context.Background()
	checkCode(t, call(t, a, "GET", "/readyz", "", nil), 200)
	var config map[string]bool
	getJSON(t, call(t, a, "GET", "/api/v1/config", "", nil), &config)
	if !config["leadsEnabled"] {
		t.Fatal("configured live DB wasn't reported")
	}
	date := time.Now().In(bishkek).AddDate(0, 0, 14).Format(time.DateOnly)
	expires := time.Now().AddDate(0, 0, 5).UTC().Format(time.RFC3339)
	price := int64(85000)
	nights := 7
	stars := 5
	maxTravelers := 5
	v := TourInput{Tour: Tour{
		Slug: "synthetic-trip", Title: "Тестовая поездка", Region: "turkey", Destination: "Анталья",
		Summary: "Временная запись", DepartureCity: "Бишкек", DepartureDate: &date, Image: "/images/test.webp", Nights: &nights,
		HotelStars: &stars, TravelersMax: &maxTravelers, PriceAmount: &price, PriceCurrency: "KGS", PriceUnit: "booking", MealPlan: "BB", Hot: true,
	}, Source: "Тестовый источник", ExpiresAt: &expires}
	w := call(t, a, "POST", "/api/v1/admin/tours", testAdmin, v)
	checkCode(t, w, 201)
	checkCode(t, call(t, a, "GET", "/api/v1/tours/synthetic-trip", "", nil), 404)
	checkCode(t, call(t, a, "GET", "/tours/synthetic-trip/", "", nil), 404)
	v.Published = true
	checkCode(t, call(t, a, "PUT", "/api/v1/admin/tours/synthetic-trip", testAdmin, v), 200)
	checkCode(t, call(t, a, "GET", "/api/v1/tours/synthetic-trip", "", nil), 200)
	checkCode(t, call(t, a, "GET", "/tours/synthetic-trip/", "", nil), 200)
	w = call(t, a, "GET", "/api/v1/tours?region=turkey&hot=true&maxPrice=90000&sort=price_asc&hotelStars=5&nightsMin=5&travelers=2&mealPlan=BB&limit=1", "", nil)
	checkCode(t, w, 200)
	var list struct {
		Tours []Tour
		Total int
	}
	getJSON(t, w, &list)
	if list.Total != 1 || len(list.Tours) != 1 || list.Tours[0].Slug != v.Slug || strings.Contains(w.Body.String(), v.Source) {
		t.Fatalf("catalog or disclosure mismatch: %s", w.Body.String())
	}
	w = call(t, a, "GET", "/api/v1/tours?currency=EUR", "", nil)
	checkCode(t, w, 200)
	getJSON(t, w, &list)
	if list.Total != 0 || len(list.Tours) != 0 {
		t.Fatal("wrong currency appeared in results")
	}
	w = call(t, a, "GET", "/api/v1/tours?page=2&limit=1", "", nil)
	checkCode(t, w, 200)
	getJSON(t, w, &list)
	if list.Total != 1 || len(list.Tours) != 0 {
		t.Fatal("out-of-range page loses total")
	}
	lead := LeadInput{Name: "Тест Никогда Не Контактировать", Phone: "+996700000001", Region: "turkey", Budget: "120000 KGS", Travelers: 2, Dates: date, Consent: true, TourSlug: v.Slug}
	bad := lead
	bad.Consent = false
	checkCode(t, call(t, a, "POST", "/api/v1/leads", "", bad), 422)
	w = call(t, a, "POST", "/api/v1/leads", "", lead)
	checkCode(t, w, 201)
	var resp struct{ ID int64 }
	getJSON(t, w, &resp)
	if resp.ID <= 0 {
		t.Fatal("lead ID missing")
	}
	checkCode(t, call(t, a, "GET", "/api/v1/admin/leads", "", nil), 401)
	checkCode(t, call(t, a, "PATCH", "/api/v1/admin/leads/1", testAdmin, map[string]string{"status": "contacted"}), 200)
	// Repeat no-op won't pollute history.
	checkCode(t, call(t, a, "PATCH", "/api/v1/admin/leads/1", testAdmin, map[string]string{"status": "contacted"}), 200)
	var saved, history int
	if err := p.pool.QueryRow(ctx, "SELECT count(*) FROM leads WHERE id=$1 AND phone=$2 AND status='contacted' AND consent", resp.ID, lead.Phone).Scan(&saved); err != nil || saved != 1 {
		t.Fatalf("lead not durable (%d): %v", saved, err)
	}
	if err := p.pool.QueryRow(ctx, "SELECT count(*) FROM lead_status_history WHERE lead_id=$1", resp.ID).Scan(&history); err != nil || history != 2 {
		t.Fatalf("invalid status audit history (%d): %v", history, err)
	}
	_, err := p.pool.Exec(ctx, "UPDATE tours SET expires_at=now()-interval '1 minute' WHERE slug=$1", v.Slug)
	if err != nil {
		t.Fatal(err)
	}
	checkCode(t, call(t, a, "GET", "/api/v1/tours/synthetic-trip", "", nil), 404)
	checkCode(t, call(t, a, "GET", "/tours/synthetic-trip/", "", nil), 404)
	checkCode(t, call(t, a, "POST", "/api/v1/leads", "", lead), 409)
	checkCode(t, call(t, a, "DELETE", "/api/v1/admin/tours/synthetic-trip", testAdmin, nil), 204)
	if err = p.pool.QueryRow(ctx, "SELECT count(*) FROM leads WHERE id=$1 AND tour_id IS NULL AND tour_slug=$2", resp.ID, v.Slug).Scan(&saved); err != nil || saved != 1 {
		t.Fatalf("deleting tour lost lead provenance (%d): %v", saved, err)
	}

	vArticle := EditorialInput{Editorial: Editorial{Slug: "synthetic-editorial", Title: "Тестовая статья", Summary: "Проверка публикации"}, Source: "Private QA reference"}
	checkCode(t, call(t, a, "POST", "/api/v1/admin/content/articles", testAdmin, vArticle), 201)
	checkCode(t, call(t, a, "GET", "/api/v1/articles/synthetic-editorial", "", nil), 404)
	vArticle.Published = true
	checkCode(t, call(t, a, "PUT", "/api/v1/admin/content/articles/synthetic-editorial", testAdmin, vArticle), 200)
	w = call(t, a, "GET", "/api/v1/articles/synthetic-editorial", "", nil)
	checkCode(t, w, 200)
	if strings.Contains(w.Body.String(), vArticle.Source) {
		t.Fatal("editorial source leaked")
	}
	checkCode(t, call(t, a, "DELETE", "/api/v1/admin/content/articles/synthetic-editorial", testAdmin, nil), 204)
	checkCode(t, call(t, a, "GET", "/api/v1/articles/synthetic-editorial", "", nil), 404)
	t.Run("media round-trip", func(t *testing.T) {
		im := image.NewRGBA(image.Rect(0, 0, 2, 3))
		im.Set(1, 2, color.RGBA{100, 150, 200, 255})
		var b bytes.Buffer
		if err := png.Encode(&b, im); err != nil {
			t.Fatal(err)
		}
		r := httptest.NewRequest("POST", "https://asman.example/api/v1/admin/media?name=sample.png", &b)
		r.Header.Set("Content-Type", "image/png")
		r.Header.Set("Authorization", "Bearer "+testAdmin)
		w := httptest.NewRecorder()
		a.ServeHTTP(w, r)
		checkCode(t, w, 201)
		var media struct{ Media Media }
		getJSON(t, w, &media)
		if media.Media.Width != 2 || media.Media.Height != 3 {
			t.Fatal("wrong dimensions")
		}
		w = call(t, a, "GET", media.Media.URL, "", nil)
		checkCode(t, w, 200)
		if w.Header().Get("Content-Type") != "image/png" {
			t.Fatal("incorrect content type")
		}
		if _, e := png.Decode(w.Body); e != nil {
			t.Fatal(e)
		}
	})
}
