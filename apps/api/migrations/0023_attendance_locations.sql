-- One optional point per self-recorded check-in or check-out. It is private to the worker until they share it. After
-- that the foreman relies on the distance, which stays even when the worker erases the exact point.
CREATE TABLE attendance_locations (
  event_id TEXT PRIMARY KEY NOT NULL REFERENCES attendance_events (id),
  account_id TEXT NOT NULL REFERENCES accounts (id),
  latitude REAL,
  longitude REAL,
  accuracy_meters REAL NOT NULL,
  fixed_at INTEGER NOT NULL,
  -- From the job's pin when the point was received; the pin can move later.
  distance_meters INTEGER NOT NULL,
  shared_at INTEGER,
  CONSTRAINT attendance_locations_point CHECK (
    (latitude IS NULL) = (longitude IS NULL) AND (latitude IS NOT NULL OR shared_at IS NOT NULL)
    AND (latitude IS NULL OR (latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180))
  ),
  -- The accuracy limit mirrors ATTENDANCE_LOCATION_POLICY in the domain package.
  CONSTRAINT attendance_locations_values CHECK (
    accuracy_meters BETWEEN 0 AND 100 AND distance_meters >= 0
    AND typeof(fixed_at) = 'integer' AND typeof(distance_meters) = 'integer'
    AND (shared_at IS NULL OR typeof(shared_at) = 'integer')
  )
);
CREATE INDEX attendance_locations_account ON attendance_locations (account_id, fixed_at, event_id);

CREATE TRIGGER attendance_locations_guard BEFORE INSERT ON attendance_locations
WHEN NEW.latitude IS NULL OR NEW.shared_at IS NOT NULL
  OR EXISTS (SELECT 1 FROM attendance_locations WHERE event_id = NEW.event_id)
  OR NOT EXISTS (SELECT 1 FROM attendance_events WHERE id = NEW.event_id AND source = 'self' AND actor_id = NEW.account_id)
BEGIN SELECT RAISE(ABORT, 'an attendance location starts private, once, with the worker''s own event'); END;

CREATE TRIGGER attendance_locations_change BEFORE UPDATE ON attendance_locations
WHEN NEW.event_id IS NOT OLD.event_id OR NEW.account_id IS NOT OLD.account_id OR NEW.accuracy_meters IS NOT OLD.accuracy_meters
  OR NEW.fixed_at IS NOT OLD.fixed_at OR NEW.distance_meters IS NOT OLD.distance_meters
  OR NOT (
    (OLD.shared_at IS NULL AND NEW.shared_at IS NOT NULL AND NEW.latitude IS OLD.latitude AND NEW.longitude IS OLD.longitude)
    OR (OLD.shared_at IS NOT NULL AND NEW.shared_at IS OLD.shared_at AND NEW.latitude IS NULL AND NEW.longitude IS NULL)
  )
BEGIN SELECT RAISE(ABORT, 'an attendance location can only be shared once, or lose its point after that'); END;

CREATE TRIGGER attendance_locations_no_delete_shared BEFORE DELETE ON attendance_locations
WHEN OLD.shared_at IS NOT NULL
BEGIN SELECT RAISE(ABORT, 'a shared attendance location keeps its distance'); END;
