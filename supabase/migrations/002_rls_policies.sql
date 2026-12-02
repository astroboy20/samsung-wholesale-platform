-- =============================================================================
-- Migration 002: Row Level Security Policies
-- Samsung Wholesale Platform — Boadel Mobile Wholesale
--
-- RLS Strategy:
--   • Public (anon key)      — read-only access to active devices and
--                              published articles.
--   • Authenticated Buyer    — submit enquiries, insert contact submissions,
--                              read own enquiries.
--   • Admin — Viewer         — SELECT on all tables; no mutations.
--   • Admin — Editor         — read + write on operational tables; settings
--                              and admin_users are read-only.
--   • Admin — Approver       — all Editor permissions plus quotation approval.
--   • Admin — Super Admin    — full access including settings and user mgmt.
--
-- All writes that require business logic run via Route Handlers using the
-- service-role key (bypasses RLS). The policies below enforce access when
-- the anon or user JWT is used directly.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Helper: public.admin_role()
-- Returns the role of the currently authenticated admin user.
-- Returns NULL if the authenticated user has no admin_users record.
-- Defined in public schema — migrations do not have permission to create
-- functions in the auth schema.
-- ---------------------------------------------------------------------------
create or replace function public.admin_role()
returns text
language sql
stable
security definer
as $func$
  select role
  from   public.admin_users
  where  auth_id  = auth.uid()
    and  is_active = true;
$func$;

-- =============================================================================
-- Enable RLS on every table
-- =============================================================================
alter table public.admin_users          enable row level security;
alter table public.batches              enable row level security;
alter table public.devices              enable row level security;
alter table public.stock_movements      enable row level security;
alter table public.leads                enable row level security;
alter table public.lead_status_history  enable row level security;
alter table public.follow_up_sequences  enable row level security;
alter table public.enquiries            enable row level security;
alter table public.pricing_rules        enable row level security;
alter table public.quotations           enable row level security;
alter table public.quotation_versions   enable row level security;
alter table public.quotation_lines      enable row level security;
alter table public.orders               enable row level security;
alter table public.order_lines          enable row level security;
alter table public.payments             enable row level security;
alter table public.dispatch_records     enable row level security;
alter table public.topics               enable row level security;
alter table public.articles             enable row level security;
alter table public.content_review_results enable row level security;
alter table public.workflows            enable row level security;
alter table public.workflow_runs        enable row level security;
alter table public.audit_logs           enable row level security;
alter table public.settings             enable row level security;
alter table public.contact_submissions  enable row level security;
alter table public.mcp_tool_logs        enable row level security;

-- =============================================================================
-- PUBLIC READ POLICIES (anon key — no authentication required)
-- =============================================================================

-- Active device SKUs are visible to anonymous buyers browsing the catalogue.
create policy "public_read_active_devices"
  on public.devices
  for select
  using (status != 'Archived');

-- Published articles are visible to anonymous readers on the blog.
create policy "public_read_published_articles"
  on public.articles
  for select
  using (status = 'Published');

-- topics: no public access — discovery data is internal only.

-- =============================================================================
-- AUTHENTICATED BUYER POLICIES
-- A "buyer" is any authenticated Supabase user who does NOT have an
-- admin_users record (i.e., public.admin_role() is null).
-- =============================================================================

-- Buyers can submit enquiries.
create policy "buyer_insert_enquiries"
  on public.enquiries
  for insert
  with check (auth.role() = 'authenticated' and public.admin_role() is null);

-- Buyers can read their own enquiries (matched by email against the JWT claim).
create policy "buyer_read_own_enquiries"
  on public.enquiries
  for select
  using (
    auth.role() = 'authenticated'
    and public.admin_role() is null
    and lower(email) = lower(auth.jwt() ->> 'email')
  );

-- Buyers can submit contact forms.
create policy "buyer_insert_contact_submissions"
  on public.contact_submissions
  for insert
  with check (auth.role() = 'authenticated' and public.admin_role() is null);

-- Quotation acceptance is handled by a service-role endpoint using the
-- accept_token; buyers do not query quotations directly via RLS.

-- =============================================================================
-- ADMIN — VIEWER
-- Read-only access across all tables. No mutations permitted.
-- =============================================================================

create policy "viewer_read_admin_users"
  on public.admin_users for select
  using (public.admin_role() in ('Viewer', 'Editor', 'Approver', 'Super Admin'));

create policy "viewer_read_batches"
  on public.batches for select
  using (public.admin_role() in ('Viewer', 'Editor', 'Approver', 'Super Admin'));

create policy "viewer_read_devices"
  on public.devices for select
  using (public.admin_role() in ('Viewer', 'Editor', 'Approver', 'Super Admin'));

create policy "viewer_read_stock_movements"
  on public.stock_movements for select
  using (public.admin_role() in ('Viewer', 'Editor', 'Approver', 'Super Admin'));

