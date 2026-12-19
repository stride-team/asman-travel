package main

import (
	"context"
	"embed"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

//go:embed migrations/*.sql
var migrations embed.FS

var (
	errNotFound = errors.New("not found")
	errConflict = errors.New("already exists")
)

type store interface {
	Ping(context.Context) error
	ListTours(context.Context, TourFilter) ([]Tour, int, error)
	PublicTour(context.Context, string) (Tour, error)
	AdminTours(context.Context) ([]AdminTour, error)
	AdminTour(context.Context, string) (AdminTour, error)
	SaveTour(context.Context, string, TourInput) (AdminTour, error)
	DeleteTour(context.Context, string) error
	CreateLead(context.Context, LeadInput) (int64, error)
	AdminLeads(context.Context, string, int, int) ([]Lead, error)
	UpdateLeadStatus(context.Context, int64, string) (Lead, error)
}

type pgStore struct{ pool *pgxpool.Pool }

func connect(ctx context.Context, dsn string) (*pgStore, error) {
	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		return nil, errors.New("DATABASE_URL is invalid")
	}
	cfg.MaxConns = 8
	cfg.ConnConfig.ConnectTimeout = 5 * time.Second
	cfg.ConnConfig.RuntimeParams["statement_timeout"] = "5000"
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		return nil, err
	}
	if err = pool.Ping(ctx); err != nil {
		pool.Close()
		return nil, err
	}
	p := &pgStore{pool: pool}
	if err = p.migrate(ctx); err != nil {
		pool.Close()
		return nil, err
	}
	return p, nil
}
func (p *pgStore) Ping(ctx context.Context) error { return p.pool.Ping(ctx) }

// A single advisory lock and transaction prevent partial migrations and make
// concurrent startups deterministic on the same database.
func (p *pgStore) migrate(ctx context.Context) error {
	tx, err := p.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(context.Background())
	if _, err = tx.Exec(ctx, "SELECT pg_advisory_xact_lock(41297231502071013)"); err != nil {
		return err
	}
	if _, err = tx.Exec(ctx, "CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())"); err != nil {
		return err
	}
	files, err := migrations.ReadDir("migrations")
	if err != nil {
		return err
	}
	for _, f := range files {
		if f.IsDir() || !strings.HasSuffix(f.Name(), ".sql") {
			continue
		}
		var applied bool
		if err = tx.QueryRow(ctx, "SELECT EXISTS (SELECT 1 FROM schema_migrations WHERE name=$1)", f.Name()).Scan(&applied); err != nil {
			return err
		}
		if applied {
			continue
		}
		b, err := migrations.ReadFile("migrations/" + f.Name())
		if err != nil {
			return err
		}
		if _, err = tx.Exec(ctx, string(b)); err != nil {
			return fmt.Errorf("migration %s: %w", f.Name(), err)
		}
		if _, err = tx.Exec(ctx, "INSERT INTO schema_migrations(name) VALUES($1)", f.Name()); err != nil {
			return err
		}
	}
	return tx.Commit(ctx)
}

const tourCols = "slug,title,region,destination,summary,description,departure_city,to_char(departure_date,'YYYY-MM-DD'),nights,travelers_max,price_amount,price_currency,price_unit,meal_plan,hotel_stars,image,hot,tour_details"
const adminTourCols = tourCols + ",published,expires_at,source,id,updated_at"
const activeTour = "published AND (departure_date IS NULL OR departure_date >= (now() AT TIME ZONE 'Asia/Bishkek')::date) AND (expires_at IS NULL OR expires_at>now())"
const leadCols = "id,name,phone,region,budget,dates,travelers,consent,comment,tour_slug,status,created_at,updated_at,departure_city,nights,adults,children,travel_style,currency"

func tourTargets(v *Tour) []any {
	return []any{&v.Slug, &v.Title, &v.Region, &v.Destination, &v.Summary, &v.Description, &v.DepartureCity, &v.DepartureDate, &v.Nights, &v.TravelersMax, &v.PriceAmount, &v.PriceCurrency, &v.PriceUnit, &v.MealPlan, &v.HotelStars, &v.Image, &v.Hot, &v.Details}
}

