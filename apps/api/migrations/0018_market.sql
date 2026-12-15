CREATE TABLE market_cities (
  id TEXT PRIMARY KEY NOT NULL,
  country_code TEXT NOT NULL,
  region_id TEXT,
  region_name TEXT,
  city_name TEXT NOT NULL,
  x REAL NOT NULL,
  y REAL NOT NULL,
  z REAL NOT NULL,
  CONSTRAINT market_cities_identity CHECK (
    id GLOB '[1-9]*' AND id NOT GLOB '*[^0-9]*' AND country_code GLOB '[A-Z][A-Z]'
  ),
  CONSTRAINT market_cities_region CHECK (
    (region_id IS NULL AND region_name IS NULL) OR
    (region_id IS NOT NULL AND region_name IS NOT NULL AND region_id GLOB country_code || '.?*')
  ),
  CONSTRAINT market_cities_vector CHECK (x BETWEEN -1 AND 1 AND y BETWEEN -1 AND 1 AND z BETWEEN -1 AND 1)
);
CREATE INDEX market_cities_region ON market_cities (country_code, region_id, id);
CREATE INDEX market_cities_z ON market_cities (z);

CREATE TABLE market_listings (
  id TEXT PRIMARY KEY NOT NULL,
  author_id TEXT NOT NULL REFERENCES accounts (id),
  team_grant_id TEXT REFERENCES membership_roles (id),
  kind TEXT NOT NULL,
  city_id TEXT NOT NULL REFERENCES market_cities (id),
  display_name TEXT,
  service TEXT NOT NULL,
  description TEXT NOT NULL,
  search_text TEXT NOT NULL,
  published_at INTEGER NOT NULL,
  CONSTRAINT market_listings_kind CHECK (kind IN ('work', 'individual', 'team')),
  CONSTRAINT market_listings_scope CHECK (
    (kind = 'team' AND team_grant_id IS NOT NULL AND display_name IS NULL) OR
    (kind <> 'team' AND team_grant_id IS NULL AND display_name IS NOT NULL)
  )
);
CREATE INDEX market_listings_kind_page ON market_listings (kind, published_at, id);
CREATE INDEX market_listings_workers_page ON market_listings (published_at, id) WHERE kind IN ('individual', 'team');
CREATE INDEX market_listings_city_page ON market_listings (city_id, kind, published_at, id);
CREATE INDEX market_listings_author ON market_listings (author_id, published_at, id);
CREATE INDEX market_listings_team ON market_listings (team_grant_id) WHERE team_grant_id IS NOT NULL;

-- Consent belongs to the original mailbox and role grant, not their successors.
CREATE TRIGGER market_purge_author
AFTER UPDATE OF email_normalized, state ON accounts
WHEN NEW.email_normalized <> OLD.email_normalized OR (NEW.state = 'closed' AND OLD.state <> 'closed')
BEGIN
  DELETE FROM market_listings WHERE author_id = OLD.id;
END;

CREATE TRIGGER market_purge_team_grant
AFTER UPDATE OF revoked_at ON membership_roles
WHEN OLD.role = 'provider_admin' AND OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL
BEGIN
  DELETE FROM market_listings WHERE team_grant_id = OLD.id;
END;
