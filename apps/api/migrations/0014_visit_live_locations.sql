-- Ephemeral opt-in live arrival locations (2-way: crew lead / workers and customer).
-- Stores ONLY the single latest coordinate per (visit_id, account_id) — zero route history.
-- Rows expire automatically (15-minute TTL) and are purged immediately on check-in or visit completion.
CREATE TABLE visit_live_locations (
  visit_id TEXT NOT NULL REFERENCES visits(id) ON DELETE CASCADE,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('foreman', 'worker', 'customer')),
  is_crew_lead INTEGER NOT NULL DEFAULT 0 CHECK (is_crew_lead IN (0, 1)),
  latitude REAL NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude REAL NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  heading REAL CHECK (heading IS NULL OR (heading >= 0 AND heading <= 360)),
  accuracy_meters REAL CHECK (accuracy_meters IS NULL OR (accuracy_meters >= 0 AND accuracy_meters <= 5000)),
  updated_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL CHECK (expires_at > updated_at),
  PRIMARY KEY (visit_id, account_id)
);

CREATE INDEX visit_live_locations_visit_expiry_idx
  ON visit_live_locations (visit_id, expires_at);

-- Auto-purge a worker's ephemeral live location immediately upon accepted arrival check-in.
CREATE TRIGGER purge_live_location_on_arrival
AFTER INSERT ON attendance_events
WHEN NEW.kind = 'arrival' AND NEW.review_state = 'accepted'
BEGIN
  DELETE FROM visit_live_locations
  WHERE visit_id = (
    SELECT sh.visit_id
    FROM assignments a
    JOIN shift_slots slot ON slot.id = a.slot_id
    JOIN shifts sh ON sh.id = slot.shift_id
    WHERE a.id = NEW.assignment_id
  )
  AND account_id = (
    SELECT m.account_id
    FROM assignments a
    JOIN memberships m ON m.id = a.worker_membership_id
    WHERE a.id = NEW.assignment_id
  );
END;

-- Auto-purge all ephemeral live locations when a visit finishes or is cancelled.
CREATE TRIGGER purge_live_locations_on_visit_end
AFTER UPDATE OF state ON visits
WHEN NEW.state IN ('finished', 'cancelled')
BEGIN
  DELETE FROM visit_live_locations WHERE visit_id = NEW.id;
END;