type rowScanner interface{ Scan(...any) error }

func scanAdmin(v *AdminTour, r rowScanner) error {
	var expiry *time.Time
	err := r.Scan(append(tourTargets(&v.Tour), &v.Published, &expiry, &v.Source, &v.ID, &v.UpdatedAt)...)
	if expiry != nil {
		s := expiry.UTC().Format(time.RFC3339)
		v.ExpiresAt = &s
	}
	return mapDBErr(err)
}
func scanLead(v *Lead, r rowScanner) error {
	return mapDBErr(r.Scan(&v.ID, &v.Name, &v.Phone, &v.Region, &v.Budget, &v.Dates, &v.Travelers, &v.Consent, &v.Comment, &v.TourSlug, &v.Status, &v.CreatedAt, &v.UpdatedAt, &v.DepartureCity, &v.Nights, &v.Adults, &v.Children, &v.TravelStyle, &v.Currency))
}
func mapDBErr(err error) error {
	if errors.Is(err, pgx.ErrNoRows) {
		return errNotFound
	}
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "23505" {
		return errConflict
	}
	return err
}

func (p *pgStore) ListTours(ctx context.Context, f TourFilter) ([]Tour, int, error) {
	const where = activeTour + `
	  AND (@region='' OR region=@region)
	  AND (@hot=false OR hot)
	  AND (@q='' OR strpos(lower(concat_ws(' ',title,destination,summary,description,tour_details->>'hotelName',tour_details->>'resort')),lower(@q))>0)
	  AND (@city='' OR strpos(lower(departure_city),lower(@city))>0)
	  AND (@dateFrom='' OR departure_date>=NULLIF(@dateFrom,'')::date)
	  AND (@dateTo='' OR departure_date<=NULLIF(@dateTo,'')::date)
	  AND (@currency='' OR price_currency=@currency)
	  AND (@maxPrice=0 OR price_amount<=@maxPrice)
	  AND (@minNights=0 OR nights>=@minNights)
	  AND (@maxNights=0 OR nights<=@maxNights)
	  AND (@travelers=0 OR travelers_max>=@travelers)
	  AND (@stars=0 OR hotel_stars=@stars)
	  AND (@meal='' OR lower(meal_plan)=lower(@meal))
      AND (@resort='' OR strpos(lower(tour_details->>'resort'),lower(@resort))>0)
      AND (@style='' OR tour_details->>'travelStyle'=@style)`
	args := pgx.NamedArgs{"region": f.Region, "hot": f.Hot, "q": f.Query, "city": f.City, "dateFrom": f.DateFrom, "dateTo": f.DateTo,
		"currency": f.Currency, "maxPrice": f.MaxPrice, "minNights": f.MinNights, "maxNights": f.MaxNights,
		"travelers": f.Travelers, "stars": f.Stars, "meal": f.MealPlan, "resort": f.Resort, "style": f.TravelStyle}
	order := map[string]string{
		"date":       "departure_date ASC NULLS LAST,id DESC",
		"price_asc":  "price_amount IS NULL,price_currency,price_amount ASC,id DESC",
		"price_desc": "price_amount IS NULL,price_currency,price_amount DESC,id DESC",
		"latest":     "updated_at DESC,id DESC",
	}[f.Sort]
	if order == "" {
		order = "updated_at DESC,id DESC"
	}
	// Consistent count/page even when editors publish concurrently.
	tx, err := p.pool.BeginTx(ctx, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly})
	if err != nil {
		return nil, 0, err
	}
	defer tx.Rollback(context.Background())
	var total int
	if err = tx.QueryRow(ctx, "SELECT count(*) FROM tours WHERE "+where, args).Scan(&total); err != nil {
		return nil, 0, err
	}
	out := make([]Tour, 0)
	if offset := (f.Page - 1) * f.Limit; offset < total {
		args["limit"] = f.Limit
		args["offset"] = offset
		rows, e := tx.Query(ctx, "SELECT "+tourCols+" FROM tours WHERE "+where+" ORDER BY "+order+" LIMIT @limit OFFSET @offset", args)
		if e != nil {
			return nil, 0, e
		}
		for rows.Next() {
			var v Tour
			if e = rows.Scan(tourTargets(&v)...); e != nil {
				rows.Close()
				return nil, 0, e
			}
			out = append(out, v)
		}
		rows.Close()
		if e = rows.Err(); e != nil {
			return nil, 0, e
		}
	}
	if err = tx.Commit(ctx); err != nil {
		return nil, 0, err
	}
	return out, total, nil
}

