-- =============================================================================
-- Migration 009: Register enquiry-confirmation workflow
-- =============================================================================

INSERT INTO workflows (name, trigger_type, category, cron_expression, status, is_paused)
VALUES (
  'enquiry-confirmation',
  'event',
  'communications',
  NULL,
  'Active',
  false
)
ON CONFLICT (name) DO UPDATE
  SET
    trigger_type = excluded.trigger_type,
    category     = excluded.category,
    status       = excluded.status;
