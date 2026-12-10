-- Children keep their foreign keys to places across the rebuild. Copying out,
-- dropping and creating under the final name keeps them resolving by name;
-- creating a new table and renaming it fails the deferred check at commit.
PRAGMA defer_foreign_keys = ON;

DROP TRIGGER sign_offs_exact_submission;

CREATE TABLE places_rebuild AS SELECT * FROM places;
DROP TABLE places;

CREATE TABLE places (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL REFERENCES accounts (id),
  named_approver_id TEXT,
  alias TEXT NOT NULL,
  normalized_address TEXT NOT NULL,
  address_revision INTEGER NOT NULL DEFAULT 0,
  pin TEXT,
  safe_arrival_note TEXT,
  revision INTEGER NOT NULL DEFAULT 0,
  state TEXT NOT NULL,
  CONSTRAINT places_state CHECK (state IN ('pending_location', 'active', 'restricted', 'archived')),
  CONSTRAINT places_revision CHECK (revision >= 0),
  CONSTRAINT places_address_revision CHECK (typeof(address_revision) = 'integer' AND address_revision >= 0),
  CONSTRAINT places_located CHECK (state <> 'active' OR (pin IS NOT NULL AND named_approver_id IS NOT NULL)),
  CONSTRAINT places_pin CHECK (
    CASE WHEN pin IS NULL THEN 1 WHEN json_valid(pin) THEN COALESCE(
      json_type(pin) = 'object'
      AND json_type(pin, '$.latitude') IN ('integer', 'real') AND json_extract(pin, '$.latitude') BETWEEN -90 AND 90
      AND json_type(pin, '$.longitude') IN ('integer', 'real') AND json_extract(pin, '$.longitude') BETWEEN -180 AND 180,
      0
    ) ELSE 0 END
  ),
  UNIQUE (id, address_revision),
  FOREIGN KEY (id, named_approver_id) REFERENCES place_people (place_id, current_account_id)
);

-- Only in-area places are known to hold the owner's activation grants; every
-- other located place gets them from the owner's next pin.
INSERT INTO places (id, owner_id, named_approver_id, alias, normalized_address, address_revision, pin, safe_arrival_note, revision, state)
SELECT id, owner_id, named_approver_id, alias, normalized_address, address_revision, pin, safe_arrival_note, revision,
  CASE state WHEN 'in_area' THEN 'active' WHEN 'out_of_area' THEN 'pending_location' WHEN 'pending_verification' THEN 'pending_location' ELSE state END
FROM places_rebuild;
DROP TABLE places_rebuild;

CREATE INDEX places_owner_state ON places (owner_id, state, id);

CREATE TRIGGER places_address_revision_change
BEFORE UPDATE OF normalized_address, address_revision ON places
WHEN NEW.address_revision <> OLD.address_revision + (NEW.normalized_address <> OLD.normalized_address)
BEGIN SELECT RAISE(ABORT, 'address change requires the next address revision'); END;

CREATE TRIGGER sign_offs_exact_submission BEFORE INSERT ON sign_offs
BEGIN
  SELECT RAISE(ABORT, 'job already signed off')
  WHERE EXISTS (SELECT 1 FROM sign_offs WHERE id = NEW.id OR job_id = NEW.job_id);
  SELECT RAISE(ABORT, 'sign-off requires the current complete submission, terms and named sign-off grant')
  WHERE NOT EXISTS (
  SELECT 1 FROM completions AS c
  JOIN jobs AS j ON j.id = c.job_id AND j.state <> 'cancelled'
  JOIN places AS p ON p.id = j.place_id AND p.named_approver_id = NEW.approver_id AND p.state = 'active'
  JOIN accounts AS actor ON actor.id = NEW.approver_id AND actor.state = 'active'
  JOIN place_grants AS g ON g.id = NEW.grant_id AND g.place_id = p.id AND g.account_id = NEW.approver_id
  JOIN quote_versions AS q ON q.id = c.base_quote_version_id AND q.state = 'approved'
  JOIN terms_versions AS t ON t.id = q.terms_id AND t.hash = NEW.terms_hash
  WHERE c.id = NEW.completion_id AND j.id = NEW.job_id AND c.state = 'submitted' AND c.submitter_id <> NEW.approver_id
    AND c.submitted_at <= NEW.at AND g.capability = 'sign_off' AND g.revoked_at IS NULL
    AND g.valid_from <= NEW.at AND (g.valid_until IS NULL OR NEW.at < g.valid_until)
    AND EXISTS (SELECT 1 FROM completion_items WHERE completion_id = c.id)
    AND NOT EXISTS (
      SELECT 1 FROM quote_items AS line WHERE line.version_id = q.id AND NOT EXISTS (
        SELECT 1 FROM completion_items AS i WHERE i.completion_id = c.id AND i.quote_version_id = q.id AND i.line_no = line.line_no
      )
    )
    AND NOT EXISTS (
      SELECT 1 FROM change_proposals AS proposal JOIN change_versions AS v ON v.proposal_id = proposal.id AND v.state = 'approved'
      JOIN change_items AS line ON line.version_id = v.id
      WHERE proposal.base_quote_version_id = q.id AND proposal.job_id = j.id AND NOT EXISTS (
        SELECT 1 FROM completion_items AS i WHERE i.completion_id = c.id AND i.change_version_id = v.id AND i.line_no = line.line_no
      )
    )
  );