func (p *pgStore) PublicTour(ctx context.Context, slug string) (v Tour, err error) {
	err = mapDBErr(p.pool.QueryRow(ctx, "SELECT "+tourCols+" FROM tours WHERE slug=$1 AND "+activeTour, slug).Scan(tourTargets(&v)...))
	return
}
func (p *pgStore) AdminTour(ctx context.Context, slug string) (v AdminTour, err error) {
	err = scanAdmin(&v, p.pool.QueryRow(ctx, "SELECT "+adminTourCols+" FROM tours WHERE slug=$1", slug))
	return
}
func (p *pgStore) AdminTours(ctx context.Context) ([]AdminTour, error) {
	rows, err := p.pool.Query(ctx, "SELECT "+adminTourCols+" FROM tours ORDER BY updated_at DESC,id DESC LIMIT 200")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]AdminTour, 0)
	for rows.Next() {
		var v AdminTour
		if err = scanAdmin(&v, rows); err != nil {
			return nil, err
		}
		out = append(out, v)
	}
	return out, rows.Err()
}
func (p *pgStore) SaveTour(ctx context.Context, oldSlug string, in TourInput) (v AdminTour, err error) {
	const fields = "slug,title,region,destination,summary,description,departure_city,departure_date,nights,travelers_max,price_amount,price_currency,price_unit,meal_plan,hotel_stars,image,hot,published,expires_at,source,tour_details"
	const values = "$1,$2,$3,$4,$5,$6,$7,$8::text::date,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19::text::timestamptz,$20,"
	var details json.RawMessage
	if in.Details != nil {
		details, err = json.Marshal(in.Details)
		if err != nil {
			return
		}
	}
	args := []any{in.Slug, in.Title, in.Region, in.Destination, in.Summary, in.Description, in.DepartureCity, in.DepartureDate,
		in.Nights, in.TravelersMax, in.PriceAmount, in.PriceCurrency, in.PriceUnit, in.MealPlan, in.HotelStars, in.Image, in.Hot, in.Published, in.ExpiresAt, in.Source, details}
	tx, err := p.pool.Begin(ctx)
	if err != nil {
		return v, err
	}
	defer tx.Rollback(context.Background())
	action := "create"
	if oldSlug == "" {
		err = scanAdmin(&v, tx.QueryRow(ctx, "INSERT INTO tours("+fields+") VALUES("+values+"COALESCE($21::jsonb,'{}'::jsonb)) RETURNING "+adminTourCols, args...))
	} else {
		var published bool
		err = mapDBErr(tx.QueryRow(ctx, "SELECT published FROM tours WHERE slug=$1 FOR UPDATE", oldSlug).Scan(&published))
		if err != nil {
			return v, err
		}
		action = "update"
		if published != in.Published {
			if in.Published {
				action = "publish"
			} else {
				action = "archive"
			}
		}
		args = append(args, oldSlug)
		err = scanAdmin(&v, tx.QueryRow(ctx, "UPDATE tours SET ("+fields+")=("+values+"COALESCE($21::jsonb,tour_details)),updated_at=now() WHERE slug=$22 RETURNING "+adminTourCols, args...))
	}
	if err != nil {
		return v, err
	}
	if err = writeAudit(ctx, tx, "tour", v.Slug, action, map[string]any{"tourId": v.ID, "previousSlug": oldSlug, "priceAmount": v.PriceAmount, "currency": v.PriceCurrency, "published": v.Published, "departureDate": v.DepartureDate, "expiresAt": v.ExpiresAt}); err != nil {
		return v, err
	}
	return v, tx.Commit(ctx)
}
func (p *pgStore) DeleteTour(ctx context.Context, slug string) error {
	tx, err := p.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(context.Background())
	var id int64
	if err = mapDBErr(tx.QueryRow(ctx, "DELETE FROM tours WHERE slug=$1 RETURNING id", slug).Scan(&id)); err != nil {
		return err
	}
	if err = writeAudit(ctx, tx, "tour", slug, "delete", map[string]any{"tourId": id}); err != nil {
		return err
	}
	return tx.Commit(ctx)
}
func writeAudit(ctx context.Context, tx pgx.Tx, resource, key, action string, details map[string]any) error {
	b, err := json.Marshal(details)
	if err != nil {
		return err
	}
	_, err = tx.Exec(ctx, "INSERT INTO audit_logs(resource,record_key,action,details,actor_user_id) VALUES($1,$2,$3,$4,$5)", resource, key, action, b, staffActor(ctx))
	return err
}
func (p *pgStore) CreateLead(ctx context.Context, v LeadInput) (int64, error) {
	tx, err := p.pool.Begin(ctx)
	if err != nil {
		return 0, err
	}
	defer tx.Rollback(context.Background())
	var tourID *int64
	if v.TourSlug != "" {
		var positive int64
		if err = mapDBErr(tx.QueryRow(ctx, "SELECT id FROM tours WHERE slug=$1 AND "+activeTour+" FOR KEY SHARE", v.TourSlug).Scan(&positive)); err != nil {
			return 0, err
		}
		tourID = &positive
	}
	var id int64
	if err = tx.QueryRow(ctx, `INSERT INTO leads(name,phone,region,budget,dates,travelers,consent,comment,tour_id,tour_slug,departure_city,nights,adults,children,travel_style,currency)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING id`,
		v.Name, v.Phone, v.Region, v.Budget, v.Dates, v.Travelers, v.Consent, v.Comment, tourID, v.TourSlug, v.DepartureCity, v.Nights, v.Adults, v.Children, v.TravelStyle, v.Currency).Scan(&id); err != nil {
		return 0, err
	}
	if _, err = tx.Exec(ctx, "INSERT INTO lead_status_history(lead_id,new_status) VALUES($1,'new')", id); err != nil {
		return 0, err
	}
	if err = tx.Commit(ctx); err != nil {
		return 0, err
	}
	return id, nil
}
func (p *pgStore) AdminLeads(ctx context.Context, status string, page, limit int) ([]Lead, error) {
	rows, err := p.pool.Query(ctx, "SELECT "+leadCols+" FROM leads WHERE ($1='' OR status=$1) ORDER BY created_at DESC,id DESC LIMIT $2 OFFSET $3", status, limit, (page-1)*limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]Lead, 0)
	for rows.Next() {
		var v Lead
		if err = scanLead(&v, rows); err != nil {
			return nil, err
		}
		out = append(out, v)
	}
	return out, rows.Err()
}
func (p *pgStore) UpdateLeadStatus(ctx context.Context, id int64, status string) (v Lead, err error) {
	tx, err := p.pool.Begin(ctx)
	if err != nil {
		return v, err
	}
	defer tx.Rollback(context.Background())
	err = scanLead(&v, tx.QueryRow(ctx, "SELECT "+leadCols+" FROM leads WHERE id=$1 FOR UPDATE", id))
	if err != nil {
		return
	}
	prior := v.Status
	if prior != status {
		err = scanLead(&v, tx.QueryRow(ctx, "UPDATE leads SET status=$2,updated_at=now() WHERE id=$1 RETURNING "+leadCols, id, status))
		if err != nil {
			return
		}
		if _, err = tx.Exec(ctx, "INSERT INTO lead_status_history(lead_id,prior_status,new_status) VALUES($1,$2,$3)", id, prior, status); err != nil {
			return v, err
		}
	}
	return v, tx.Commit(ctx)
}
