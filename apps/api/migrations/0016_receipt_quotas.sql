-- Rolling per-account caps count recent receipts of one command; without this the
-- scan reads every receipt the account ever wrote.
CREATE INDEX operation_receipts_account_command ON operation_receipts (account_id, command, committed_at);
