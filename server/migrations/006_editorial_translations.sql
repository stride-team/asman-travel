CREATE TABLE editorial_translations (
    entry_id bigint NOT NULL REFERENCES editorial_entries(id) ON DELETE CASCADE,
    language text NOT NULL CHECK (language IN ('ky','en')),
    title text NOT NULL CHECK (length(title) BETWEEN 2 AND 120),
    summary text NOT NULL DEFAULT '' CHECK (length(summary) <= 500),
    body text NOT NULL DEFAULT '' CHECK (length(body) <= 18000),
    seo_title text NOT NULL DEFAULT '' CHECK (length(seo_title) <= 120),
    seo_description text NOT NULL DEFAULT '' CHECK (length(seo_description) <= 250),
    published boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY(entry_id,language),
    CHECK (NOT published OR (summary<>'' OR body<>''))
);
