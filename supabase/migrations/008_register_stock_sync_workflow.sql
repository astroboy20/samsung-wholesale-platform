-- =============================================================================
-- Migration 008: Register stock-sync workflow
-- =============================================================================

insert into workflows (name, trigger_type, category, cron_expression, status, is_paused)
values (
  'stock-sync',
  'scheduled',
  'inventory',
  '* * * * *',
  'Active',
  false
)
on conflict (name) do update
  set
    cron_expression = excluded.cron_expression,
    status          = excluded.status,
    category        = excluded.category;
