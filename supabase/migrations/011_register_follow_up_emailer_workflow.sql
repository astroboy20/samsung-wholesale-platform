-- =============================================================================
-- Migration 011: Register follow-up-emailer workflow
-- =============================================================================

INSERT INTO workflows (name, trigger_type, category, cron_expression, status, is_paused)
VALUES (
  'follow-up-emailer',
  'scheduled',
  'crm',
  '0 8 * * *',
  'Active',
  false
)
ON CONFLICT (name) DO UPDATE
  SET
    trigger_type    = excluded.trigger_type,
    category        = excluded.category,
    cron_expression = excluded.cron_expression,
    status          = excluded.status;
