-- Photos and voice notes that belong to a record are kept. Only an upload that was never attached to
-- anything expires (media_stages.expires_at), and an upload released by a withdrawn request.
-- Closing a job used to schedule deletion of its request, chat, update and progress media after 90 or
-- 180 days; this removes that rule and cancels every deletion it had already scheduled.

DROP TRIGGER job_media_close;
DROP TRIGGER shared_request_keeps_object;
DROP TRIGGER shared_progress_keeps_object;
DROP VIEW job_media_links;

-- "Linked" is attachmentHasLink in modules/media/policy.ts. Expired rows stay as they are, and an upload
-- linked to nothing keeps its date.
UPDATE attachments SET delete_after = NULL
WHERE delete_after IS NOT NULL AND state <> 'expired' AND (
  EXISTS (SELECT 1 FROM request_attachments link WHERE link.attachment_id = attachments.id)
  OR EXISTS (SELECT 1 FROM entry_attachments link WHERE link.attachment_id = attachments.id)
  OR EXISTS (SELECT 1 FROM shift_evidence link WHERE link.attachment_id = attachments.id)
  OR EXISTS (SELECT 1 FROM update_attachments link WHERE link.attachment_id = attachments.id)
  OR EXISTS (SELECT 1 FROM quote_attachments link WHERE link.attachment_id = attachments.id)
  OR EXISTS (SELECT 1 FROM change_attachments link WHERE link.attachment_id = attachments.id)
  OR EXISTS (SELECT 1 FROM completion_attachments link WHERE link.attachment_id = attachments.id)
  OR EXISTS (SELECT 1 FROM case_attachments link WHERE link.attachment_id = attachments.id)
  OR EXISTS (SELECT 1 FROM open_request_attachments link WHERE link.attachment_id = attachments.id)
);
