-- Unreviewed machine text shown beside the binding original. It stays out of reading_artifacts,
-- where every row records a named reviewer.
CREATE TABLE document_translations (
  subject_kind TEXT NOT NULL CONSTRAINT document_translations_kind CHECK (subject_kind IN ('request', 'quote', 'change', 'terms')),
  -- No foreign key: a claim deletes the open request and inserts the job under the same id, and the translation stays valid.
  subject_id TEXT NOT NULL,
  target_locale TEXT NOT NULL,
  source_locale TEXT NOT NULL,
  content TEXT NOT NULL,
  provider TEXT NOT NULL CONSTRAINT document_translations_provider CHECK (length(provider) > 0),
  model TEXT NOT NULL CONSTRAINT document_translations_model CHECK (length(model) > 0),
  produced_at INTEGER NOT NULL CONSTRAINT document_translations_produced_at CHECK (typeof(produced_at) = 'integer'),
  CONSTRAINT document_translations_locales CHECK (length(source_locale) > 0 AND length(target_locale) > 0 AND source_locale <> target_locale),
  CONSTRAINT document_translations_content CHECK (
    CASE WHEN json_valid(content) THEN json_type(content) = 'object' AND content <> '{}' ELSE 0 END
  ),
  PRIMARY KEY (subject_kind, subject_id, target_locale)
);
CREATE TRIGGER document_translations_immutable BEFORE UPDATE ON document_translations
BEGIN SELECT RAISE(ABORT, 'translations are immutable'); END;
CREATE TRIGGER document_translations_no_replace BEFORE INSERT ON document_translations
WHEN EXISTS (SELECT 1 FROM document_translations WHERE subject_kind = NEW.subject_kind AND subject_id = NEW.subject_id
  AND target_locale = NEW.target_locale)
BEGIN SELECT RAISE(ABORT, 'translations are immutable'); END;
