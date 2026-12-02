-- =============================================================================
-- Migration 004: Triggers
-- Samsung Wholesale Platform — Boadel Mobile Wholesale
--
-- Two trigger families:
--   1. update_updated_at  — keeps updated_at current on every row mutation.
--   2. trim_workflow_runs — retains only the most recent 500 runs per workflow.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. update_updated_at trigger function
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- Attach to every table that has an updated_at column.

create trigger trg_devices_updated_at
  before update on public.devices
  for each row execute function public.set_updated_at();

create trigger trg_leads_updated_at
  before update on public.leads
  for each row execute function public.set_updated_at();

create trigger trg_quotations_updated_at
  before update on public.quotations
  for each row execute function public.set_updated_at();

create trigger trg_orders_updated_at
  before update on public.orders
  for each row execute function public.set_updated_at();

create trigger trg_articles_updated_at
  before update on public.articles
  for each row execute function public.set_updated_at();

create trigger trg_admin_users_updated_at
  before update on public.admin_users
  for each row execute function public.set_updated_at();

create trigger trg_settings_updated_at
  before update on public.settings
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 2. trim_workflow_runs trigger
--
-- After each INSERT into workflow_runs, delete any rows for the same
-- workflow_id beyond the 500 most recent (ordered by started_at DESC).
-- This prevents unbounded growth of execution history.
-- ---------------------------------------------------------------------------
create or replace function public.trim_workflow_runs()
returns trigger
language plpgsql
as $$
begin
  delete from public.workflow_runs
  where id in (
    select id
    from   public.workflow_runs
    where  workflow_id = new.workflow_id
    order  by started_at desc
    offset 500
  );
  return null;  -- AFTER trigger; return value is ignored for row triggers
end;
$$;

create trigger trg_trim_workflow_runs
  after insert on public.workflow_runs
  for each row execute function public.trim_workflow_runs();
