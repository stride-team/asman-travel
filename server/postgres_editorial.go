package main

import (
	"context"
	"strconv"
)

const editorialCols = `slug,title,summary,body,image,seo_title,seo_description,source,published,permission_confirmed,id,updated_at,
COALESCE((SELECT jsonb_object_agg(language,jsonb_build_object('title',title,'summary',summary,'body',body,
'seoTitle',seo_title,'seoDescription',seo_description,'published',published)) FROM editorial_translations WHERE entry_id=editorial_entries.id), '{}'::jsonb)`
const mediaCols = "id,name,public_id,content_type,width,height,created_at"

func scanEditorial(v *AdminEditorial, r rowScanner) error {
	return mapDBErr(r.Scan(&v.Slug, &v.Title, &v.Summary, &v.Body, &v.Image, &v.SEOTitle, &v.SEODescription,
		&v.Source, &v.Published, &v.PermissionConfirmed, &v.ID, &v.UpdatedAt, &v.Translations))
}
func (p *pgStore) ListEditorial(ctx context.Context, c string, publicOnly bool) ([]AdminEditorial, error) {
	rows, err := p.pool.Query(ctx, "SELECT "+editorialCols+" FROM editorial_entries WHERE collection=$1 AND (NOT $2 OR published) ORDER BY updated_at DESC,id DESC LIMIT 200", c, publicOnly)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]AdminEditorial, 0)
	for rows.Next() {
		var v AdminEditorial
		if err = scanEditorial(&v, rows); err != nil {
			return nil, err
		}
		out = append(out, v)
	}
	return out, rows.Err()
}
func (p *pgStore) GetEditorial(ctx context.Context, c, slug string, publicOnly bool) (v AdminEditorial, err error) {
	err = scanEditorial(&v, p.pool.QueryRow(ctx, "SELECT "+editorialCols+" FROM editorial_entries WHERE collection=$1 AND slug=$2 AND (NOT $3 OR published)", c, slug, publicOnly))
	return
}
func (p *pgStore) SaveEditorial(ctx context.Context, c, oldSlug string, in EditorialInput) (v AdminEditorial, err error) {
	const fields = "collection,slug,title,summary,body,image,seo_title,seo_description,source,published,permission_confirmed"
	const vals = "$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11"
	args := []any{c, in.Slug, in.Title, in.Summary, in.Body, in.Image, in.SEOTitle, in.SEODescription, in.Source, in.Published, in.PermissionConfirmed}
	tx, err := p.pool.Begin(ctx)
	if err != nil {
		return v, err
	}
	defer tx.Rollback(context.Background())
	action := "create"
	if oldSlug == "" {
		err = scanEditorial(&v, tx.QueryRow(ctx, "INSERT INTO editorial_entries("+fields+") VALUES("+vals+") RETURNING "+editorialCols, args...))
	} else {
		var was bool
		if err = mapDBErr(tx.QueryRow(ctx, "SELECT published FROM editorial_entries WHERE collection=$1 AND slug=$2 FOR UPDATE", c, oldSlug).Scan(&was)); err != nil {
			return v, err
		}
		action = "update"
		if was != in.Published {
			if in.Published {
				action = "publish"
			} else {
				action = "archive"
			}
		}
		args = append(args, oldSlug)
		err = scanEditorial(&v, tx.QueryRow(ctx, "UPDATE editorial_entries SET ("+fields+")=("+vals+"),updated_at=now() WHERE collection=$1 AND slug=$12 RETURNING "+editorialCols, args...))
	}
	if err != nil {
		return v, err
	}
	if in.Translations != nil {
		for _, lang := range []string{"ky", "en"} {
			tr, exists := in.Translations[lang]
			if !exists {
				if _, err = tx.Exec(ctx, "DELETE FROM editorial_translations WHERE entry_id=$1 AND language=$2", v.ID, lang); err != nil {
					return v, err
				}
				continue
			}
			if _, err = tx.Exec(ctx, `INSERT INTO editorial_translations(entry_id,language,title,summary,body,seo_title,seo_description,published)
VALUES($1,$2,$3,$4,$5,$6,$7,$8)
ON CONFLICT(entry_id,language) DO UPDATE SET title=excluded.title,summary=excluded.summary,body=excluded.body,
seo_title=excluded.seo_title,seo_description=excluded.seo_description,published=excluded.published,updated_at=now()`,
				v.ID, lang, tr.Title, tr.Summary, tr.Body, tr.SEOTitle, tr.SEODescription, tr.Published); err != nil {
				return v, err
			}
		}
		v.Translations = in.Translations
	}
	if err = writeAudit(ctx, tx, c, v.Slug, action, map[string]any{"entryId": v.ID, "previousSlug": oldSlug, "published": v.Published}); err != nil {
		return v, err
	}
	return v, tx.Commit(ctx)
}
func (p *pgStore) DeleteEditorial(ctx context.Context, c, slug string) error {
	tx, err := p.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(context.Background())
	var id int64
	if err = mapDBErr(tx.QueryRow(ctx, "DELETE FROM editorial_entries WHERE collection=$1 AND slug=$2 RETURNING id", c, slug).Scan(&id)); err != nil {
		return err
	}
	if err = writeAudit(ctx, tx, c, slug, "delete", map[string]any{"entryId": id}); err != nil {
		return err
	}
	return tx.Commit(ctx)
}
func scanMedia(v *Media, r rowScanner, data *[]byte) error {
	var token string
	dst := []any{&v.ID, &v.Name, &token, &v.ContentType, &v.Width, &v.Height, &v.CreatedAt}
	if data != nil {
		dst = append(dst, data)
	}
	if err := mapDBErr(r.Scan(dst...)); err != nil {
		return err
	}
	ext := ".jpg"
	if v.ContentType == "image/png" {
		ext = ".png"
	}
	v.URL = "/media/" + token + ext
	return nil
}
func (p *pgStore) ListMedia(ctx context.Context) ([]Media, error) {
	rows, err := p.pool.Query(ctx, "SELECT "+mediaCols+" FROM media ORDER BY created_at DESC,id DESC LIMIT 200")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]Media, 0)
	for rows.Next() {
		var v Media
		if err = scanMedia(&v, rows, nil); err != nil {
			return nil, err
		}
		out = append(out, v)
	}
	return out, rows.Err()
}
func (p *pgStore) SaveMedia(ctx context.Context, name, kind string, x, y int, b []byte) (v Media, err error) {
	tx, err := p.pool.Begin(ctx)
	if err != nil {
		return v, err
	}
	defer tx.Rollback(context.Background())
	err = scanMedia(&v, tx.QueryRow(ctx, "INSERT INTO media(public_id,name,content_type,width,height,data) VALUES($1,$2,$3,$4,$5,$6) RETURNING "+mediaCols, newMediaID(), name, kind, x, y, b), nil)
	if err != nil {
		return v, err
	}
	if err = writeAudit(ctx, tx, "media", strconv.FormatInt(v.ID, 10), "create", map[string]any{"contentType": v.ContentType, "width": x, "height": y}); err != nil {
		return v, err
	}
	return v, tx.Commit(ctx)
}
func (p *pgStore) GetMedia(ctx context.Context, token string) (v Media, b []byte, err error) {
	err = scanMedia(&v, p.pool.QueryRow(ctx, "SELECT "+mediaCols+",data FROM media WHERE public_id=$1", token), &b)
	return
}
