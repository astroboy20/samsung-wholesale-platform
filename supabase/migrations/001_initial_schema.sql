-- =============================================================================
-- Migration 001: Initial Schema
-- Samsung Wholesale Platform — Boadel Mobile Wholesale
-- Tables are created in dependency order to satisfy foreign-key constraints.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. admin_users  (referenced by batches, leads, quotations, orders, etc.)
-- ---------------------------------------------------------------------------
create table admin_users (
  id           uuid primary key default gen_random_uuid(),
  auth_id      uuid unique not null references auth.users(id) on delete cascade,
  full_name    text not null,
  email        text unique not null,
  role         text not null default 'Viewer'
                 check (role in ('Viewer', 'Editor', 'Approver', 'Super Admin')),
  is_active    bool not null default true,
  mfa_enrolled bool not null default false,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- 2. batches  (referenced by devices)
-- ---------------------------------------------------------------------------
create table batches (
  id                uuid primary key default gen_random_uuid(),
  reference         text unique not null,
  intake_date       date not null,
  supplier          text not null,
  quantity_received int not null check (quantity_received > 0),
  notes             text,
  created_by        uuid references admin_users(id) on delete set null,
  created_at        timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- 3. devices
-- ---------------------------------------------------------------------------
create table devices (
  id                  uuid primary key default gen_random_uuid(),
  model               text not null,
  storage_capacity    text not null,
  series              text not null,
  grade               text not null check (grade in ('A', 'B', 'C', 'Refurbished')),
  batch_id            uuid references batches(id) on delete set null,
  quantity_available  int not null default 0 check (quantity_available >= 0),
  quantity_reserved   int not null default 0 check (quantity_reserved >= 0),
  price_ngn           int not null check (price_ngn > 0),
  image_urls          text[] not null default '{}',
  video_url           text,
  status              text not null default 'Active'
                        check (status in ('Active', 'Low Stock', 'Out of Stock', 'Archived')),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

create index devices_series_status_idx on devices (series, status);

-- ---------------------------------------------------------------------------
-- 4. stock_movements
-- ---------------------------------------------------------------------------
create table stock_movements (
  id              uuid primary key default gen_random_uuid(),
  device_id       uuid not null references devices(id) on delete cascade,
  movement_type   text not null check (movement_type in
                    ('intake', 'reserve', 'release', 'dispatch', 'adjustment')),
  quantity_delta  int not null,
  reason          text,
  reference_id    uuid,
  reference_type  text,
  created_at      timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- 5. leads
-- ---------------------------------------------------------------------------
create table leads (
  id               uuid primary key default gen_random_uuid(),
  full_name        text not null,
  business_name    text not null,
  email            text unique not null,
  phone            text,
  country          text,
  status           text not null default 'New'
                     check (status in ('New', 'In Review', 'Qualified',
                                       'Nurturing', 'Converted', 'Lost')),
  score            int check (score between 1 and 100),
  score_breakdown  jsonb,
  enquiry_count    int not null default 0,
  assigned_admin   uuid references admin_users(id) on delete set null,
  last_activity_at timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create unique index leads_email_lower_idx on leads (lower(email));

-- ---------------------------------------------------------------------------
-- 6. lead_status_history
-- ---------------------------------------------------------------------------
create table lead_status_history (
  id              uuid primary key default gen_random_uuid(),
  lead_id         uuid not null references leads(id) on delete cascade,
  previous_status text,
  new_status      text not null,
  changed_by      uuid references admin_users(id) on delete set null,
  changed_at      timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- 7. follow_up_sequences
-- ---------------------------------------------------------------------------
create table follow_up_sequences (
  id            uuid primary key default gen_random_uuid(),
  lead_id       uuid not null references leads(id) on delete cascade,
  sequence_name text not null,
  step_number   int not null default 1,
  status        text not null default 'Pending'
                  check (status in ('Pending', 'Sent', 'Completed', 'Stopped')),
  next_send_at  timestamptz,
  completed_at  timestamptz
);

-- ---------------------------------------------------------------------------
-- 8. enquiries
-- ---------------------------------------------------------------------------
create table enquiries (
  id                    uuid primary key default gen_random_uuid(),
  reference             text unique not null,
  full_name             text not null,
  business_name         text not null,
  email                 text not null,
  phone                 text,
  country               text not null,
  delivery_destination  text,
  device_lines          jsonb not null default '[]',
  notes                 text,
  source_url            text,
  status                text not null default 'New'
                          check (status in ('New', 'Linked', 'Archived')),
  lead_id               uuid references leads(id) on delete set null,
  submitted_at          timestamptz not null default now()
);

-- device_lines stores: [{ model, storage, quantity, grade_preference }]

-- ---------------------------------------------------------------------------
-- 9. pricing_rules
-- ---------------------------------------------------------------------------
create table pricing_rules (
  id                   uuid primary key default gen_random_uuid(),
  name                 text not null,
  version              int not null default 1,
  tier_config          jsonb not null default '[]',
  base_adjustment_pct  int not null default 0,
  is_active            bool not null default true,
  created_by           uuid references admin_users(id) on delete set null,
  created_at           timestamptz not null default now()
);

-- tier_config example: [{"min_quantity":50,"discount_pct":5},{"min_quantity":100,"discount_pct":8}]

-- ---------------------------------------------------------------------------
-- 10. quotations
-- ---------------------------------------------------------------------------
create table quotations (
  id                   uuid primary key default gen_random_uuid(),
  reference            text unique not null,
  version              int not null default 1,
  lead_id              uuid not null references leads(id) on delete restrict,
  created_by           uuid references admin_users(id) on delete set null,
  approved_by          uuid references admin_users(id) on delete set null,
  status               text not null default 'Draft'
                         check (status in ('Draft', 'Pending Approval', 'Approved',
                                           'Sent', 'Accepted', 'Expired', 'Cancelled')),
  total_ngn            int not null default 0,
  accept_token         text unique default encode(gen_random_bytes(32), 'hex'),
  validity_expires_at  timestamptz,
  pdf_url              text,
  sent_at              timestamptz,
  accepted_at          timestamptz,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- 11. quotation_versions
-- ---------------------------------------------------------------------------
create table quotation_versions (
  id               uuid primary key default gen_random_uuid(),
  quotation_id     uuid not null references quotations(id) on delete cascade,
  version          int not null,
  pricing_snapshot jsonb not null,
  total_ngn        int not null,
  saved_by         uuid references admin_users(id) on delete set null,
  saved_at         timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- 12. quotation_lines
-- ---------------------------------------------------------------------------
create table quotation_lines (
  id                   uuid primary key default gen_random_uuid(),
  quotation_id         uuid not null references quotations(id) on delete cascade,
  device_id            uuid not null references devices(id) on delete restrict,
  quantity             int not null check (quantity > 0),
  unit_price_ngn       int not null,
  applied_discount_pct int not null default 0,
  line_total_ngn       int not null,
  pricing_rule_id      uuid references pricing_rules(id) on delete set null
);

-- ---------------------------------------------------------------------------
-- 13. orders
-- ---------------------------------------------------------------------------
create table orders (
  id                  uuid primary key default gen_random_uuid(),
  reference           text unique not null,
  quotation_id        uuid references quotations(id) on delete set null,
  lead_id             uuid not null references leads(id) on delete restrict,
  status              text not null default 'Pending Payment'
                        check (status in ('Pending Payment', 'Paid', 'Dispatched',
                                          'Complete', 'Cancelled')),
  order_total_ngn     int not null,
  cancellation_reason text,
  cancelled_by        uuid references admin_users(id) on delete set null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- 14. order_lines
-- ---------------------------------------------------------------------------
create table order_lines (
  id              uuid primary key default gen_random_uuid(),
  order_id        uuid not null references orders(id) on delete cascade,
  device_id       uuid not null references devices(id) on delete restrict,
  quantity        int not null check (quantity > 0),
  unit_price_ngn  int not null,
  line_total_ngn  int not null
);

-- ---------------------------------------------------------------------------
-- 15. payments
-- ---------------------------------------------------------------------------
create table payments (
  id                  uuid primary key default gen_random_uuid(),
  order_id            uuid not null references orders(id) on delete restrict,
  amount_ngn          int not null check (amount_ngn > 0),
  method              text not null check (method in ('manual', 'webhook')),
  provider_reference  text,
  recorded_by_type    text check (recorded_by_type in ('admin', 'webhook')),
  recorded_by_admin   uuid references admin_users(id) on delete set null,
  paid_at             timestamptz not null,
  created_at          timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- 16. dispatch_records
-- ---------------------------------------------------------------------------
create table dispatch_records (
  id                   uuid primary key default gen_random_uuid(),
  order_id             uuid not null references orders(id) on delete restrict,
  quantity_dispatched  int not null check (quantity_dispatched > 0),
  tracking_reference   text,
  carrier              text,
  dispatched_by        uuid references admin_users(id) on delete set null,
  dispatched_at        timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- 17. topics
-- ---------------------------------------------------------------------------
create table topics (
  id              uuid primary key default gen_random_uuid(),
  keyword         text not null,
  score           int check (score between 0 and 25),
  score_breakdown jsonb,
  is_duplicate    bool not null default false,
  status          text not null default 'Candidate'
                    check (status in ('Candidate', 'Promoted', 'Rejected')),
  discovered_at   timestamptz not null default now(),
  promoted_at     timestamptz
);

-- ---------------------------------------------------------------------------
-- 18. articles
-- ---------------------------------------------------------------------------
create table articles (
  id                       uuid primary key default gen_random_uuid(),
  slug                     text unique not null,
  title                    text not null,
  category                 text not null,
  excerpt                  text not null,
  body_md                  text not null default '',
  meta_description         text,
  estimated_read_time_min  int,
  featured_image_url       text,
  author                   text not null default 'Boadel Editorial',
  status                   text not null default 'Draft'
                             check (status in ('Draft', 'Generating', 'Quality Review',
                                               'Needs Review', 'Scheduled', 'Published',
                                               'Needs Refresh', 'Archived')),
  topic_id                 uuid references topics(id) on delete set null,
  quality_score            int,
  quality_checks           jsonb,
  scheduled_at             timestamptz,
  published_at             timestamptz,
  refresh_flagged_at       timestamptz,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now()
);

create index articles_status_published_at_idx on articles (status, published_at desc);
create index articles_slug_idx on articles (slug);

-- ---------------------------------------------------------------------------
-- 19. content_review_results
-- ---------------------------------------------------------------------------
create table content_review_results (
  id              uuid primary key default gen_random_uuid(),
  article_id      uuid not null references articles(id) on delete cascade,
  check_results   jsonb not null,
  pass_count      int not null,
  fail_count      int not null,
  attempt_number  int not null default 1,
  reviewed_at     timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- 20. workflows
-- ---------------------------------------------------------------------------
create table workflows (
  id                   uuid primary key default gen_random_uuid(),
  name                 text unique not null,
  trigger_type         text not null check (trigger_type in ('scheduled', 'event')),
  category             text not null,
  cron_expression      text,
  status               text not null default 'Active'
                         check (status in ('Active', 'Paused', 'Disabled')),
  is_paused            bool not null default false,
  last_run_at          timestamptz,
  last_run_duration_ms int
);

-- ---------------------------------------------------------------------------
-- 21. workflow_runs
-- ---------------------------------------------------------------------------
create table workflow_runs (
  id              uuid primary key default gen_random_uuid(),
  workflow_id     uuid not null references workflows(id) on delete cascade,
  status          text not null check (status in ('Running', 'Completed', 'Failed', 'Queued')),
  trigger_source  text not null check (trigger_source in ('scheduled', 'manual', 'event')),
  error_message   text,
  error_stack     text,
  duration_ms     int,
  started_at      timestamptz not null default now(),
  completed_at    timestamptz
);

-- Retention to the most recent 500 runs per workflow is enforced by the
-- trim_workflow_runs trigger defined in 004_triggers.sql.

-- ---------------------------------------------------------------------------
-- 22. audit_logs
-- ---------------------------------------------------------------------------
create table audit_logs (
  id             uuid primary key default gen_random_uuid(),
  admin_id       uuid references admin_users(id) on delete set null,
  action_type    text not null check (action_type in ('create', 'update', 'delete', 'auth')),
  resource_type  text not null,
  resource_id    uuid,
  before_value   jsonb,
  after_value    jsonb,
  ip_address     inet,
  created_at     timestamptz not null default now()
);

create index audit_logs_admin_id_idx on audit_logs (admin_id);
create index audit_logs_created_at_idx on audit_logs (created_at desc);

-- ---------------------------------------------------------------------------
-- 23. settings
-- ---------------------------------------------------------------------------
create table settings (
  id           uuid primary key default gen_random_uuid(),
  key          text unique not null,
  value_text   text,
  value_int    int,
  value_bool   bool,
  description  text,
  updated_at   timestamptz not null default now(),
  updated_by   uuid references admin_users(id) on delete set null
);

-- Default settings rows
insert into settings (key, value_int, description) values
  ('low_stock_threshold',          10,      'Quantity at or below which a SKU is flagged as Low Stock'),
  ('quotation_approval_limit_ngn', 5000000, 'Quotation totals above this value (NGN) require Approver sign-off'),
  ('quotation_validity_days',      14,      'Number of days a sent quotation remains valid before expiry'),
  ('content_publish_cadence_days', 2,       'Minimum days between consecutive article publications');

insert into settings (key, value_text, description) values
  ('email_sender_name',    'Boadel Mobile Wholesale', 'Display name used in outbound emails'),
  ('email_sender_address', 'hello@boadel.com',        'From address used in outbound emails'),
  ('gtm_container_id',     '',                        'Google Tag Manager container ID (e.g. GTM-XXXXXXX)'),
  ('gsc_site_url',         '',                        'Google Search Console site URL for API queries'),
  ('payment_webhook_secret', '',                      'HMAC secret for verifying inbound payment webhook calls (stored encrypted)');

-- ---------------------------------------------------------------------------
-- 24. contact_submissions
-- ---------------------------------------------------------------------------
create table contact_submissions (
  id            uuid primary key default gen_random_uuid(),
  full_name     text not null,
  email         text not null,
  phone         text,
  enquiry_type  text,
  message       text not null,
  submitted_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- 25. mcp_tool_logs
-- ---------------------------------------------------------------------------
create table mcp_tool_logs (
  id           uuid primary key default gen_random_uuid(),
  tool_name    text not null,
  identity     text not null default 'anonymous',
  input_hash   text not null,
  outcome      text not null check (outcome in ('success', 'error', 'rate_limited', 'validation_error')),
  http_status  int not null,
  invoked_at   timestamptz not null default now()
);

-- Logs older than 90 days should be deleted by a monthly cleanup job.
-- Optionally, partition by month for large-scale deployments.
create index mcp_tool_logs_invoked_at_idx on mcp_tool_logs (invoked_at desc);
