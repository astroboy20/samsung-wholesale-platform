-- =============================================================================
-- Migration 015: Register analytics-aggregate workflow
-- =============================================================================

INSERT INTO workflows (name, trigger_type, category, cron_expression, status, is_paused)
VALUES (
  'analytics-aggregate',
  'scheduled',
  'analytics',
  '0 1 * * *',
  'Active',
  false
)
ON CONFLICT (name) DO UPDATE
  SET
    trigger_type    = excluded.trigger_type,
    category        = excluded.category,
    cron_expression = excluded.cron_expression,
    status          = excluded.status;
