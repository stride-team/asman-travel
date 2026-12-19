package main

import (
	"net/url"
	"path"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"
)

var bishkek = time.FixedZone("Asia/Bishkek", 6*60*60)
var regions = map[string]bool{"turkey": true, "egypt": true, "asia": true, "europe": true}
var priceCurrencies = map[string]bool{"KGS": true, "USD": true, "EUR": true}
var statuses = map[string]bool{"new": true, "in_progress": true, "contacted": true, "proposal": true, "completed": true, "cancelled": true}

var slugPattern = regexp.MustCompile(`^[a-z0-9]+(?:-[a-z0-9]+)*$`)
var phonePattern = regexp.MustCompile(`^\+?[0-9 ().-]+$`)

type TourDetails struct {
	Resort       string   `json:"resort"`
	TravelStyle  string   `json:"travelStyle"`
	HotelName    string   `json:"hotelName"`
	RoomCategory string   `json:"roomCategory"`
	FlightInfo   string   `json:"flightInfo"`
	Includes     []string `json:"includes"`
	Extras       []string `json:"extras"`
	BookingTerms string   `json:"bookingTerms"`
	Images       []string `json:"images"`
}

type Tour struct {
	Slug          string       `json:"slug"`
	Title         string       `json:"title"`
	Region        string       `json:"region"`
	Destination   string       `json:"destination"`
	Summary       string       `json:"summary"`
	Description   string       `json:"description"`
	DepartureCity string       `json:"departureCity"`
	DepartureDate *string      `json:"departureDate"`
	Nights        *int         `json:"nights"`
	TravelersMax  *int         `json:"travelersMax"`
	PriceAmount   *int64       `json:"priceAmount"`
	PriceCurrency string       `json:"priceCurrency"`
	PriceUnit     string       `json:"priceUnit"`
	MealPlan      string       `json:"mealPlan"`
	HotelStars    *int         `json:"hotelStars"`
	Image         string       `json:"image"`
	Hot           bool         `json:"hot"`
	Details       *TourDetails `json:"details,omitempty"`
}

type TourInput struct {
	Tour
	Published bool    `json:"published"`
	ExpiresAt *string `json:"expiresAt"`
	Source    string  `json:"source"`
}

type AdminTour struct {
	TourInput
	ID        int64     `json:"id"`
	UpdatedAt time.Time `json:"updatedAt"`
}

type LeadInput struct {
	Name          string `json:"name"`
	Phone         string `json:"phone"`
	Region        string `json:"region"`
	Budget        string `json:"budget"`
	Dates         string `json:"dates"`
	Travelers     int    `json:"travelers"`
	DepartureCity string `json:"departureCity"`
	Nights        *int   `json:"nights"`
	Adults        int    `json:"adults"`
	Children      int    `json:"children"`
	TravelStyle   string `json:"travelStyle"`
	Currency      string `json:"currency"`
	Consent       bool   `json:"consent"`
	Comment       string `json:"comment"`
	TourSlug      string `json:"tourSlug"`
	Website       string `json:"website,omitempty"`
}
type Lead struct {
	LeadInput
	ID        int64     `json:"id"`
	Status    string    `json:"status"`
	CreatedAt time.Time `json:"createdAt"`
	UpdatedAt time.Time `json:"updatedAt"`
}

type TourFilter struct {
	Region, Query, City, DateFrom, DateTo, Currency, Sort, MealPlan, Resort, TravelStyle string
	Hot                                                                                  bool
	MaxPrice, MinNights, MaxNights, Travelers, Stars, Page, Limit                        int
}

func validSlug(s string) bool { return len(s) >= 2 && len(s) <= 80 && slugPattern.MatchString(s) }
func validText(s string, min, max int, multiline bool) bool {
	n := utf8.RuneCountInString(s)
	if n < min || n > max {
		return false
	}
	for _, r := range s {
		if unicode.IsControl(r) && !(multiline && (r == '\n' || r == '\t' || r == '\r')) {
			return false
		}
	}
	return true
}
func optional(s *string) *string {
	if s == nil || strings.TrimSpace(*s) == "" {
		return nil
	}
	v := strings.TrimSpace(*s)
	return &v
}
func isLocalImage(s string) bool {
	if s == "" {
		return true
	}
	u, e := url.Parse(s)
	if e != nil || u.IsAbs() || u.Host != "" || u.RawQuery != "" || u.Fragment != "" || u.Path != s || path.Clean(s) != s || strings.ContainsAny(s, "\\ \t\r\n") {
		return false
	}
	return strings.HasPrefix(s, "/images/") || strings.HasPrefix(s, "/media/") || strings.HasPrefix(s, "/assets/")
}