create policy "viewer_read_leads"
  on public.leads for select
  using (public.admin_role() in ('Viewer', 'Editor', 'Approver', 'Super Admin'));

create policy "viewer_read_lead_status_history"
  on public.lead_status_history for select
  using (public.admin_role() in ('Viewer', 'Editor', 'Approver', 'Super Admin'));

create policy "viewer_read_follow_up_sequences"
  on public.follow_up_sequences for select
  using (public.admin_role() in ('Viewer', 'Editor', 'Approver', 'Super Admin'));

create policy "viewer_read_enquiries"
  on public.enquiries for select
  using (public.admin_role() in ('Viewer', 'Editor', 'Approver', 'Super Admin'));

create policy "viewer_read_pricing_rules"
  on public.pricing_rules for select
  using (public.admin_role() in ('Viewer', 'Editor', 'Approver', 'Super Admin'));

create policy "viewer_read_quotations"
  on public.quotations for select
  using (public.admin_role() in ('Viewer', 'Editor', 'Approver', 'Super Admin'));

create policy "viewer_read_quotation_versions"
  on public.quotation_versions for select
  using (public.admin_role() in ('Viewer', 'Editor', 'Approver', 'Super Admin'));

create policy "viewer_read_quotation_lines"
  on public.quotation_lines for select
  using (public.admin_role() in ('Viewer', 'Editor', 'Approver', 'Super Admin'));

create policy "viewer_read_orders"
  on public.orders for select
  using (public.admin_role() in ('Viewer', 'Editor', 'Approver', 'Super Admin'));

create policy "viewer_read_order_lines"
  on public.order_lines for select
  using (public.admin_role() in ('Viewer', 'Editor', 'Approver', 'Super Admin'));

create policy "viewer_read_payments"
  on public.payments for select
  using (public.admin_role() in ('Viewer', 'Editor', 'Approver', 'Super Admin'));

create policy "viewer_read_dispatch_records"
  on public.dispatch_records for select
  using (public.admin_role() in ('Viewer', 'Editor', 'Approver', 'Super Admin'));

create policy "viewer_read_topics"
  on public.topics for select
  using (public.admin_role() in ('Viewer', 'Editor', 'Approver', 'Super Admin'));

-- articles: Viewer already inherits the public read policy above; also grant
-- access to non-Published statuses.
create policy "viewer_read_all_articles"
  on public.articles for select
  using (public.admin_role() in ('Viewer', 'Editor', 'Approver', 'Super Admin'));

create policy "viewer_read_content_review_results"
  on public.content_review_results for select
  using (public.admin_role() in ('Viewer', 'Editor', 'Approver', 'Super Admin'));

create policy "viewer_read_workflows"
  on public.workflows for select
  using (public.admin_role() in ('Viewer', 'Editor', 'Approver', 'Super Admin'));

create policy "viewer_read_workflow_runs"
  on public.workflow_runs for select
  using (public.admin_role() in ('Viewer', 'Editor', 'Approver', 'Super Admin'));

create policy "viewer_read_audit_logs"
  on public.audit_logs for select
  using (public.admin_role() in ('Viewer', 'Editor', 'Approver', 'Super Admin'));

create policy "viewer_read_settings"
  on public.settings for select
  using (public.admin_role() in ('Viewer', 'Editor', 'Approver', 'Super Admin'));

create policy "viewer_read_contact_submissions"
  on public.contact_submissions for select
  using (public.admin_role() in ('Viewer', 'Editor', 'Approver', 'Super Admin'));

create policy "viewer_read_mcp_tool_logs"
  on public.mcp_tool_logs for select
  using (public.admin_role() in ('Viewer', 'Editor', 'Approver', 'Super Admin'));

-- =============================================================================
-- ADMIN — EDITOR
-- Read + write on operational tables (inventory, leads, quotations, orders,
-- content).  Settings and admin_users remain read-only for Editors.
-- =============================================================================

-- Inventory
create policy "editor_write_devices"
  on public.devices for all
  using  (public.admin_role() in ('Editor', 'Approver', 'Super Admin'))
  with check (public.admin_role() in ('Editor', 'Approver', 'Super Admin'));

create policy "editor_write_batches"
  on public.batches for all
  using  (public.admin_role() in ('Editor', 'Approver', 'Super Admin'))
  with check (public.admin_role() in ('Editor', 'Approver', 'Super Admin'));

create policy "editor_write_stock_movements"
  on public.stock_movements for all
  using  (public.admin_role() in ('Editor', 'Approver', 'Super Admin'))
  with check (public.admin_role() in ('Editor', 'Approver', 'Super Admin'));

-- CRM
create policy "editor_write_leads"
  on public.leads for all
  using  (public.admin_role() in ('Editor', 'Approver', 'Super Admin'))
  with check (public.admin_role() in ('Editor', 'Approver', 'Super Admin'));

