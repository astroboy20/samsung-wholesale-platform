-- =============================================================================
-- Migration 019: Register sheet-stock-sync workflow
-- =============================================================================

-- 1. Register the workflow. The reconciliation itself runs inside the Next.js
--    endpoint POST /api/inventory/sheet-sync (secret-protected), invoked by
--    the external scheduler on the cron expression below.
insert into workflows (name, trigger_type, category, cron_expression, status, is_paused)
values (
  'sheet-stock-sync',
  'scheduled',
  'inventory',
  '*/15 * * * *',
  'Active',
  false
)
on conflict (name) do update
  set
    cron_expression = excluded.cron_expression,
    status          = excluded.status,
    category        = excluded.category;

-- 2. Shared secret for the endpoint, stored in settings so it can be rotated
--    from the admin Settings panel. The scheduler must send it in the
--    `x-sheet-sync-secret` header.
insert into settings (key, value_text, description)
values (
  'sheet_sync_secret',
  '',
  'Shared secret required in the x-sheet-sync-secret header of POST /api/inventory/sheet-sync (stored encrypted)'
)
on conflict (key) do update
  set description = excluded.description;
