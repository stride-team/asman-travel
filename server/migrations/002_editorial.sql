CREATE TABLE editorial_entries (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    collection text NOT NULL CHECK (collection IN ('destinations','resorts','hotels','services','articles','reviews')),
    slug text NOT NULL CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(slug) BETWEEN 2 AND 80),
    title text NOT NULL CHECK (length(title) BETWEEN 2 AND 120),
    summary text NOT NULL DEFAULT '' CHECK (length(summary)<=500),
    body text NOT NULL DEFAULT '' CHECK (length(body)<=18000),
    image text NOT NULL DEFAULT '',
    seo_title text NOT NULL DEFAULT '',
    seo_description text NOT NULL DEFAULT '',
    source text NOT NULL DEFAULT '',
    published boolean NOT NULL DEFAULT false,
    permission_confirmed boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE(collection,slug),
    CHECK (NOT published OR (source<>'' AND (summary<>'' OR body<>'') AND (collection<>'reviews' OR permission_confirmed)))
);
CREATE INDEX editorial_visible ON editorial_entries(collection,updated_at DESC,id DESC) WHERE published;

CREATE TABLE media (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    public_id text NOT NULL UNIQUE CHECK (public_id ~ '^[0-9a-f]{32}$'),
    name text NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
    content_type text NOT NULL CHECK (content_type IN ('image/jpeg','image/png')),
    width integer NOT NULL CHECK (width BETWEEN 1 AND 4096),
    height integer NOT NULL CHECK (height BETWEEN 1 AND 4096),
    data bytea NOT NULL CHECK (octet_length(data) BETWEEN 1 AND 8388608),
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK (width*height<=12000000)
);