create policy "editor_write_lead_status_history"
  on public.lead_status_history for all
  using  (public.admin_role() in ('Editor', 'Approver', 'Super Admin'))
  with check (public.admin_role() in ('Editor', 'Approver', 'Super Admin'));

create policy "editor_write_follow_up_sequences"
  on public.follow_up_sequences for all
  using  (public.admin_role() in ('Editor', 'Approver', 'Super Admin'))
  with check (public.admin_role() in ('Editor', 'Approver', 'Super Admin'));

create policy "editor_write_enquiries"
  on public.enquiries for all
  using  (public.admin_role() in ('Editor', 'Approver', 'Super Admin'))
  with check (public.admin_role() in ('Editor', 'Approver', 'Super Admin'));

-- Quotations
create policy "editor_write_quotations"
  on public.quotations for all
  using  (public.admin_role() in ('Editor', 'Approver', 'Super Admin'))
  with check (public.admin_role() in ('Editor', 'Approver', 'Super Admin'));

create policy "editor_write_quotation_versions"
  on public.quotation_versions for all
  using  (public.admin_role() in ('Editor', 'Approver', 'Super Admin'))
  with check (public.admin_role() in ('Editor', 'Approver', 'Super Admin'));

create policy "editor_write_quotation_lines"
  on public.quotation_lines for all
  using  (public.admin_role() in ('Editor', 'Approver', 'Super Admin'))
  with check (public.admin_role() in ('Editor', 'Approver', 'Super Admin'));

create policy "editor_write_pricing_rules"
  on public.pricing_rules for all
  using  (public.admin_role() in ('Editor', 'Approver', 'Super Admin'))
  with check (public.admin_role() in ('Editor', 'Approver', 'Super Admin'));

-- Orders & Fulfilment
create policy "editor_write_orders"
  on public.orders for all
  using  (public.admin_role() in ('Editor', 'Approver', 'Super Admin'))
  with check (public.admin_role() in ('Editor', 'Approver', 'Super Admin'));

create policy "editor_write_order_lines"
  on public.order_lines for all
  using  (public.admin_role() in ('Editor', 'Approver', 'Super Admin'))
  with check (public.admin_role() in ('Editor', 'Approver', 'Super Admin'));

create policy "editor_write_payments"
  on public.payments for all
  using  (public.admin_role() in ('Editor', 'Approver', 'Super Admin'))
  with check (public.admin_role() in ('Editor', 'Approver', 'Super Admin'));

create policy "editor_write_dispatch_records"
  on public.dispatch_records for all
  using  (public.admin_role() in ('Editor', 'Approver', 'Super Admin'))
  with check (public.admin_role() in ('Editor', 'Approver', 'Super Admin'));

-- Content
create policy "editor_write_articles"
  on public.articles for all
  using  (public.admin_role() in ('Editor', 'Approver', 'Super Admin'))
  with check (public.admin_role() in ('Editor', 'Approver', 'Super Admin'));

create policy "editor_write_topics"
  on public.topics for all
  using  (public.admin_role() in ('Editor', 'Approver', 'Super Admin'))
  with check (public.admin_role() in ('Editor', 'Approver', 'Super Admin'));

create policy "editor_write_content_review_results"
  on public.content_review_results for all
  using  (public.admin_role() in ('Editor', 'Approver', 'Super Admin'))
  with check (public.admin_role() in ('Editor', 'Approver', 'Super Admin'));

-- =============================================================================
-- ADMIN — APPROVER
-- Inherits all Editor permissions (via the Editor policies above which include
-- 'Approver' in the check). No additional table policies needed; the
-- approval action itself is enforced at the Route Handler level.
-- =============================================================================

-- (No extra policies required — the Editor policies above already include
--  'Approver' in the role list.)

-- =============================================================================
-- ADMIN — SUPER ADMIN
-- Full access to all tables including settings and admin_users management.
-- =============================================================================

-- settings: Super Admin can mutate; Viewers/Editors/Approvers can only read
-- (read policy already defined under viewer_read_settings above).
create policy "super_admin_write_settings"
  on public.settings for all
  using  (public.admin_role() = 'Super Admin')
  with check (public.admin_role() = 'Super Admin');

-- admin_users: Super Admin can create/update (deactivate); no hard deletes.
create policy "super_admin_write_admin_users"
  on public.admin_users for insert
  with check (public.admin_role() = 'Super Admin');

create policy "super_admin_update_admin_users"
  on public.admin_users for update
  using  (public.admin_role() = 'Super Admin')
  with check (public.admin_role() = 'Super Admin');

-- workflows: Super Admin can pause / enable workflows.
create policy "super_admin_write_workflows"
  on public.workflows for update
  using  (public.admin_role() = 'Super Admin')
  with check (public.admin_role() = 'Super Admin');

-- audit_logs: immutable — no role may delete or update audit log rows.
-- (Insert is performed via the service-role key in Route Handlers.)
