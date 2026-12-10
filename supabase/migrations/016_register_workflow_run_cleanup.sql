-- =============================================================================
-- Migration 016: Register workflow-run-cleanup workflow
-- =============================================================================

INSERT INTO workflows (name, trigger_type, category, cron_expression, status, is_paused)
VALUES (
  'workflow-run-cleanup',
  'scheduled',
  'automation',
  '0 3 * * 0',
  'Active',
  false
)
ON CONFLICT (name) DO UPDATE
  SET
    trigger_type    = excluded.trigger_type,
    category        = excluded.category,
    cron_expression = excluded.cron_expression,
    status          = excluded.status;
