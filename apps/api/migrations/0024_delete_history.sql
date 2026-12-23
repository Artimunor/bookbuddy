-- A person can delete what is theirs alone. What others rely on is kept, and until now nothing but the absence of a route
-- protected it.
CREATE TRIGGER attendance_events_keep_history BEFORE DELETE ON attendance_events
BEGIN SELECT RAISE(ABORT, 'attendance events are kept'); END;
CREATE TRIGGER attendance_correction_requests_keep_history BEFORE DELETE ON attendance_correction_requests
BEGIN SELECT RAISE(ABORT, 'attendance correction requests are kept'); END;
CREATE TRIGGER visit_activity_events_keep_history BEFORE DELETE ON visit_activity_events
BEGIN SELECT RAISE(ABORT, 'visit activity is kept'); END;
CREATE TRIGGER customer_updates_keep_history BEFORE DELETE ON customer_updates
BEGIN SELECT RAISE(ABORT, 'customer updates are kept'); END;
CREATE TRIGGER chat_messages_keep_history BEFORE DELETE ON chat_messages
BEGIN SELECT RAISE(ABORT, 'messages are kept'); END;
CREATE TRIGGER chat_entries_keep_history BEFORE DELETE ON chat_entries
BEGIN SELECT RAISE(ABORT, 'message entries are kept'); END;

-- The person's own switch: past jobs and shifts that ended by this time leave their lists in this context. No row, no hiding.
CREATE TABLE history_visibility (
  context_id TEXT PRIMARY KEY NOT NULL REFERENCES account_contexts (id),
  hidden_before INTEGER NOT NULL CONSTRAINT history_visibility_hidden_before CHECK (typeof(hidden_before) = 'integer')
);

-- A draft gains files after its stage was made, and a deletion must spare the ones added after the person was shown the count.
-- NULL on older uploads, which count as old as their stage.
ALTER TABLE attachments ADD COLUMN created_at INTEGER
  CONSTRAINT attachments_created_at CHECK (created_at IS NULL OR typeof(created_at) = 'integer');
