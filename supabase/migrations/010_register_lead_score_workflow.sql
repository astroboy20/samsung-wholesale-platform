-- =============================================================================
-- Migration 010: Register lead-score workflow
-- =============================================================================

INSERT INTO workflows (name, trigger_type, category, cron_expression, status, is_paused)
VALUES (
  'lead-score',
  'event',
  'crm',
  NULL,
  'Active',
  false
)
ON CONFLICT (name) DO UPDATE
  SET
    trigger_type = excluded.trigger_type,
    category     = excluded.category,
    status       = excluded.status;