func (v *TourInput) validate(now time.Time) map[string]string {
	e := make(map[string]string)
	normalize := []*string{&v.Slug, &v.Title, &v.Region, &v.Destination, &v.Summary, &v.Description, &v.DepartureCity, &v.PriceCurrency, &v.PriceUnit, &v.MealPlan, &v.Image, &v.Source}
	for _, s := range normalize {
		*s = strings.TrimSpace(*s)
	}
	v.DepartureDate = optional(v.DepartureDate)
	v.ExpiresAt = optional(v.ExpiresAt)
	v.PriceCurrency = strings.ToUpper(v.PriceCurrency)
	if !validSlug(v.Slug) {
		e["slug"] = "Используйте от 2 до 80 латинских букв, цифр и дефисов."
	}
	if !regions[v.Region] {
		e["region"] = "Выберите регион."
	}
	for _, f := range []struct {
		key, value string
		min, max   int
		multiline  bool
	}{
		{"title", v.Title, 2, 120, false}, {"destination", v.Destination, 2, 120, false}, {"summary", v.Summary, 0, 400, true},
		{"description", v.Description, 0, 4000, true}, {"departureCity", v.DepartureCity, 0, 100, false},
		{"mealPlan", v.MealPlan, 0, 80, false}, {"source", v.Source, 0, 500, false}, {"image", v.Image, 0, 250, false},
	} {
		if !validText(f.value, f.min, f.max, f.multiline) {
			e[f.key] = "Проверьте длину и символы поля."
		}
	}
	if !isLocalImage(v.Image) {
		e["image"] = "Укажите локальный путь к изображению: /images/, /media/ или /assets/."
	}
	today := now.In(bishkek).Format(time.DateOnly)
	if v.DepartureDate != nil {
		d, err := time.Parse(time.DateOnly, *v.DepartureDate)
		if err != nil || d.Format(time.DateOnly) != *v.DepartureDate || d.Year() < 2000 || d.Year() > 2200 {
			e["departureDate"] = "Укажите дату в формате ГГГГ-ММ-ДД."
		} else if v.Published && *v.DepartureDate < today {
			e["departureDate"] = "Дата вылета уже прошла."
		}
	}
	if v.ExpiresAt != nil {
		t, err := time.Parse(time.RFC3339, *v.ExpiresAt)
		if err != nil || t.Year() < 2000 || t.Year() > 2200 {
			e["expiresAt"] = "Укажите срок в формате ISO 8601 с часовым поясом."
		} else {
			if v.Published && !t.After(now) {
				e["expiresAt"] = "Срок публикации уже прошёл."
			}
			stamp := t.UTC().Format(time.RFC3339)
			v.ExpiresAt = &stamp
		}
	}
	if v.Published && v.DepartureDate == nil && v.ExpiresAt == nil {
		e["expiresAt"] = "Для публикации нужна дата вылета или срок актуальности."
	}
	if v.Published && v.Source == "" {
		e["source"] = "Добавьте ссылку или внутренний номер подтверждения предложения."
	}
	for _, f := range []struct {
		key      string
		number   *int
		min, max int
	}{
		{"nights", v.Nights, 1, 365}, {"travelersMax", v.TravelersMax, 1, 30}, {"hotelStars", v.HotelStars, 1, 5},
	} {
		if f.number != nil && (*f.number < f.min || *f.number > f.max) {
			e[f.key] = "Значение вне допустимого диапазона."
		}
	}
	if v.PriceAmount != nil {
		if *v.PriceAmount < 1 || *v.PriceAmount > 100000000 {
			e["priceAmount"] = "Введите цену целым числом от 1 до 100 000 000."
		}
		if !priceCurrencies[v.PriceCurrency] {
			e["priceCurrency"] = "Выберите сом, доллар США или евро."
		}
		if v.PriceUnit != "person" && v.PriceUnit != "booking" {
			e["priceUnit"] = "Укажите, за человека цена или за весь тур."
		}
	} else {
		v.PriceCurrency = ""
		v.PriceUnit = ""
	}
	if v.Details != nil {
		d := v.Details
		d.TravelStyle = strings.TrimSpace(d.TravelStyle)
		if !validTravelStyle(d.TravelStyle) {
			e["travelStyle"] = "Неизвестный тип отдыха."
		}
		for _, f := range []struct {
			key       string
			text      *string
			max       int
			multiline bool
		}{
			{"resort", &d.Resort, 120, false}, {"hotelName", &d.HotelName, 160, false}, {"roomCategory", &d.RoomCategory, 140, false},
			{"flightInfo", &d.FlightInfo, 1000, true}, {"bookingTerms", &d.BookingTerms, 2000, true},
		} {
			*f.text = strings.TrimSpace(*f.text)
			if !validText(*f.text, 0, f.max, f.multiline) {
				e[f.key] = "Проверьте длину и символы поля."
			}
		}
		for _, list := range []struct {
			key    string
			values []string
			max    int
		}{{"includes", d.Includes, 12}, {"extras", d.Extras, 12}, {"images", d.Images, 8}} {
			if len(list.values) > list.max {
				e[list.key] = "Слишком много элементов списка."
			}
			for i, raw := range list.values {
				value := strings.TrimSpace(raw)
				list.values[i] = value
				if !validText(value, 1, 250, false) || (list.key == "images" && (!isLocalImage(value) || !strings.HasPrefix(value, "/media/"))) {
					e[list.key] = "Проверьте значения списка."
				}
			}
		}
	}

	return e
}

