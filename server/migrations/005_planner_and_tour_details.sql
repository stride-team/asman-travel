ALTER TABLE leads
    ADD COLUMN departure_city text NOT NULL DEFAULT '' CHECK (length(departure_city)<=100),
    ADD COLUMN nights integer CHECK (nights BETWEEN 1 AND 365),
    ADD COLUMN adults integer NOT NULL DEFAULT 0 CHECK (adults BETWEEN 0 AND 30),
    ADD COLUMN children integer NOT NULL DEFAULT 0 CHECK (children BETWEEN 0 AND 29),
    ADD COLUMN travel_style text NOT NULL DEFAULT '' CHECK (travel_style IN ('','beach','city','family','adventure','wellness')),
    ADD COLUMN currency text NOT NULL DEFAULT '' CHECK (currency IN ('','KGS','USD','EUR')),
    ADD CONSTRAINT leads_party_breakdown CHECK ((adults=0 AND children=0) OR (adults>0 AND adults+children=travelers));

ALTER TABLE tours ADD COLUMN tour_details jsonb NOT NULL DEFAULT '{}'
    CHECK (jsonb_typeof(tour_details)='object');
