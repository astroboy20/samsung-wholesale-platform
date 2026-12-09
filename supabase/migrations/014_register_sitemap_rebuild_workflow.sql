-- =============================================================================
-- Migration 014: Register sitemap-rebuild workflow
-- =============================================================================

INSERT INTO workflows (name, trigger_type, category, cron_expression, status, is_paused)
VALUES (
  'sitemap-rebuild',
  'event',
  'content',
  NULL,
  'Active',
  false
)
ON CONFLICT (name) DO UPDATE
  SET
    trigger_type = excluded.trigger_type,
    category     = excluded.category,
    status       = excluded.status;