func (v *LeadInput) validate() map[string]string {
	e := make(map[string]string)
	for _, s := range []*string{&v.Name, &v.Phone, &v.Region, &v.Budget, &v.Dates, &v.Comment, &v.TourSlug, &v.Website, &v.DepartureCity, &v.TravelStyle, &v.Currency} {
		*s = strings.TrimSpace(*s)
	}
	if v.Region == "any" {
		v.Region = ""
	}
	if !validText(v.Name, 2, 100, false) {
		e["name"] = "Введите имя (от 2 до 100 символов)."
	}
	phoneDigits := strings.Map(func(r rune) rune {
		if r >= '0' && r <= '9' {
			return r
		}
		return -1
	}, v.Phone)
	if len(v.Phone) > 35 || !phonePattern.MatchString(v.Phone) || len(phoneDigits) < 7 || len(phoneDigits) > 15 {
		e["phone"] = "Проверьте номер телефона."
	}
	if v.Travelers < 1 || v.Travelers > 30 {
		e["travelers"] = "Укажите число путешественников от 1 до 30."
	}
	if !validText(v.DepartureCity, 0, 100, false) {
		e["departureCity"] = "Укажите город короче."
	}
	if v.Nights != nil && (*v.Nights < 1 || *v.Nights > 365) {
		e["nights"] = "Укажите от 1 до 365 ночей."
	}
	if v.Adults != 0 || v.Children != 0 {
		if v.Adults < 1 || v.Adults > 30 || v.Children < 0 || v.Children > 29 || v.Adults+v.Children != v.Travelers {
			e["travelers"] = "Укажите число взрослых и детей: от 1 до 30 человек."
		}
	}
	if !validTravelStyle(v.TravelStyle) {
		e["travelStyle"] = "Неизвестный тип отдыха."
	}
	v.Currency = strings.ToUpper(v.Currency)
	if v.Currency != "" && !priceCurrencies[v.Currency] {
		e["currency"] = "Неизвестная валюта."
	}

	if !v.Consent {
		e["consent"] = "Подтвердите согласие перед отправкой."
	}
	if v.Region != "" && !regions[v.Region] {
		e["region"] = "Выберите направление из списка."
	}
	if !validText(v.Budget, 0, 100, false) {
		e["budget"] = "Укажите бюджет короче."
	}
	if !validText(v.Dates, 0, 120, false) {
		e["dates"] = "Укажите даты короче."
	}
	if !validText(v.Comment, 0, 1000, true) {
		e["comment"] = "Комментарий слишком длинный или содержит недопустимые символы."
	}
	if v.TourSlug != "" && !validSlug(v.TourSlug) {
		e["tourSlug"] = "Некорректный тур."
	}
	if v.Website != "" {
		e["website"] = "Не удалось принять заявку."
	}
	return e
}

