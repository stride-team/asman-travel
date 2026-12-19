package main

import (
	"strings"
)

type EditorialTranslation struct {
	Title          string `json:"title"`
	Summary        string `json:"summary"`
	Body           string `json:"body"`
	SEOTitle       string `json:"seoTitle"`
	SEODescription string `json:"seoDescription"`
	Published      bool   `json:"published"`
}

func knownEditorialLanguage(s string) bool {
	return s == "ru" || s == "ky" || s == "en"
}

func validateTranslations(in map[string]EditorialTranslation, invalid map[string]string) {
	if len(in) > 2 {
		invalid["translations"] = "Поддерживаются кыргызская и английская версии."
		return
	}
	for k, tr := range in {
		if k != "ky" && k != "en" {
			invalid["translations"] = "Поддерживаются кыргызская и английская версии."
			continue
		}
		for _, field := range []struct {
			name     string
			val      *string
			min, max int
			multi    bool
		}{
			{"title", &tr.Title, 2, 120, false},
			{"summary", &tr.Summary, 0, 500, true},
			{"body", &tr.Body, 0, 18000, true},
			{"seoTitle", &tr.SEOTitle, 0, 120, false},
			{"seoDescription", &tr.SEODescription, 0, 250, false},
		} {
			*field.val = strings.TrimSpace(*field.val)
			if !validText(*field.val, field.min, field.max, field.multi) {
				invalid["translations."+k+"."+field.name] = "Проверьте длину и символы перевода."
			}
		}
		if tr.Published && tr.Summary == "" && tr.Body == "" {
			invalid["translations."+k+".body"] = "Добавьте текст проверенного перевода перед публикацией."
		}
		in[k] = tr
	}
}

func editorialForLang(v AdminEditorial, lang string) Editorial {
	out := v.Editorial
	out.ContentLanguage = "ru"
	if lang == "ru" {
		return out
	}
	if tr, ok := v.Translations[lang]; ok && tr.Published && v.Published {
		out.Title, out.Summary, out.Body = tr.Title, tr.Summary, tr.Body
		out.SEOTitle, out.SEODescription = tr.SEOTitle, tr.SEODescription
		out.ContentLanguage = lang
	}
	return out
}
