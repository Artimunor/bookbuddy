-- A table-level CHECK names the column, so SQLite cannot drop it in place.
CREATE TABLE account_preferences_rebuild AS SELECT * FROM account_preferences;
DROP TABLE account_preferences;

CREATE TABLE account_preferences (
  account_id TEXT PRIMARY KEY NOT NULL REFERENCES accounts (id),
  ui_locale TEXT,
  reading_locale TEXT,
  display_zone TEXT,
  theme TEXT NOT NULL DEFAULT 'system',
  field_mode INTEGER,
  two_clock INTEGER NOT NULL DEFAULT 0,
  revision INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT account_preferences_theme CHECK (theme IN ('system', 'light', 'dark')),
  CONSTRAINT account_preferences_field_mode CHECK (field_mode IS NULL OR field_mode IN (0, 1)),
  CONSTRAINT account_preferences_two_clock CHECK (two_clock IN (0, 1)),
  CONSTRAINT account_preferences_revision CHECK (revision >= 0)
);

-- Turning the second clock on now implies foreman timezone visibility, so accounts
-- without prior sharing consent start off and no off row keeps a saved display zone.
-- Bumping revision forces stale two-switch clients to reload instead of opting in blindly.
INSERT INTO account_preferences (account_id, ui_locale, reading_locale, display_zone, theme, field_mode, two_clock, revision)
SELECT account_id, ui_locale, reading_locale,
  CASE WHEN two_clock = 1 AND share_display_zone = 1 THEN display_zone ELSE NULL END,
  theme, field_mode, two_clock AND share_display_zone, revision + 1
FROM account_preferences_rebuild;
DROP TABLE account_preferences_rebuild;