func validTravelStyle(style string) bool {
	switch style {
	case "", "beach", "city", "family", "adventure", "wellness":
		return true
	default:
		return false
	}
}

func parseFilter(q url.Values) (f TourFilter, e map[string]string) {
	e = make(map[string]string)
	f = TourFilter{
		Region: q.Get("region"), Query: strings.TrimSpace(q.Get("q")), City: strings.TrimSpace(q.Get("departureCity")),
		DateFrom: q.Get("dateFrom"), DateTo: q.Get("dateTo"), Currency: strings.ToUpper(q.Get("currency")), Sort: q.Get("sort"),
		MealPlan: strings.TrimSpace(q.Get("mealPlan")), Resort: strings.TrimSpace(q.Get("resort")), TravelStyle: strings.TrimSpace(q.Get("travelStyle")), Page: 1, Limit: 100,
	}
	if !validText(f.Resort, 0, 120, false) {
		e["resort"] = "Укажите курорт короче."
	}
	if !validTravelStyle(f.TravelStyle) {
		e["travelStyle"] = "Неизвестный тип отдыха."
	}

	if f.Region == "any" {
		f.Region = ""
	}
	if f.Region != "" && !regions[f.Region] {
		e["region"] = "Выберите известный регион."
	}
	if !validText(f.Query, 0, 120, false) {
		e["q"] = "Поисковый запрос слишком длинный."
	}
	if !validText(f.City, 0, 100, false) {
		e["departureCity"] = "Укажите город короче."
	}
	if !validText(f.MealPlan, 0, 80, false) {
		e["mealPlan"] = "Укажите тип питания короче."
	}
	for k, v := range map[string]string{"dateFrom": f.DateFrom, "dateTo": f.DateTo} {
		if v != "" {
			d, err := time.Parse(time.DateOnly, v)
			if err != nil || d.Format(time.DateOnly) != v || d.Year() < 2000 || d.Year() > 2200 {
				e[k] = "Укажите дату в формате ГГГГ-ММ-ДД."
			}
		}
	}
	if f.DateFrom != "" && f.DateTo != "" && f.DateFrom > f.DateTo {
		e["dateTo"] = "Дата окончания раньше начала."
	}
	if f.Currency != "" && !priceCurrencies[f.Currency] {
		e["currency"] = "Неизвестная валюта."
	}
	switch q.Get("hot") {
	case "true", "1":
		f.Hot = true
	case "", "false", "0":
	default:
		e["hot"] = "Используйте true или false."
	}
	switch f.Sort {
	case "":
		f.Sort = "latest"
	case "latest", "date", "price_asc", "price_desc":
	default:
		e["sort"] = "Неизвестная сортировка."
	}
	for _, f := range []struct {
		key      string
		target   *int
		min, max int
	}{
		{"maxPrice", &f.MaxPrice, 1, 100000000}, {"nightsMin", &f.MinNights, 1, 365}, {"nightsMax", &f.MaxNights, 1, 365},
		{"travelers", &f.Travelers, 1, 30}, {"hotelStars", &f.Stars, 1, 5}, {"page", &f.Page, 1, 10000}, {"limit", &f.Limit, 1, 100},
	} {
		if v := q.Get(f.key); v != "" {
			n, err := strconv.Atoi(v)
			if err != nil || n < f.min || n > f.max {
				e[f.key] = "Значение вне допустимого диапазона."
			} else {
				*f.target = n
			}
		}
	}
	if f.MinNights > 0 && f.MaxNights > 0 && f.MinNights > f.MaxNights {
		e["nightsMax"] = "Верхняя граница ниже нижней."
	}
	if f.MaxPrice > 0 && f.Currency == "" {
		f.Currency = "KGS"
	}
	return
}
