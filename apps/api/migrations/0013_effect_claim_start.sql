ALTER TABLE effect_outbox ADD COLUMN push_cursor TEXT;

-- Legacy consumers omit started_at, including between migration and deployment.
-- Zero means possibly started at an unknown time; new reservations write NULL.
ALTER TABLE effect_claims ADD COLUMN started_at INTEGER DEFAULT 0;
ALTER TABLE effect_claims ADD COLUMN push_through TEXT;
ALTER TABLE effect_claims ADD COLUMN accepted_at INTEGER;

-- Existing open attempts may already have reached their providers.
UPDATE effect_claims SET started_at = claimed_at WHERE result_code IS NULL;

CREATE UNIQUE INDEX effect_claims_open ON effect_claims(effect_id) WHERE result_code IS NULL;
