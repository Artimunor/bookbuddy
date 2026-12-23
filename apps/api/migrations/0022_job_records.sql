-- Accounting needs the site as it was when the job ended, and a place can be renamed or moved later. Each job
-- keeps its own copy: it follows the place until the job first leaves 'open' and never changes afterwards.
-- Access checks stay on the live place.
ALTER TABLE jobs ADD COLUMN site_alias TEXT;
-- NULL on a fixed copy means the address was not recorded.
ALTER TABLE jobs ADD COLUMN site_address TEXT;
ALTER TABLE jobs ADD COLUMN site_pin TEXT;
ALTER TABLE jobs ADD COLUMN site_fixed_at INTEGER
  CONSTRAINT jobs_site_fixed_at CHECK (site_fixed_at IS NULL OR typeof(site_fixed_at) = 'integer');

-- A payment correction reopens a job that had already ended, so an open job with one ended when it was both
-- signed off and paid. The place may have moved between that end and the correction.
WITH first_end (job_id, at) AS (
  SELECT b.job_id, min(max(s.at, paid.at)) FROM paid_records AS corrected
  JOIN paid_records AS paid ON paid.id = corrected.prior_id
  JOIN bills AS b ON b.id = corrected.bill_id
  JOIN sign_offs AS s ON s.job_id = b.job_id AND s.at < corrected.at
  WHERE corrected.kind = 'corrected' GROUP BY b.job_id
)
UPDATE jobs SET site_fixed_at = coalesce((SELECT at FROM first_end WHERE job_id = jobs.id), closed_at, unixepoch() * 1000)
WHERE state <> 'open' OR id IN (SELECT job_id FROM first_end);

-- An ended job gets today's address only with proof that the place has not moved since: it never moved, or the
-- requester's request right at submission was issued for the address revision the place still has.
UPDATE jobs SET site_alias = p.alias,
  site_address = CASE WHEN jobs.site_fixed_at IS NULL OR p.address_revision = 0 OR EXISTS (
    SELECT 1 FROM requests AS r JOIN place_grants AS g ON g.place_id = p.id AND g.account_id = jobs.requester_id
    WHERE r.job_id = jobs.id AND g.capability = 'request' AND g.address_revision = p.address_revision
      AND g.valid_from <= r.submitted_at AND (g.valid_until IS NULL OR g.valid_until > r.submitted_at)
      AND (g.revoked_at IS NULL OR g.revoked_at > r.submitted_at)
  ) THEN p.normalized_address END,
  -- Nothing records when a pin was moved.
  site_pin = CASE WHEN jobs.site_fixed_at IS NULL THEN p.pin END
FROM places AS p WHERE p.id = jobs.place_id;

CREATE TRIGGER jobs_site_copy AFTER INSERT ON jobs
BEGIN
  UPDATE jobs SET (site_alias, site_address, site_pin) = (SELECT alias, normalized_address, pin FROM places WHERE id = NEW.place_id)
  WHERE id = NEW.id;
  UPDATE jobs SET site_fixed_at = coalesce(closed_at, unixepoch() * 1000) WHERE id = NEW.id AND state <> 'open';
END;

-- Every job that is not open is fixed; naming the state lets the place index skip the finished ones.
CREATE TRIGGER jobs_site_follow AFTER UPDATE OF alias, normalized_address, pin ON places
WHEN NEW.alias IS NOT OLD.alias OR NEW.normalized_address IS NOT OLD.normalized_address OR NEW.pin IS NOT OLD.pin
BEGIN
  UPDATE jobs SET site_alias = NEW.alias, site_address = NEW.normalized_address, site_pin = NEW.pin
  WHERE place_id = NEW.id AND state = 'open' AND site_fixed_at IS NULL;
END;

CREATE TRIGGER jobs_site_fix AFTER UPDATE OF state ON jobs
WHEN NEW.state <> 'open' AND NEW.site_fixed_at IS NULL
BEGIN
  UPDATE jobs SET site_fixed_at = coalesce(NEW.closed_at, unixepoch() * 1000) WHERE id = NEW.id;
END;

CREATE TRIGGER jobs_site_fixed BEFORE UPDATE OF site_alias, site_address, site_pin, site_fixed_at ON jobs
WHEN OLD.site_fixed_at IS NOT NULL AND (NEW.site_alias IS NOT OLD.site_alias OR NEW.site_address IS NOT OLD.site_address
  OR NEW.site_pin IS NOT OLD.site_pin OR NEW.site_fixed_at IS NOT OLD.site_fixed_at)
BEGIN SELECT RAISE(ABORT, 'the site of an ended job is fixed'); END;

-- A withdrawal, an archived place and a handover all delete the open request, and its machine translation goes with it.
-- A claim inserts the job's request under the same id first, and the translation then belongs to the job.
CREATE TRIGGER open_requests_erase_translation AFTER DELETE ON open_requests
WHEN NOT EXISTS (SELECT 1 FROM requests WHERE job_id = OLD.id)
BEGIN
  DELETE FROM document_translations WHERE subject_kind = 'request' AND subject_id = OLD.id;
END;
