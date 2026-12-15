ALTER TABLE market_listings ADD COLUMN is_public INTEGER NOT NULL DEFAULT 0
  CONSTRAINT market_listings_public CHECK (is_public IN (0, 1));

CREATE INDEX market_listings_public_page ON market_listings (published_at, id) WHERE is_public = 1;
