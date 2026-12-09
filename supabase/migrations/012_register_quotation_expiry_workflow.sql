-- =============================================================================
-- Migration 012: Register quotation-expiry workflow
-- =============================================================================

INSERT INTO workflows (name, trigger_type, category, cron_expression, status, is_paused)
VALUES (
  'quotation-expiry',
  'scheduled',
  'quotations',
  '30 7 * * *',
  'Active',
  false
)
ON CONFLICT (name) DO UPDATE
  SET
    trigger_type    = excluded.trigger_type,
    category        = excluded.category,
    cron_expression = excluded.cron_expression,
    status          = excluded.status;
