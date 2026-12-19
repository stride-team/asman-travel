CREATE TABLE tours (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(slug) BETWEEN 2 AND 80),
    title text NOT NULL CHECK (length(title) BETWEEN 2 AND 120),
    region text NOT NULL CHECK (region IN ('turkey','egypt','asia','europe')),
    destination text NOT NULL CHECK (length(destination) BETWEEN 2 AND 120),
    summary text NOT NULL DEFAULT '',
    description text NOT NULL DEFAULT '',
    departure_city text NOT NULL DEFAULT '',
    departure_date date,
    nights integer CHECK (nights BETWEEN 1 AND 365),
    travelers_max integer CHECK (travelers_max BETWEEN 1 AND 30),
    price_amount bigint CHECK (price_amount BETWEEN 1 AND 100000000),
    price_currency text NOT NULL DEFAULT '',
    price_unit text NOT NULL DEFAULT '',
    meal_plan text NOT NULL DEFAULT '',
    hotel_stars integer CHECK (hotel_stars BETWEEN 1 AND 5),
    image text NOT NULL DEFAULT '',
    hot boolean NOT NULL DEFAULT false,
    published boolean NOT NULL DEFAULT false,
    expires_at timestamptz,
    source text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK ((price_amount IS NULL AND price_currency='' AND price_unit='') OR
           (price_amount IS NOT NULL AND price_currency IN ('KGS','USD','EUR') AND price_unit IN ('person','booking'))),
    CHECK (NOT published OR (source<>'' AND (expires_at IS NOT NULL OR departure_date IS NOT NULL)))
);
CREATE INDEX tours_public_region_date ON tours(region,departure_date) WHERE published;
CREATE INDEX tours_public_hot_expiry ON tours(expires_at,departure_date) WHERE published AND hot;
CREATE INDEX tours_public_newest ON tours(updated_at DESC,id DESC) WHERE published;

CREATE TABLE leads (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name text NOT NULL CHECK (length(name) BETWEEN 2 AND 100),
    phone text NOT NULL CHECK (length(phone) BETWEEN 7 AND 35),
    region text NOT NULL DEFAULT '' CHECK (region IN ('','turkey','egypt','asia','europe')),
    budget text NOT NULL DEFAULT '' CHECK (length(budget)<=100),
    dates text NOT NULL DEFAULT '' CHECK (length(dates)<=120),
    travelers integer NOT NULL CHECK (travelers BETWEEN 1 AND 30),
    consent boolean NOT NULL CHECK (consent),
    comment text NOT NULL DEFAULT '' CHECK (length(comment)<=1000),
    tour_id bigint REFERENCES tours(id) ON DELETE SET NULL,
    tour_slug text NOT NULL DEFAULT '',
    status text NOT NULL DEFAULT 'new' CHECK (status IN ('new','in_progress','contacted','proposal','completed','cancelled')),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX leads_queue ON leads(status,created_at DESC,id DESC);
CREATE INDEX leads_newest ON leads(created_at DESC,id DESC);
CREATE INDEX leads_tour_id ON leads(tour_id) WHERE tour_id IS NOT NULL;

CREATE TABLE lead_status_history (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    lead_id bigint NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
    prior_status text,
    new_status text NOT NULL CHECK (new_status IN ('new','in_progress','contacted','proposal','completed','cancelled')),
    changed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX lead_status_history_lead ON lead_status_history(lead_id,id DESC);

CREATE TABLE audit_logs (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    resource text NOT NULL,
    record_key text NOT NULL,
    action text NOT NULL CHECK (action IN ('create','update','delete','publish','archive')),
    details jsonb NOT NULL DEFAULT '{}',
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_resource_key ON audit_logs(resource,record_key,id DESC);