END;

-- A request no business has claimed yet. The claim copies it into jobs and
-- requests under the same id and reference and deletes it, so the checks repeat
-- theirs: a bad request fails at submit, never at claim.
CREATE TABLE open_requests (
  id TEXT PRIMARY KEY NOT NULL,
  reference TEXT NOT NULL UNIQUE,
  place_id TEXT NOT NULL REFERENCES places (id),
  requester_id TEXT NOT NULL REFERENCES accounts (id),
  request_operation_id TEXT NOT NULL,
  trade TEXT,
  original_text TEXT,
  original_language TEXT,
  arrival_arrangement TEXT NOT NULL,
  arrival_contact_name TEXT,
  safe_note TEXT,
  submitted_at INTEGER NOT NULL,
  CONSTRAINT open_requests_reference CHECK (reference GLOB 'BB-[A-Z0-9]*' AND substr(reference, 4) NOT GLOB '*[^A-Z0-9]*'),
  CONSTRAINT open_requests_text CHECK (original_text IS NULL OR length(trim(original_text, char(9, 10, 11, 12, 13, 32))) > 0),
  CONSTRAINT open_requests_arrival CHECK (
    arrival_arrangement IN ('nobody', 'requester', 'someone_else', 'to_be_arranged')
    AND (arrival_arrangement = 'someone_else') = (arrival_contact_name IS NOT NULL)
    AND (arrival_contact_name IS NULL OR length(trim(arrival_contact_name, char(9, 10, 11, 12, 13, 32))) > 0)
    AND (arrival_arrangement <> 'nobody' OR safe_note IS NOT NULL)
    AND (safe_note IS NULL OR length(trim(safe_note, char(9, 10, 11, 12, 13, 32))) > 0)
  ),
  CONSTRAINT open_requests_submitted_at CHECK (typeof(submitted_at) = 'integer'),
  UNIQUE (requester_id, request_operation_id),
  FOREIGN KEY (place_id, requester_id) REFERENCES place_people (place_id, account_id)
);
CREATE INDEX open_requests_order ON open_requests (submitted_at, id);
CREATE INDEX open_requests_place ON open_requests (place_id, id);

CREATE TABLE open_request_attachments (
  request_id TEXT NOT NULL REFERENCES open_requests (id),
  attachment_id TEXT NOT NULL REFERENCES attachments (id),
  PRIMARY KEY (request_id, attachment_id)
);
CREATE INDEX open_request_attachments_attachment ON open_request_attachments (attachment_id);

-- Activation now also gives the owner bill_view, and sign_off as the named
-- approver; already-active places get the same. The audit row comes first
-- because it reads which owners still miss a grant.
INSERT INTO access_audit (id, place_id, actor_id, subject_account_id, kind, at)
SELECT lower(hex(randomblob(16))), p.id, p.owner_id, p.owner_id, 'grant_issued', unixepoch() * 1000
FROM places AS p
JOIN place_people AS person ON person.place_id = p.id AND person.account_id = p.owner_id AND person.ends_at IS NULL
WHERE p.state = 'active' AND EXISTS (
  SELECT 1 FROM (SELECT 'bill_view' AS capability UNION ALL SELECT 'sign_off') AS cap
  WHERE (cap.capability = 'bill_view' OR p.named_approver_id = p.owner_id) AND NOT EXISTS (
    SELECT 1 FROM place_grants AS g
    WHERE g.place_id = p.id AND g.account_id = p.owner_id AND g.capability = cap.capability AND g.revoked_at IS NULL
  )
);

INSERT INTO place_grants (id, place_id, account_id, capability, issuer_id, address_revision, valid_from)
SELECT lower(hex(randomblob(16))), p.id, p.owner_id, cap.capability, p.owner_id, p.address_revision, unixepoch() * 1000
FROM places AS p
JOIN place_people AS person ON person.place_id = p.id AND person.account_id = p.owner_id AND person.ends_at IS NULL
JOIN (SELECT 'bill_view' AS capability UNION ALL SELECT 'sign_off') AS cap
  ON cap.capability = 'bill_view' OR p.named_approver_id = p.owner_id
WHERE p.state = 'active' AND NOT EXISTS (
  SELECT 1 FROM place_grants AS g
  WHERE g.place_id = p.id AND g.account_id = p.owner_id AND g.capability = cap.capability AND g.revoked_at IS NULL
);
