package main

import (
	"context"
	"net/http"
	"strings"
)

type siteSettings struct {
	AnnouncementEnabled bool   `json:"announcementEnabled"`
	AnnouncementRu      string `json:"announcementRu"`
}

type siteSettingsStore interface {
	GetSiteSettings(context.Context) (siteSettings, error)
	PutSiteSettings(context.Context, siteSettings) error
	EditorialDashboard(context.Context) (map[string]int64, error)
	LeadsDashboard(context.Context) (map[string]int64, error)
}

func (a *app) siteSettingsRoutes() {
	a.api.HandleFunc("/site-settings", method("GET", a.publicSiteSettings))
	a.api.HandleFunc("/admin/settings", a.admin("users", methods(map[string]http.HandlerFunc{"GET": a.adminGetSiteSettings, "PUT": a.adminPutSiteSettings})))
	a.api.HandleFunc("/admin/dashboard/editorial", a.admin("editorial", method("GET", a.editorialDashboard)))
	a.api.HandleFunc("/admin/dashboard/leads", a.admin("leads", method("GET", a.leadsDashboard)))
}

func (settings *siteSettings) validate() map[string]string {
	invalid := map[string]string{}
	settings.AnnouncementRu = strings.TrimSpace(settings.AnnouncementRu)
	if !validText(settings.AnnouncementRu, 0, 240, true) {
		invalid["announcementRu"] = "Текст может содержать не более 240 символов."
	}
	if settings.AnnouncementEnabled && settings.AnnouncementRu == "" {
		invalid["announcementRu"] = "Введите текст объявления."
	}
	return invalid
}

func (p *pgStore) GetSiteSettings(ctx context.Context) (v siteSettings, err error) {
	err = p.pool.QueryRow(ctx, "SELECT announcement_enabled,announcement_ru FROM site_settings WHERE singleton").
		Scan(&v.AnnouncementEnabled, &v.AnnouncementRu)
	return
}

func (p *pgStore) PutSiteSettings(ctx context.Context, v siteSettings) error {
	tx, err := p.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(context.Background())
	_, err = tx.Exec(ctx, `UPDATE site_settings SET
	 announcement_enabled=$1,announcement_ru=$2,updated_at=now() WHERE singleton`,
		v.AnnouncementEnabled, v.AnnouncementRu)
	if err != nil {
		return err
	}
	if err := writeAudit(ctx, tx, "site_settings", "site", "update", map[string]any{"announcementEnabled": v.AnnouncementEnabled}); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func (p *pgStore) EditorialDashboard(ctx context.Context) (map[string]int64, error) {
	var published, drafts, expired, hot, content, media int64
	err := p.pool.QueryRow(ctx, `SELECT
	 count(*) FILTER (WHERE `+activeTour+`),
	 count(*) FILTER (WHERE NOT published),
	 count(*) FILTER (WHERE published AND NOT (`+activeTour+`)),
	 count(*) FILTER (WHERE hot AND `+activeTour+`),
	 (SELECT count(*) FROM editorial_entries),
	 (SELECT count(*) FROM media)
	 FROM tours`).Scan(&published, &drafts, &expired, &hot, &content, &media)
	return map[string]int64{"published": published, "drafts": drafts, "expired": expired, "hot": hot, "content": content, "media": media}, err
}

func (p *pgStore) LeadsDashboard(ctx context.Context) (map[string]int64, error) {
	var all, fresh int64
	err := p.pool.QueryRow(ctx, "SELECT count(*),count(*) FILTER (WHERE status='new') FROM leads").Scan(&all, &fresh)
	return map[string]int64{"leads": all, "newLeads": fresh}, err
}

func (a *app) publicSiteSettings(w http.ResponseWriter, r *http.Request) {
	p, ok := a.DB.(siteSettingsStore)
	settings := siteSettings{}
	if ok {
		var err error
		settings, err = p.GetSiteSettings(r.Context())
		if err != nil {
			a.dbFailure(w, "site_settings_public", err)
			return
		}
		if !settings.AnnouncementEnabled || settings.AnnouncementRu == "" {
			// Never return a hidden draft announcement to public visitors.
			settings = siteSettings{}
		}
	}
	writeJSON(w, 200, map[string]siteSettings{"settings": settings})
}

func (a *app) adminGetSiteSettings(w http.ResponseWriter, r *http.Request) {
	p, ok := a.DB.(siteSettingsStore)
	if !ok {
		unavailable(w)
		return
	}
	settings, err := p.GetSiteSettings(r.Context())
	if err != nil {
		a.dbFailure(w, "site_settings_get", err)
		return
	}
	writeJSON(w, 200, map[string]siteSettings{"settings": settings})
}

func (a *app) adminPutSiteSettings(w http.ResponseWriter, r *http.Request) {
	p, ok := a.DB.(siteSettingsStore)
	if !ok {
		unavailable(w)
		return
	}
	var settings siteSettings
	if !decodeJSON(w, r, &settings, 8192) {
		return
	}
	if invalid := settings.validate(); len(invalid) != 0 {
		writeErr(w, 422, "invalid_settings", "Проверьте текст объявления.", invalid)
		return
	}
	if err := p.PutSiteSettings(r.Context(), settings); err != nil {
		a.dbFailure(w, "site_settings_put", err)
		return
	}
	writeJSON(w, 200, map[string]siteSettings{"settings": settings})
}

func (a *app) sendDashboard(w http.ResponseWriter, r *http.Request, editorial bool) {
	p, ok := a.DB.(siteSettingsStore)
	if !ok {
		unavailable(w)
		return
	}
	var counts map[string]int64
	var err error
	if editorial {
		counts, err = p.EditorialDashboard(r.Context())
	} else {
		counts, err = p.LeadsDashboard(r.Context())
	}
	if err != nil {
		a.dbFailure(w, "staff_dashboard", err)
		return
	}
	writeJSON(w, 200, map[string]map[string]int64{"counts": counts})
}

func (a *app) editorialDashboard(w http.ResponseWriter, r *http.Request) {
	a.sendDashboard(w, r, true)
}

func (a *app) leadsDashboard(w http.ResponseWriter, r *http.Request) {
	a.sendDashboard(w, r, false)
}
