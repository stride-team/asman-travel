package main

import (
	"net/http"
	"strings"
	"testing"
)

func TestPostgresEditorialTranslations(t *testing.T) {
	p := testStore(t)
	a := newApp(appConfig{Web: webFixture(t), Token: testAdmin, DB: p})
	in := EditorialInput{
		Editorial: Editorial{Slug: "test-locales", Title: "Материал проверочный", Summary: "Исходный текст"},
		Source:    "QA fixture only", Published: true,
		Translations: map[string]EditorialTranslation{
			"en": {Title: "English editorial", Summary: "Reviewed English copy", Published: true},
			"ky": {Title: "Кыргызча материал", Summary: "Жарыялана элек текст"},
		},
	}
	const admin = "/api/v1/admin/content/articles"
	const public = "/api/v1/articles/test-locales"
	checkCode(t, call(t, a, http.MethodPost, admin, testAdmin, in), 201)
	for _, pair := range []struct{ lang, headline, bodyLang string }{
		{"ru", "Материал проверочный", "ru"},
		{"ky", "Материал проверочный", "ru"},
		{"en", "English editorial", "en"},
	} {
		w := call(t, a, http.MethodGet, public+"?lang="+pair.lang, "", nil)
		checkCode(t, w, 200)
		var result struct{ Item Editorial }
		getJSON(t, w, &result)
		if result.Item.Title != pair.headline || result.Item.ContentLanguage != pair.bodyLang || strings.Contains(w.Body.String(), in.Source) || strings.Contains(w.Body.String(), "Жарыялана элек текст") {
			t.Fatalf("wrong locale or leaked draft for %s", pair.lang)
		}
	}
	published := call(t, a, http.MethodGet, "/api/v1/articles?lang=en", "", nil)
	checkCode(t, published, 200)
	if !strings.Contains(published.Body.String(), "English editorial") {
		t.Fatal("published English translation absent from listing")
	}
	checkCode(t, call(t, a, http.MethodGet, public+"?lang=invalid", "", nil), 422)
	in.Translations = nil // legacy editor clients do not change stored variants
	checkCode(t, call(t, a, http.MethodPut, admin+"/test-locales", testAdmin, in), 200)
	w := call(t, a, http.MethodGet, public+"?lang=en", "", nil)
	if !strings.Contains(w.Body.String(), "English editorial") {
		t.Fatal("omitted translations were erased")
	}
	in.Translations = map[string]EditorialTranslation{}
	// Marshal a genuinely explicit empty translations map (omitempty is for
	// older clients that deliberately send no translations in their update).
	checkCode(t, call(t, a, http.MethodPut, admin+"/test-locales", testAdmin, map[string]any{
		"slug": in.Slug, "title": in.Title, "summary": in.Summary, "source": in.Source, "published": true, "translations": map[string]any{},
	}), 200)
	w = call(t, a, http.MethodGet, public+"?lang=en", "", nil)
	if strings.Contains(w.Body.String(), "English editorial") || !strings.Contains(w.Body.String(), "Материал проверочный") {
		t.Fatal("explicit clear did not remove previous translations")
	}
}
