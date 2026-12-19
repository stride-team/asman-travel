CREATE TABLE site_settings (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  announcement_enabled boolean NOT NULL DEFAULT false,
  announcement_ru text NOT NULL DEFAULT '' CHECK (length(announcement_ru) <= 240),
  announcement_ky text NOT NULL DEFAULT '' CHECK (length(announcement_ky) <= 240),
  announcement_en text NOT NULL DEFAULT '' CHECK (length(announcement_en) <= 240),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (NOT announcement_enabled OR announcement_ru <> '' OR announcement_ky <> '' OR announcement_en <> '')
);
INSERT INTO site_settings (singleton) VALUES (true);
