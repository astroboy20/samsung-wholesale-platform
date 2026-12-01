# Design Document — Samsung Wholesale Platform

## Overview

The Boadel Mobile Wholesale platform replaces a manual WhatsApp-and-spreadsheet operation with a fully automated B2B wholesale operating system. The system comprises three tightly integrated layers:

1. **Public B2B website** — an SEO-optimised catalogue and lead-capture surface serving wholesale buyers.
2. **Admin dashboard** — an internal workspace covering inventory, CRM, quotations, orders, payments, content, SEO, and automation management.
3. **Automation engine** — Supabase Edge Functions and pg_cron scheduled jobs that run inventory sync, lead nurturing, quotation lifecycles, content production, and reporting continuously without manual intervention.

The existing Next.js App Router shell, product catalogue, quote form, and admin workspace UI prototype are already in place. This design extends and connects that existing code to real data sources and backend services.

**Currency**: All monetary amounts are stored and displayed in Nigerian Naira (NGN).

---

## Architecture

```mermaid
graph TB
    subgraph Public["Public Site (Next.js App Router)"]
        PAGES[Route Pages<br/>Server Components]
        CLIENT[Client Components<br/>Catalogue, Forms]
        GTM[GTM / GA4 Layer]
    end

    subgraph Admin["Admin Dashboard (/admin)"]
        DASH[Admin UI<br/>Client Components]
        RT[Realtime Listener<br/>Supabase Realtime]
    end

    subgraph API["API Layer (Next.js Route Handlers)"]
        INVENTORY_API[/api/inventory]
        ENQUIRY_API[/api/enquiries]
        LEAD_API[/api/leads]
        QUOTE_API[/api/quotations]
        ORDER_API[/api/orders]
        CONTENT_API[/api/content]
        MCP_API[/api/mcp]
        WEBHOOK_API[/api/webhooks]
        SITEMAP_API[/sitemap.xml]
    end

    subgraph Supabase["Supabase (Backend)"]
        DB[(PostgreSQL<br/>Database)]
        AUTH[Supabase Auth]
        STORAGE[Supabase Storage]
        EDGE[Edge Functions]
        REALTIME[Supabase Realtime]
        QUEUE[pgmq Queues]
    end

    subgraph External["External Services"]
        AI[AI Provider<br/>OpenAI / Anthropic]
        EMAIL[Resend<br/>Email]
        GSC[Google Search<br/>Console API]
        PAY[Payment Webhook<br/>Provider]
        GTM_EXT[Google Tag Manager]
    end

    PAGES --> API
    CLIENT --> API
    DASH --> API
    DASH --> RT
    RT --> REALTIME

    API --> DB
    API --> AUTH
    API --> STORAGE
    API --> EDGE

    EDGE --> DB
    EDGE --> AI
    EDGE --> EMAIL
    EDGE --> GSC
    EDGE --> QUEUE

    REALTIME --> DB
    PAY --> WEBHOOK_API
    GTM --> GTM_EXT
```

### Layered Request Flow

- **Server Components** fetch data directly from Supabase using the server-side client (service-role key). No sensitive data crosses to the client.
- **Client Components** call Next.js Route Handlers (`/api/*`) which validate authentication, apply RLS, and proxy to Supabase or trigger Edge Functions.
- **Edge Functions** run long-lived background work (content generation, PDF creation, email sending) decoupled from the HTTP request lifecycle.
- **pgmq** queues decouple event-driven jobs (email confirmation on enquiry creation) from the write path.

---

## Components and Interfaces

### Public Site Components (extend existing)

| Component | File | Role |
|---|---|---|
| `PublicSite` | `components/public-site.tsx` | Existing shell — extend routing |
| `StockPage` | `components/pages/StockPage.tsx` | Fetch devices from Supabase instead of static `phones.ts` |
| `ProductList` | `components/catalogue/ProductList.tsx` | Receives live device data, renders cards |
| `BulkEnquiry` | `components/catalogue/BulkEnquiry.tsx` | Extend to submit to `/api/enquiries` |
| `QuoteForm` | `components/catalogue/QuoteForm.tsx` | Extend to POST to `/api/enquiries`, fire GTM events |
| `BlogPage` | `components/pages/BlogPage.tsx` | Fetch articles from Supabase instead of static `articles.ts` |
| `ArticlePage` | `components/pages/ArticlePage.tsx` | Fetch single article from Supabase, render JSON-LD |
| `CookieBanner` | `components/site/CookieBanner.tsx` | New — gates GTM activation behind consent |
| `GtmScript` | `components/site/GtmScript.tsx` | New — renders GTM snippet after consent |

### Admin Dashboard Components (extend existing)

| Component | File | Role |
|---|---|---|
| `AdminWorkspace` | `components/admin-workspace.tsx` | Existing shell — connect data panels |
| `InventoryTable` | `components/admin/InventoryTable.tsx` | New — paginated, filterable device table |
| `BatchIntakeForm` | `components/admin/BatchIntakeForm.tsx` | New — create stock batch |
| `LeadList` | `components/admin/LeadList.tsx` | New — CRM lead list |
| `LeadDetail` | `components/admin/LeadDetail.tsx` | New — lead timeline, status changes |
| `QuotationEditor` | `components/admin/QuotationEditor.tsx` | New — versioned quotation builder |
| `OrderList` | `components/admin/OrderList.tsx` | New — order management table |
| `ContentStudio` | `components/admin/ContentStudio.tsx` | New — pipeline view for articles |
| `AutomationRegistry` | `components/admin/AutomationRegistry.tsx` | New — workflow list |
| `SettingsPanel` | `components/admin/SettingsPanel.tsx` | New — business config |
| `RealtimeToast` | `components/admin/RealtimeToast.tsx` | New — Supabase Realtime notifications |

### Next.js Route Handler Endpoints

| Route | Methods | Purpose |
|---|---|---|
| `/api/inventory` | GET, POST, PATCH, DELETE | Device SKU CRUD |
| `/api/inventory/batches` | GET, POST | Stock batch intake |
| `/api/enquiries` | GET, POST | Enquiry creation and listing |
| `/api/leads` | GET, PATCH | Lead management |
| `/api/leads/[id]/status` | POST | Status change with audit |
| `/api/quotations` | GET, POST | Quotation creation |
| `/api/quotations/[id]` | GET, PATCH | Quotation detail and update |
| `/api/quotations/[id]/versions` | GET | Quotation version history |
| `/api/quotations/[id]/pdf` | POST | Trigger PDF generation |
| `/api/quotations/[id]/approve` | POST | Approver sign-off |
| `/api/quotations/accept/[token]` | POST | Buyer acceptance via secure link |
| `/api/orders` | GET, POST | Order listing and manual creation |
| `/api/orders/[id]` | PATCH | Order status updates |
| `/api/orders/[id]/dispatch` | POST | Record dispatch event |
| `/api/content/articles` | GET, POST | Article CRUD |
| `/api/content/articles/[id]` | PATCH | Article status update |
| `/api/content/topics` | GET | Topic candidate list |
| `/api/content/batch` | POST | Trigger content generation batch |
| `/api/mcp/public` | POST | Public read-only MCP tools |
| `/api/mcp/buyer` | POST | Authenticated Buyer MCP tools |
| `/api/mcp/admin` | POST | Admin MCP actions |
| `/api/webhooks/payment` | POST | Payment provider callback |
| `/api/analytics` | GET | Aggregated analytics data |
| `/api/settings` | GET, PATCH | Settings read and update |
| `/api/admin/users` | GET, POST, PATCH | Admin user management |
| `/sitemap.xml` | GET | XML sitemap generation |

---

## Data Models

### Entity-Relationship Diagram (Core)

```mermaid
erDiagram
    DEVICES {
        uuid id PK
        text model
        text storage_capacity
        text series
        text grade
        uuid batch_id FK
        int quantity_available
        int quantity_reserved
        int price_ngn
        text[] image_urls
        text video_url
        text status
        timestamptz created_at
        timestamptz updated_at
    }

    BATCHES {
        uuid id PK
        text reference
        date intake_date
        text supplier
        int quantity_received
        text notes
        uuid created_by FK
        timestamptz created_at
    }

    ENQUIRIES {
        uuid id PK
        text reference
        text full_name
        text business_name
        text email
        text phone
        text country
        text delivery_destination
        jsonb device_lines
        text notes
        text source_url
        text status
        uuid lead_id FK
        timestamptz submitted_at
    }

    LEADS {
        uuid id PK
        text full_name
        text business_name
        text email
        text phone
        text country
        text status
        int score
        jsonb score_breakdown
        int enquiry_count
        uuid assigned_admin FK
        timestamptz last_activity_at
        timestamptz created_at
        timestamptz updated_at
    }

    LEAD_STATUS_HISTORY {
        uuid id PK
        uuid lead_id FK
        text previous_status
        text new_status
        uuid changed_by FK
        timestamptz changed_at
    }

    FOLLOW_UP_SEQUENCES {
        uuid id PK
        uuid lead_id FK
        text sequence_name
        int step_number
        text status
        timestamptz next_send_at
        timestamptz completed_at
    }

    QUOTATIONS {
        uuid id PK
        text reference
        int version
        uuid lead_id FK
        uuid created_by FK
        uuid approved_by FK
        text status
        int total_ngn
        text accept_token
        timestamptz validity_expires_at
        timestamptz sent_at
        timestamptz accepted_at
        timestamptz created_at
        timestamptz updated_at
    }

    QUOTATION_VERSIONS {
        uuid id PK
        uuid quotation_id FK
        int version
        jsonb pricing_snapshot
        int total_ngn
        uuid saved_by FK
        timestamptz saved_at
    }

    QUOTATION_LINES {
        uuid id PK
        uuid quotation_id FK
        uuid device_id FK
        int quantity
        int unit_price_ngn
        int applied_discount_pct
        int line_total_ngn
        uuid pricing_rule_id FK
    }

    PRICING_RULES {
        uuid id PK
        text name
        int version
        jsonb tier_config
        int base_adjustment_pct
        bool is_active
        uuid created_by FK
        timestamptz created_at
    }

    ORDERS {
        uuid id PK
        text reference
        uuid quotation_id FK
        uuid lead_id FK
        text status
        int order_total_ngn
        text cancellation_reason
        uuid cancelled_by FK
        timestamptz created_at
        timestamptz updated_at
    }

    ORDER_LINES {
        uuid id PK
        uuid order_id FK
        uuid device_id FK
        int quantity
        int unit_price_ngn
        int line_total_ngn
    }

    PAYMENTS {
        uuid id PK
        uuid order_id FK
        int amount_ngn
        text method
        text provider_reference
        text recorded_by_type
        uuid recorded_by_admin FK
        timestamptz paid_at
        timestamptz created_at
    }

    DISPATCH_RECORDS {
        uuid id PK
        uuid order_id FK
        int quantity_dispatched
        text tracking_reference
        text carrier
        uuid dispatched_by FK
        timestamptz dispatched_at
    }

    ARTICLES {
        uuid id PK
        text slug
        text title
        text category
        text excerpt
        text body_md
        text meta_description
        int estimated_read_time_min
        text featured_image_url
        text author
        text status
        uuid topic_id FK
        int quality_score
        jsonb quality_checks
        timestamptz scheduled_at
        timestamptz published_at
        timestamptz refresh_flagged_at
        timestamptz created_at
        timestamptz updated_at
    }

    TOPICS {
        uuid id PK
        text keyword
        int score
        jsonb score_breakdown
        bool is_duplicate
        text status
        timestamptz discovered_at
        timestamptz promoted_at
    }

    CONTENT_REVIEW_RESULTS {
        uuid id PK
        uuid article_id FK
        jsonb check_results
        int pass_count
        int fail_count
        int attempt_number
        timestamptz reviewed_at
    }

    WORKFLOWS {
        uuid id PK
        text name
        text trigger_type
        text category
        text cron_expression
        text status
        bool is_paused
        timestamptz last_run_at
        int last_run_duration_ms
    }

    WORKFLOW_RUNS {
        uuid id PK
        uuid workflow_id FK
        text status
        text trigger_source
        text error_message
        text error_stack
        int duration_ms
        timestamptz started_at
        timestamptz completed_at
    }

    ADMIN_USERS {
        uuid id PK
        uuid auth_id FK
        text full_name
        text email
        text role
        bool is_active
        bool mfa_enrolled
        timestamptz created_at
        timestamptz updated_at
    }

    AUDIT_LOGS {
        uuid id PK
        uuid admin_id FK
        text action_type
        text resource_type
        uuid resource_id
        jsonb before_value
        jsonb after_value
        inet ip_address
        timestamptz created_at
    }

    SETTINGS {
        uuid id PK
        text key
        text value_text
        int value_int
        bool value_bool
        text description
        timestamptz updated_at
        uuid updated_by FK
    }

    CONTACT_SUBMISSIONS {
        uuid id PK
        text full_name
        text email
        text phone
        text enquiry_type
        text message
        timestamptz submitted_at
    }

    MCP_TOOL_LOGS {
        uuid id PK
        text tool_name
        text identity
        text input_hash
        text outcome
        int http_status
        timestamptz invoked_at
    }

    STOCK_MOVEMENTS {
        uuid id PK
        uuid device_id FK
        text movement_type
        int quantity_delta
        text reason
        uuid reference_id
        text reference_type
        timestamptz created_at
    }

    DEVICES ||--o{ ORDER_LINES : "ordered in"
    DEVICES ||--o{ QUOTATION_LINES : "quoted in"
    DEVICES ||--o{ STOCK_MOVEMENTS : "tracked via"
    BATCHES ||--o{ DEVICES : "contains"
    ENQUIRIES }o--|| LEADS : "belongs to"
    LEADS ||--o{ LEAD_STATUS_HISTORY : "has history"
    LEADS ||--o{ FOLLOW_UP_SEQUENCES : "has sequences"
    LEADS ||--o{ QUOTATIONS : "has quotations"
    LEADS ||--o{ ORDERS : "has orders"
    QUOTATIONS ||--o{ QUOTATION_VERSIONS : "has versions"
    QUOTATIONS ||--o{ QUOTATION_LINES : "has lines"
    QUOTATION_LINES }o--|| PRICING_RULES : "applies"
    ORDERS ||--o{ ORDER_LINES : "has lines"
    ORDERS ||--o{ PAYMENTS : "has payments"
    ORDERS ||--o{ DISPATCH_RECORDS : "has dispatches"
    TOPICS ||--o| ARTICLES : "generates"
    ARTICLES ||--o{ CONTENT_REVIEW_RESULTS : "reviewed via"
    WORKFLOWS ||--o{ WORKFLOW_RUNS : "executes as"
    ADMIN_USERS ||--o{ AUDIT_LOGS : "generates"
    ADMIN_USERS ||--o{ LEAD_STATUS_HISTORY : "records"
    ADMIN_USERS ||--o{ QUOTATIONS : "creates"
    ADMIN_USERS ||--o{ DISPATCH_RECORDS : "records"
```

### Complete Table Definitions

#### `devices`
```sql
create table devices (
  id                  uuid primary key default gen_random_uuid(),
  model               text not null,
  storage_capacity    text not null,
  series              text not null,
  grade               text not null check (grade in ('A', 'B', 'C', 'Refurbished')),
  batch_id            uuid references batches(id),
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
```

#### `batches`
```sql
create table batches (
  id                uuid primary key default gen_random_uuid(),
  reference         text unique not null,
  intake_date       date not null,
  supplier          text not null,
  quantity_received int not null check (quantity_received > 0),
  notes             text,
  created_by        uuid references admin_users(id),
  created_at        timestamptz not null default now()
);
```

#### `stock_movements`
```sql
create table stock_movements (
  id              uuid primary key default gen_random_uuid(),
  device_id       uuid not null references devices(id),
  movement_type   text not null check (movement_type in
                    ('intake', 'reserve', 'release', 'dispatch', 'adjustment')),
  quantity_delta  int not null,
  reason          text,
  reference_id    uuid,
  reference_type  text,
  created_at      timestamptz not null default now()
);
```

#### `enquiries`
```sql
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
  lead_id               uuid references leads(id),
  submitted_at          timestamptz not null default now()
);
```

The `device_lines` JSONB field stores an array of `{ model, storage, quantity, grade_preference }` objects.

#### `leads`
```sql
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
  assigned_admin   uuid references admin_users(id),
  last_activity_at timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create unique index leads_email_idx on leads(lower(email));
```

#### `lead_status_history`
```sql
create table lead_status_history (
  id              uuid primary key default gen_random_uuid(),
  lead_id         uuid not null references leads(id),
  previous_status text,
  new_status      text not null,
  changed_by      uuid references admin_users(id),
  changed_at      timestamptz not null default now()
);
```

#### `follow_up_sequences`
```sql
create table follow_up_sequences (
  id            uuid primary key default gen_random_uuid(),
  lead_id       uuid not null references leads(id),
  sequence_name text not null,
  step_number   int not null default 1,
  status        text not null default 'Pending'
                  check (status in ('Pending', 'Sent', 'Completed', 'Stopped')),
  next_send_at  timestamptz,
  completed_at  timestamptz
);
```

#### `pricing_rules`
```sql
create table pricing_rules (
  id                   uuid primary key default gen_random_uuid(),
  name                 text not null,
  version              int not null default 1,
  tier_config          jsonb not null default '[]',
  base_adjustment_pct  int not null default 0,
  is_active            bool not null default true,
  created_by           uuid references admin_users(id),
  created_at           timestamptz not null default now()
);
```

The `tier_config` JSONB stores an array of `{ min_quantity, discount_pct }` tier objects, e.g. `[{"min_quantity":50,"discount_pct":5},{"min_quantity":100,"discount_pct":8}]`.

#### `quotations`
```sql
create table quotations (
  id                   uuid primary key default gen_random_uuid(),
  reference            text unique not null,
  version              int not null default 1,
  lead_id              uuid not null references leads(id),
  created_by           uuid references admin_users(id),
  approved_by          uuid references admin_users(id),
  status               text not null default 'Draft'
                         check (status in ('Draft', 'Pending Approval', 'Approved',
                                           'Sent', 'Accepted', 'Expired', 'Cancelled')),
  total_ngn            int not null default 0,
  accept_token         text unique default encode(gen_random_bytes(32), 'hex'),
  validity_expires_at  timestamptz,
  sent_at              timestamptz,
  accepted_at          timestamptz,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
```

#### `quotation_versions`
```sql
create table quotation_versions (
  id              uuid primary key default gen_random_uuid(),
  quotation_id    uuid not null references quotations(id),
  version         int not null,
  pricing_snapshot jsonb not null,
  total_ngn       int not null,
  saved_by        uuid references admin_users(id),
  saved_at        timestamptz not null default now()
);
```

#### `quotation_lines`
```sql
create table quotation_lines (
  id                  uuid primary key default gen_random_uuid(),
  quotation_id        uuid not null references quotations(id) on delete cascade,
  device_id           uuid not null references devices(id),
  quantity            int not null check (quantity > 0),
  unit_price_ngn      int not null,
  applied_discount_pct int not null default 0,
  line_total_ngn      int not null,
  pricing_rule_id     uuid references pricing_rules(id)
);
```

#### `orders`
```sql
create table orders (
  id                  uuid primary key default gen_random_uuid(),
  reference           text unique not null,
  quotation_id        uuid references quotations(id),
  lead_id             uuid not null references leads(id),
  status              text not null default 'Pending Payment'
                        check (status in ('Pending Payment', 'Paid', 'Dispatched',
                                          'Complete', 'Cancelled')),
  order_total_ngn     int not null,
  cancellation_reason text,
  cancelled_by        uuid references admin_users(id),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
```

#### `order_lines`
```sql
create table order_lines (
  id              uuid primary key default gen_random_uuid(),
  order_id        uuid not null references orders(id) on delete cascade,
  device_id       uuid not null references devices(id),
  quantity        int not null check (quantity > 0),
  unit_price_ngn  int not null,
  line_total_ngn  int not null
);
```

#### `payments`
```sql
create table payments (
  id                  uuid primary key default gen_random_uuid(),
  order_id            uuid not null references orders(id),
  amount_ngn          int not null check (amount_ngn > 0),
  method              text not null check (method in ('manual', 'webhook')),
  provider_reference  text,
  recorded_by_type    text check (recorded_by_type in ('admin', 'webhook')),
  recorded_by_admin   uuid references admin_users(id),
  paid_at             timestamptz not null,
  created_at          timestamptz not null default now()
);
```

#### `dispatch_records`
```sql
create table dispatch_records (
  id                   uuid primary key default gen_random_uuid(),
  order_id             uuid not null references orders(id),
  quantity_dispatched  int not null check (quantity_dispatched > 0),
  tracking_reference   text,
  carrier              text,
  dispatched_by        uuid references admin_users(id),
  dispatched_at        timestamptz not null default now()
);
```

#### `articles`
```sql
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
  topic_id                 uuid references topics(id),
  quality_score            int,
  quality_checks           jsonb,
  scheduled_at             timestamptz,
  published_at             timestamptz,
  refresh_flagged_at       timestamptz,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now()
);
```

#### `topics`
```sql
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
```

#### `content_review_results`
```sql
create table content_review_results (
  id              uuid primary key default gen_random_uuid(),
  article_id      uuid not null references articles(id),
  check_results   jsonb not null,
  pass_count      int not null,
  fail_count      int not null,
  attempt_number  int not null default 1,
  reviewed_at     timestamptz not null default now()
);
```

#### `workflows`
```sql
create table workflows (
  id                     uuid primary key default gen_random_uuid(),
  name                   text unique not null,
  trigger_type           text not null check (trigger_type in ('scheduled', 'event')),
  category               text not null,
  cron_expression        text,
  status                 text not null default 'Active'
                           check (status in ('Active', 'Paused', 'Disabled')),
  is_paused              bool not null default false,
  last_run_at            timestamptz,
  last_run_duration_ms   int
);
```

#### `workflow_runs`
```sql
create table workflow_runs (
  id              uuid primary key default gen_random_uuid(),
  workflow_id     uuid not null references workflows(id),
  status          text not null check (status in ('Running', 'Completed', 'Failed', 'Queued')),
  trigger_source  text not null check (trigger_source in ('scheduled', 'manual', 'event')),
  error_message   text,
  error_stack     text,
  duration_ms     int,
  started_at      timestamptz not null default now(),
  completed_at    timestamptz
);
-- Retain only the most recent 500 runs per workflow via a trigger
```

#### `admin_users`
```sql
create table admin_users (
  id           uuid primary key default gen_random_uuid(),
  auth_id      uuid unique not null references auth.users(id),
  full_name    text not null,
  email        text unique not null,
  role         text not null default 'Viewer'
                 check (role in ('Viewer', 'Editor', 'Approver', 'Super Admin')),
  is_active    bool not null default true,
  mfa_enrolled bool not null default false,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
```

#### `audit_logs`
```sql
create table audit_logs (
  id             uuid primary key default gen_random_uuid(),
  admin_id       uuid references admin_users(id),
  action_type    text not null check (action_type in ('create', 'update', 'delete', 'auth')),
  resource_type  text not null,
  resource_id    uuid,
  before_value   jsonb,
  after_value    jsonb,
  ip_address     inet,
  created_at     timestamptz not null default now()
);
```

#### `settings`
```sql
create table settings (
  id           uuid primary key default gen_random_uuid(),
  key          text unique not null,
  value_text   text,
  value_int    int,
  value_bool   bool,
  description  text,
  updated_at   timestamptz not null default now(),
  updated_by   uuid references admin_users(id)
);
```

Default settings rows:

| key | type | default |
|---|---|---|
| `low_stock_threshold` | int | 10 |
| `quotation_approval_limit_ngn` | int | 5000000 |
| `quotation_validity_days` | int | 14 |
| `email_sender_name` | text | "Boadel Mobile Wholesale" |
| `email_sender_address` | text | "hello@boadel.com" |
| `content_publish_cadence_days` | int | 2 |
| `gtm_container_id` | text | "" |
| `gsc_site_url` | text | "" |
| `payment_webhook_secret` | text | "" (encrypted) |

#### `contact_submissions`
```sql
create table contact_submissions (
  id            uuid primary key default gen_random_uuid(),
  full_name     text not null,
  email         text not null,
  phone         text,
  enquiry_type  text,
  message       text not null,
  submitted_at  timestamptz not null default now()
);
```

#### `mcp_tool_logs`
```sql
create table mcp_tool_logs (
  id           uuid primary key default gen_random_uuid(),
  tool_name    text not null,
  identity     text not null default 'anonymous',
  input_hash   text not null,
  outcome      text not null check (outcome in ('success', 'error', 'rate_limited', 'validation_error')),
  http_status  int not null,
  invoked_at   timestamptz not null default now()
);
-- Partition by month; delete partitions older than 90 days
```

---

## Supabase Auth and Row Level Security

### Role Hierarchy

Admin roles are stored in `admin_users.role` and checked in RLS policies using a helper function:

```sql
create or replace function auth.admin_role()
returns text language sql stable
as $$
  select role from admin_users where auth_id = auth.uid()
$$;
```

### RLS Policies Summary

**Public read access** (anon key):
- `devices`: SELECT where `status != 'Archived'`
- `articles`: SELECT where `status = 'Published'`
- `topics`: No access

**Authenticated Buyer** (session JWT, non-admin):
- `enquiries`: INSERT own records; SELECT own records (by email match)
- `quotations`: SELECT where `accept_token` matches (via secure link endpoint, service role)
- `contact_submissions`: INSERT only

**Admin — Viewer** (authenticated, role = Viewer):
- All tables: SELECT only
- No INSERT, UPDATE, DELETE

**Admin — Editor**:
- `devices`, `batches`, `stock_movements`: SELECT, INSERT, UPDATE
- `leads`, `lead_status_history`, `follow_up_sequences`: SELECT, INSERT, UPDATE
- `enquiries`: SELECT, UPDATE
- `quotations`, `quotation_lines`, `quotation_versions`: SELECT, INSERT, UPDATE
- `articles`, `topics`, `content_review_results`: SELECT, INSERT, UPDATE
- `orders`, `order_lines`, `payments`, `dispatch_records`: SELECT, INSERT, UPDATE
- `audit_logs`, `mcp_tool_logs`: SELECT
- `settings`, `admin_users`, `workflows`: SELECT only

**Admin — Approver**:
- All Editor permissions
- `quotations`: UPDATE status to Approved

**Admin — Super Admin**:
- All tables: SELECT, INSERT, UPDATE, DELETE
- `settings`: SELECT, INSERT, UPDATE
- `admin_users`: SELECT, INSERT, UPDATE (deactivate only, no hard delete)
- `workflows`: UPDATE (pause/enable)

### Key RLS Policies (illustrative)

```sql
-- Public catalogue read
alter table devices enable row level security;
create policy "public_read_active_devices" on devices
  for select using (status != 'Archived');

-- Lead deduplication — service role only for writes
alter table leads enable row level security;
create policy "admin_manage_leads" on leads
  for all using (auth.admin_role() in ('Editor', 'Approver', 'Super Admin'));

-- Quotation acceptance via secure token (service role endpoint)
alter table quotations enable row level security;
create policy "admin_manage_quotations" on quotations
  for all using (auth.admin_role() in ('Viewer', 'Editor', 'Approver', 'Super Admin'));

-- Audit logs: insert via service role only, read by admin
alter table audit_logs enable row level security;
create policy "admin_read_audit_logs" on audit_logs
  for select using (auth.admin_role() is not null);
```

All writes that require business logic (inventory conservation, quotation versioning, lead deduplication) are performed via Route Handlers using the **service-role key**, with RLS bypassed at the application layer. The Route Handlers perform their own authentication and authorisation checks before issuing service-role queries.

---

## Background Jobs / Automation

All scheduled jobs are Supabase Edge Functions invoked on a schedule via `pg_cron`. Event-driven jobs are triggered by database webhooks or pgmq queue consumers.

### Job Registry

| Job Name | Trigger | Schedule / Event | Purpose |
|---|---|---|---|
| `stock-sync` | Scheduled | Every 60s | Recalculate device statuses from quantity fields; push Realtime broadcast |
| `low-stock-alert` | Event | On `devices` UPDATE | Emit notification if `quantity_available <= threshold` |
| `enquiry-confirmation` | Queue | On `enquiries` INSERT | Send confirmation email to Buyer via Resend |
| `lead-score` | Queue | On `leads` INSERT/UPDATE | Recalculate lead score |
| `follow-up-emailer` | Scheduled | Daily 09:00 WAT | Send due follow-up emails for Nurturing leads |
| `quotation-expiry` | Scheduled | Daily 08:30 WAT | Mark expired quotations, notify assigned admin |
| `topic-discovery` | Scheduled | Weekly Monday 06:00 | Identify candidate topics via AI + seed keywords |
| `content-generation` | Queue | On `topics` promoted | Generate article draft via AI Edge Function |
| `quality-review` | Queue | On `articles` Generating→Draft | Run 8-check quality review; auto-correct if needed |
| `article-publisher` | Scheduled | Every 10 min | Publish scheduled articles whose `scheduled_at <= now()` |
| `article-refresh` | Scheduled | Monthly 1st 07:00 | Flag articles older than 90 days with declining impressions |
| `sitemap-rebuild` | Queue | On `articles` Published | Rebuild sitemap and write to Supabase Storage |
| `analytics-aggregate` | Scheduled | Daily 02:00 | Aggregate daily enquiry counts, pull GSC data |
| `workflow-run-cleanup` | Scheduled | Weekly | Trim `workflow_runs` to 500 per workflow |

### pg_cron Configuration

```sql
-- Example cron registrations
select cron.schedule('follow-up-emailer',  '0 8 * * *',  'select net.http_post(...)');
select cron.schedule('quotation-expiry',   '30 7 * * *', 'select net.http_post(...)');
select cron.schedule('topic-discovery',    '0 5 * * 1',  'select net.http_post(...)');
select cron.schedule('article-publisher',  '*/10 * * * *','select net.http_post(...)');
select cron.schedule('article-refresh',    '0 6 1 * *',  'select net.http_post(...)');
select cron.schedule('analytics-aggregate','0 1 * * *',  'select net.http_post(...)');
```

Times are UTC; WAT is UTC+1.

### Emergency Stop

The Emergency Stop endpoint (`POST /api/automation/emergency-stop`) sets `workflows.is_paused = true` for all workflows. Each Edge Function checks this flag at the start of each major step. In-flight atomic database transactions (inventory reservation, payment recording) are allowed to complete before the function exits early.

---

## Content Engine Design

The autonomous content pipeline runs in discrete stages, each handled by a separate Edge Function or queue consumer.

```mermaid
sequenceDiagram
    participant CRON as pg_cron
    participant TD as topic-discovery<br/>Edge Function
    participant DB as Supabase DB
    participant CG as content-generation<br/>Edge Function
    participant AI as AI Provider
    participant QR as quality-review<br/>Edge Function
    participant AP as article-publisher<br/>Edge Function
    participant PUB as Public Site

    CRON->>TD: Weekly trigger
    TD->>AI: Analyse seed keywords + coverage gaps
    AI-->>TD: Scored topic candidates
    TD->>DB: INSERT topics (scored)
    DB-->>DB: Trigger: promote topics score >= 15

    DB->>CG: Queue message: article_id
    CG->>DB: SELECT topic + editorial guidelines
    CG->>AI: Generate article (title, sections, meta, read_time)
    AI-->>CG: Draft content
    CG->>DB: UPDATE articles (body_md, status = 'Quality Review')

    DB->>QR: Queue message: article_id
    QR->>DB: SELECT article
    QR->>QR: Run 8 quality checks
    alt All checks pass
        QR->>DB: UPDATE status = 'Scheduled', scheduled_at = next_slot
    else Checks fail
        QR->>AI: Request targeted corrections
        AI-->>QR: Corrected content
        QR->>QR: Re-run failed checks
        alt Corrections successful
            QR->>DB: UPDATE status = 'Scheduled'
        else Still failing
            QR->>DB: UPDATE status = 'Needs Review'
        end
    end

    CRON->>AP: Every 10 min
    AP->>DB: SELECT articles WHERE scheduled_at <= now() AND status = 'Scheduled'
    AP->>DB: UPDATE status = 'Published', published_at = now()
    AP->>DB: Queue: sitemap-rebuild
    AP-->>PUB: Article available via /blog/[slug]
```

### Quality Check Definitions

| # | Check | Failure Condition |
|---|---|---|
| 1 | Minimum word count | Body < 400 words |
| 2 | Internal links | Zero links to other site pages |
| 3 | Keyword density | Focus keyword appears < 0.5% or > 3% of words |
| 4 | Meta description length | < 120 or > 160 characters |
| 5 | Heading structure | No H2 headings present |
| 6 | Factual plausibility flag | AI-assessed implausible claims flagged |
| 7 | Originality score | Semantic similarity > 0.85 to any existing published article |
| 8 | Readability grade | Flesch-Kincaid grade > 14 |

### Publishing Cadence Enforcement

The `quality-review` function selects the next available publication slot: the latest `scheduled_at` across all Scheduled articles plus the configured `content_publish_cadence_days` (default 2). This ensures no two articles are published within that interval.

---

## Quotation Engine Design

```mermaid
sequenceDiagram
    participant ADMIN as Admin User
    participant API as /api/quotations
    participant DB as Supabase DB
    participant EDGE as pdf-generator<br/>Edge Function
    participant EMAIL as Resend

    ADMIN->>API: POST /api/quotations (lead_id)
    API->>DB: SELECT lead + device lines
    API->>DB: SELECT active pricing_rules
    API->>API: Calculate line totals (apply tier discounts)
    API->>DB: INSERT quotation + quotation_lines + quotation_versions[v1]
    API-->>ADMIN: Quotation draft

    ADMIN->>API: PATCH /api/quotations/[id] (edit lines)
    API->>DB: INSERT quotation_versions[vN] (snapshot previous)
    API->>DB: UPDATE quotation_lines + total_ngn
    API-->>ADMIN: Updated draft

    alt Total > approval_limit
        ADMIN->>API: POST /api/quotations/[id]/approve
        API->>DB: Check requesting user role = Approver or Super Admin
        API->>DB: UPDATE quotations SET approved_by, status = 'Approved'
    end

    ADMIN->>API: POST /api/quotations/[id]/pdf
    API->>EDGE: Invoke pdf-generator with quotation_id
    EDGE->>DB: SELECT quotation + lines + buyer + pricing
    EDGE->>EDGE: Render @react-pdf/renderer template
    EDGE->>Storage: PUT /quotation-pdfs/{reference}-v{version}.pdf
    EDGE->>DB: UPDATE quotation with pdf_url
    EDGE-->>API: pdf_url

    ADMIN->>API: PATCH status = 'Sent'
    API->>EMAIL: Send quotation email with PDF link to Buyer
    API->>DB: UPDATE quotations.sent_at

    Note over DB,EMAIL: Buyer receives secure accept link (accept_token)
    DB->>API: POST /api/quotations/accept/[token]
    API->>DB: UPDATE quotations.status = 'Accepted', accepted_at
    API->>DB: INSERT order from quotation data
    API->>DB: UPDATE lead.status = 'Converted'
```

### Pricing Tier Calculation

```
For each quotation line:
  1. Start with device.price_ngn as base_unit_price
  2. Find applicable pricing_rule (highest min_quantity tier where quantity >= min_quantity)
  3. applied_discount_pct = tier.discount_pct + pricing_rule.base_adjustment_pct
  4. unit_price_ngn = base_unit_price * (1 - applied_discount_pct / 100)
  5. line_total_ngn = unit_price_ngn * quantity
  quotation.total_ngn = SUM(line_total_ngn)
```

Versioning: every PATCH to a Quotation's lines first inserts a `quotation_versions` snapshot of the current pricing state before applying changes. This makes all historical versions retrievable and immutable.

---

## MCP Server Design

The MCP layer is exposed as three Next.js Route Handler endpoints, each accepting a JSON body matching the MCP tool call format.

### Tool Definitions

**Public tools** (`/api/mcp/public` — no auth):
| Tool | Description | Input Schema |
|---|---|---|
| `list_devices` | List Active device SKUs | `{ series?: string, grade?: string, limit?: number }` |
| `get_device` | Get device by model | `{ model: string, storage?: string }` |
| `get_stock_levels` | Current quantity by device ID | `{ device_id: string }` |

**Buyer tools** (`/api/mcp/buyer` — requires Supabase session JWT):
| Tool | Description | Input Schema |
|---|---|---|
| `submit_enquiry` | Create a wholesale enquiry | `{ device_lines: DeviceLine[], contact: ContactInfo }` |
| `get_quotation_status` | Check quotation by reference | `{ reference: string }` |
| `accept_quotation` | Accept a quotation | `{ accept_token: string }` |

**Admin tools** (`/api/mcp/admin` — requires Admin role JWT or service role):
| Tool | Description | Input Schema |
|---|---|---|
| `update_inventory` | Update device quantity | `{ device_id: string, quantity_delta: int, reason: string }` |
| `update_lead_status` | Change lead status | `{ lead_id: string, new_status: string }` |
| `trigger_content_batch` | Start content generation | `{ seed_keywords: string[] }` |
| `get_analytics_summary` | Business metrics summary | `{ date_from: string, date_to: string }` |

### Authentication Model

```
Public endpoint:  No auth required. Rate limited to 60 req/min/IP.
Buyer endpoint:   Authorization: Bearer <supabase_session_jwt>
                  Validated with supabase.auth.getUser(token)
Admin endpoint:   Authorization: Bearer <admin_jwt>
                  admin_users.role validated in middleware
```

### Input Validation

All MCP route handlers validate inputs against Zod schemas derived from the JSON Schema tool definitions. Validation failures return:
```json
{
  "error": "validation_error",
  "message": "Input validation failed",
  "fields": ["device_lines[0].quantity", "contact.email"]
}
```

### Audit Logging

Every MCP invocation is logged to `mcp_tool_logs`. The input payload is hashed (SHA-256) rather than stored in full to avoid logging sensitive data. Logs older than 90 days are deleted by the monthly cleanup job.

### Rate Limiting

Implemented in the Route Handler middleware using an in-memory sliding window counter per IP, backed by Supabase KV (or a lightweight Redis-compatible layer). The public endpoint returns HTTP 429 with `Retry-After` header when the 60 req/min limit is exceeded.

---

## Google Measurement Integration

### Tag Manager Setup

The GTM container script is rendered in a `GtmScript` server component in `app/layout.tsx`, conditionally included only when `consent = 'granted'` (read from a cookie set by `CookieBanner`).

```tsx
// app/layout.tsx
import { CookieBanner } from '@/components/site/CookieBanner'
import { GtmScript } from '@/components/site/GtmScript'

// GtmScript reads the consent cookie server-side
// CookieBanner is a client component that sets the cookie on accept
```

### Data Layer Events

| Event | Trigger | Payload |
|---|---|---|
| `page_view` | Every client-side navigation | `{ page_path, page_title }` |
| `view_item` | Product card rendered | `{ item_id, item_name, price, item_category }` |
| `begin_checkout` | CTA click to quote form | `{ items: DeviceLine[] }` |
| `generate_lead` | Quote form submit success | `{ lead_source, item_count, total_units }` |
| `contact_form_submit` | Contact form submit success | `{ enquiry_type }` |

All events are pushed to `window.dataLayer` from client components. GTM tags fire from the data layer into GA4 and Google Ads.

### Consent Management

The `CookieBanner` component implements a lightweight consent flow:
1. On first visit, GTM and analytics scripts are blocked.
2. On "Accept", the banner sets a `boadel_consent=granted` cookie (1-year expiry) and dispatches a `consent_update` data layer event.
3. On "Decline", the cookie is set to `boadel_consent=denied` and analytics scripts remain blocked.
4. The GTM configuration uses consent mode v2, updating `analytics_storage` and `ad_storage` grants accordingly.

### Google Search Console Verification

```tsx
// In Next.js metadata export (app/layout.tsx)
export const metadata: Metadata = {
  verification: {
    google: process.env.GSC_VERIFICATION_TOKEN,
  },
}
```

---

## Frontend Architecture

### App Router Route Structure

```
app/
├── layout.tsx                     # Root layout: fonts, GTM, consent banner
├── page.tsx                       # Home
├── wholesale-stock/
│   └── page.tsx                   # Catalogue (Server Component: fetch devices)
├── request-quote/
│   └── page.tsx                   # Quote form page
├── blog/
│   ├── page.tsx                   # Blog listing (Server Component: fetch articles)
│   └── [slug]/
│       └── page.tsx               # Article page (Server Component: fetch by slug)
├── about/
│   └── page.tsx
├── contact/
│   └── page.tsx
├── privacy-policy/
│   └── page.tsx
├── terms-of-service/
│   └── page.tsx
├── sitemap.xml/
│   └── route.ts                   # Dynamic XML sitemap
│
├── admin/
│   ├── layout.tsx                 # Admin shell: auth gate, Realtime provider
│   ├── page.tsx                   # Dashboard overview
│   ├── inventory/
│   │   └── page.tsx
│   ├── stock-intake/
│   │   └── page.tsx
│   ├── buyers/
│   │   └── page.tsx
│   ├── enquiries/
│   │   └── page.tsx
│   ├── quotations/
│   │   ├── page.tsx
│   │   └── [id]/
│   │       └── page.tsx
│   ├── orders/
│   │   └── page.tsx
│   ├── payments/
│   │   └── page.tsx
│   ├── fulfilment/
│   │   └── page.tsx
│   ├── content/
│   │   ├── page.tsx               # Content Studio
│   │   └── calendar/
│   │       └── page.tsx
│   ├── seo/
│   │   └── page.tsx
│   ├── analytics/
│   │   └── page.tsx
│   ├── automation/
│   │   └── page.tsx
│   ├── mcp/
│   │   └── page.tsx
│   └── settings/
│       └── page.tsx
│
└── api/                           # Route Handlers (see API Layer section)
```

### Data Fetching Patterns

**Public pages** use Server Components with `cache: 'no-store'` for inventory (live data) and `cache: 'force-cache'` with ISR revalidation for articles (semi-static).

```tsx
// app/wholesale-stock/page.tsx — Server Component
async function getDevices() {
  const supabase = createServerClient()
  const { data } = await supabase
    .from('devices')
    .select('*')
    .neq('status', 'Archived')
    .order('series', { ascending: true })
  return data
}
```

**Admin pages** are Client Components (marked `'use client'`) that fetch data from Route Handlers on mount, using SWR for caching and revalidation.

**Real-time updates** in the Admin dashboard use Supabase Realtime channels:
```ts
supabase.channel('admin-notifications')
  .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'enquiries' }, onNewEnquiry)
  .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'devices' }, onStockUpdate)
  .subscribe()
```

### Component Hierarchy (Admin)

```
AdminLayout (Server: auth check → redirect if unauth)
└── AdminShell (Client: sidebar, topbar, Realtime provider)
    ├── RealtimeToast (Client: notification popups)
    └── [page content] (Client: data-fetching, interactions)
```

The existing `AdminWorkspace` component in `components/admin-workspace.tsx` is kept as the UI prototype and progressively connected to real data sources by extracting its sections into the route-specific page components above.

---

## Real-time and Sync

### Supabase Realtime Channels

| Channel | Table | Events | Consumer |
|---|---|---|---|
| `admin-notifications` | `enquiries` | INSERT | Toast notification in Admin dashboard |
| `admin-notifications` | `devices` | UPDATE (Low Stock) | Stock alert toast |
| `admin-notifications` | `workflow_runs` | UPDATE (Failed) | Automation failure alert |
| `admin-notifications` | `quotations` | UPDATE (Accepted) | Order conversion alert |

### Public Catalogue Sync

The `stock-sync` Edge Function runs every 60 seconds (via pg_cron) and:
1. Recalculates `status` for each device based on `quantity_available` vs the `low_stock_threshold` setting.
2. Broadcasts a `stock_updated` event on the `public-catalogue` Realtime channel.
3. The public site catalogue (if loaded) listens to this channel and refreshes its data without a full page reload.

For Next.js ISR, the stock sync function also calls `revalidatePath('/wholesale-stock')` via the Next.js revalidation API to invalidate the server-side cache.

---

## Storage

### Supabase Storage Buckets

| Bucket | Purpose | Access |
|---|---|---|
| `device-images` | Product images served on public catalogue | Public read |
| `device-videos` | Product demo videos | Public read |
| `quotation-pdfs` | Generated quotation PDFs | Authenticated (Buyer or Admin) |
| `import-files` | CSV / Excel stock import uploads | Admin only |
| `editorial-images` | Blog article featured images | Public read |
| `site-assets` | Sitemap XML, robots.txt, OG images | Public read |

### Storage Policies

```sql
-- Public read for device images
create policy "public_device_images"
  on storage.objects for select
  using (bucket_id = 'device-images');

-- Quotation PDFs: authenticated admin or matching buyer session
create policy "admin_read_quotation_pdfs"
  on storage.objects for select
  using (
    bucket_id = 'quotation-pdfs'
    and auth.admin_role() is not null
  );
```

---

## Security and Environment

### Environment Variables

```bash
# Supabase
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=         # Server-only, never exposed to client

# AI Provider
AI_PROVIDER=openai                  # or 'anthropic'
OPENAI_API_KEY=                     # Set in Supabase Edge Function secrets
ANTHROPIC_API_KEY=                  # Set in Supabase Edge Function secrets

# Email
RESEND_API_KEY=                     # Set in Supabase Edge Function secrets

# Measurement
NEXT_PUBLIC_GTM_CONTAINER_ID=      # Non-sensitive, public
GSC_VERIFICATION_TOKEN=            # In Next.js metadata, public

# Admin
ADMIN_JWT_SECRET=                  # For custom JWT signing if needed
NEXT_PUBLIC_ADMIN_EMAIL_DOMAIN=    # Optional: restrict admin invites

# Revalidation
REVALIDATION_SECRET=               # For Next.js on-demand ISR
```

Integration credentials (Webhook secrets, GSC API keys) that are configurable at runtime are stored in the `settings` table as encrypted values using `pgcrypto`. They are never returned in API responses; the Route Handler reads them server-side only.

### Secret Management Rules

1. `SUPABASE_SERVICE_ROLE_KEY` is used only in Next.js Route Handlers and never passed to client components or included in public environment variables.
2. AI API keys and email API keys are stored as Supabase Edge Function secrets (set via the Supabase CLI), not in `.env` files committed to source control.
3. Payment webhook secrets are stored in the `settings` table, encrypted at rest, and read only in the webhook handler at runtime.
4. API responses never include raw secret values; settings endpoints return a masked placeholder (`••••••••`) for secret fields.

### Admin Route Protection

The `app/admin/layout.tsx` Server Component calls `supabase.auth.getUser()` and checks the `admin_users` table. If unauthenticated or the user has no `admin_users` record, it redirects to `/admin/login?returnTo={originalPath}`. Role enforcement happens in individual Route Handlers using middleware that checks `admin_users.role` against a permission map.

```ts
// lib/admin-auth.ts
const ROLE_PERMISSIONS: Record<string, string[]> = {
  Viewer:      ['inventory:read', 'leads:read', 'quotations:read', 'orders:read'],
  Editor:      ['inventory:write', 'leads:write', 'quotations:write', 'orders:write', 'content:write'],
  Approver:    ['quotations:approve'],
  'Super Admin': ['settings:write', 'users:write', 'automation:control'],
}
```

---

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Inventory Quantity Conservation

*For any* inventory modification event (order confirmation, payment, dispatch, cancellation, manual adjustment), the sum `quantity_available + quantity_reserved` for a device before the operation equals the sum after the operation, unless the operation is an intake (which increases total) or dispatch completion (which decreases total by the dispatched amount).

**Validates: Requirements 1.4, 1.5, 8.3, 8.6**

---

### Property 2: Non-negative Inventory Guard

*For any* attempted stock decrement, if the decrement amount exceeds `quantity_available`, the operation is rejected and `quantity_available` remains unchanged.

**Validates: Requirements 1.6**

---

### Property 3: Low-stock Threshold Invariant

*For any* device record and any configured `low_stock_threshold`, if `quantity_available <= threshold` then `status` is `Low Stock` or `Out of Stock`; if `quantity_available > threshold` then status is `Active`.

**Validates: Requirements 1.3, 2.4**

---

### Property 4: Batch Reference Uniqueness

*For any* set of batch creation operations, all generated batch references are distinct — no two batches share the same reference string.

**Validates: Requirements 1.2**

---

### Property 5: Catalogue Filter Correctness

*For any* series filter value S applied to the device catalogue, every returned device SKU has `series == S`. For any model search query Q, every returned SKU has `model` containing Q (case-insensitive).

**Validates: Requirements 2.2, 2.3**

---

### Property 6: Blog Filter and Pagination Correctness

*For any* topic filter T, all returned articles have `category == T`. For any article listing, each page contains at most 6 articles. For any keyword search K, all returned articles contain K in `title`, `excerpt`, or `body_md`.

**Validates: Requirements 4.2, 4.3, 4.6**

---

### Property 7: Enquiry Reference Uniqueness and Lead Deduplication

*For any* set of valid enquiry submissions, all generated enquiry references are distinct. For any set of N enquiries sharing the same email address, there is exactly one Lead record for that email.

**Validates: Requirements 3.3, 3.5, 6.1, 6.2**

---

### Property 8: Form Validation Completeness

*For any* quote request form submission with one or more required fields empty, the submission is rejected and an inline validation message is surfaced for each missing required field — the form is not submitted.

**Validates: Requirements 3.2**

---

### Property 9: Lead Score Range Invariant

*For any* Lead record after scoring, `score` is in the range [1, 100] inclusive.

**Validates: Requirements 6.3**

---

### Property 10: Lead Status Audit Trail

*For any* Lead status update, a `lead_status_history` record is created containing the previous status, new status, acting admin ID, and a non-null timestamp.

**Validates: Requirements 6.4**

---

### Property 11: Lead Conversion Stops Sequences

*For any* Lead that transitions to status `Converted`, all associated `follow_up_sequences` records have their status set to `Stopped`, and no further follow-up emails are sent for that Lead.

**Validates: Requirements 6.6**

---

### Property 12: Quotation Pricing Correctness

*For any* quotation line with quantity Q and an active pricing rule containing tier T where `T.min_quantity <= Q`, the applied `unit_price_ngn` equals `base_price * (1 - T.discount_pct / 100)`. Where no tier applies, `unit_price_ngn` equals `base_price`. The `quotation.total_ngn` equals the sum of all `line_total_ngn` values.

**Validates: Requirements 7.2**

---

### Property 13: Quotation Version Immutability

*For any* N sequential saves of a Quotation, there are N `quotation_versions` records, and the `pricing_snapshot` of each historical version record is unchanged by subsequent saves.

**Validates: Requirements 7.3**

---

### Property 14: Quotation Approval Gate

*For any* Quotation with `total_ngn > quotation_approval_limit_ngn`, the Platform rejects a send action unless a `quotations.approved_by` value is present (set by an Approver or Super Admin role user).

**Validates: Requirements 7.4**

---

### Property 15: Quotation Expiry State

*For any* Quotation where `validity_expires_at < current_timestamp`, the Quotation status is `Expired`.

**Validates: Requirements 7.6**

---

### Property 16: Order Creation Completeness

*For any* Order creation event (from accepted Quotation or manual Admin entry), the resulting Order record contains all required fields and has initial status `Pending Payment`.

**Validates: Requirements 8.1**

---

### Property 17: Order Dispatch Audit

*For any* dispatch event with quantity Q applied to an Order, a `dispatch_records` row exists with `quantity_dispatched == Q`, a non-null `tracking_reference`, and a non-null `dispatched_at` timestamp.

**Validates: Requirements 8.4**

---

### Property 18: Order Status Filter Correctness

*For any* status filter S applied to the Orders list, every returned Order has `status == S`.

**Validates: Requirements 8.5**

---

### Property 19: Topic Score Range and Scoring Invariant

*For any* topic after scoring, `score` is in [0, 25] and equals the sum of five individual criterion scores each in [0, 5].

**Validates: Requirements 9.2**

---

### Property 20: Content Promotion Threshold

*For any* topic with `score >= 15` and `is_duplicate = false`, the topic is promoted to a Draft Article. For any topic with `score < 15`, it is not promoted.

**Validates: Requirements 9.3**

---

### Property 21: Quality Review Pipeline Completeness

*For any* generated draft Article, the quality review produces exactly 8 check results. After one correction attempt on failing checks, the article either has all 8 checks passing (and is promoted to Scheduled) or its status is `Needs Review`.

**Validates: Requirements 9.5, 9.6**

---

### Property 22: Publishing Cadence Invariant

*For any* set of Scheduled articles, no two articles have `scheduled_at` timestamps within fewer than `content_publish_cadence_days` days of each other.

**Validates: Requirements 9.7**

---

### Property 23: Article Publish State Transition

*For any* Article with `scheduled_at <= current_timestamp` and `status = 'Scheduled'`, after the article-publisher job runs, the Article has `status = 'Published'` and a non-null `published_at`.

**Validates: Requirements 9.8**

---

### Property 24: SEO Topic Gap Identification

*For any* set of GSC keywords and published articles, all keywords identified as topic gaps have an impression count above the threshold and no matching Published Article containing that keyword in its title, excerpt, or body.

**Validates: Requirements 10.2**

---

### Property 25: SEO Health Score Calculation

*For any* Article, the computed `seo_health_score` equals the count of passing on-page SEO checks divided by the total number of checks. Articles with score below the configured minimum threshold appear in the SEO Centre failing list.

**Validates: Requirements 10.3, 10.4**

---

### Property 26: MCP Authentication Enforcement

*For any* Buyer MCP tool call without a valid Supabase session JWT, the response is an authentication error (HTTP 401). For any Admin MCP action call with a non-Admin-role JWT or no JWT, the response is an authorisation error (HTTP 403).

**Validates: Requirements 12.2, 12.3**

---

### Property 27: MCP Input Validation

*For any* MCP tool call with an input payload that fails the declared JSON Schema, the response is a structured validation error (HTTP 422) containing the names of all failing fields.

**Validates: Requirements 12.4**

---

### Property 28: MCP Audit Log Completeness

*For any* MCP tool invocation (success or failure), a `mcp_tool_logs` record exists with non-null `invoked_at`, `tool_name`, `identity`, `input_hash`, and `outcome`.

**Validates: Requirements 12.5**

---

### Property 29: MCP Rate Limit Enforcement

*For any* IP address that makes more than 60 requests to the public MCP endpoint within a 60-second window, the request at position 61 or beyond returns HTTP 429.

**Validates: Requirements 12.6**

---

### Property 30: Access Control Enforcement

*For any* unauthenticated HTTP request to any path under `/admin`, the response is a redirect to the admin login page with the original path preserved as a `returnTo` query parameter. For any authenticated Admin attempting an action requiring role R where their role has insufficient permissions, the response is HTTP 403 and an audit log entry is created.

**Validates: Requirements 14.3, 14.4**

---

### Property 31: Audit Log Completeness

*For any* Create, Update, or Delete operation on `devices`, `leads`, `quotations`, `orders`, or `settings`, an `audit_logs` record exists with non-null `admin_id`, `action_type`, `resource_type`, `resource_id`, `before_value`, `after_value`, and `created_at`. For any settings value change, the `before_value` and `after_value` fields reflect the previous and new values.

**Validates: Requirements 14.5, 15.2**

---

### Property 32: Credentials Not Exposed in API Responses

*For any* API response from the settings endpoints, raw secret values (payment webhook secret, GSC API key) are not present in the response payload — only masked placeholders are returned.

**Validates: Requirements 15.5**

---

### Property 33: Workflow History Retention Cap

*For any* workflow with more than 500 execution records, the `workflow_runs` table contains exactly 500 records for that workflow (the most recent), and older records have been deleted.

**Validates: Requirements 13.6**

---

### Property 34: Workflow Health Score Calculation

*For any* set of `workflow_runs` records in the preceding 30 days, the system health score equals `(completed_count / total_count) * 100`.

**Validates: Requirements 13.7**

---

### Property 35: Analytics Daily Count Consistency

*For any* date range, the sum of daily Enquiry counts in the time-series chart equals the total Enquiry count in the `enquiries` table for that period.

**Validates: Requirements 16.3**

---

### Property 36: Analytics Staleness Indicator

*For any* analytics dataset where `last_refreshed_at < now() - interval '24 hours'`, the Admin analytics dashboard renders a staleness indicator.

**Validates: Requirements 16.5**

---

## Error Handling

### API Error Response Format

All Route Handlers return errors in a consistent structure:

```json
{
  "error": "error_code",
  "message": "Human-readable description",
  "fields": ["field_name"]
}
```

### Error Categories

| HTTP Status | Code | Condition |
|---|---|---|
| 400 | `validation_error` | Input fails Zod schema; `fields` array lists failing paths |
| 401 | `unauthenticated` | Missing or invalid auth token |
| 403 | `forbidden` | Valid auth but insufficient role |
| 404 | `not_found` | Resource does not exist |
| 409 | `conflict` | Duplicate enquiry reference; duplicate batch reference |
| 422 | `business_rule_violation` | Stock would go negative; quotation over limit without approval |
| 429 | `rate_limited` | MCP public endpoint rate limit exceeded; includes `Retry-After` header |
| 500 | `internal_error` | Unexpected server error; logged to Supabase; never exposes stack traces to clients |

### Inventory Protection

Stock modifications use PostgreSQL advisory locks or serializable transactions to prevent concurrent writes causing negative stock:

```sql
-- Atomic inventory reservation
begin;
  select pg_advisory_xact_lock(hashtext('device:' || device_id::text));
  if (select quantity_available from devices where id = device_id) < qty then
    raise exception 'Insufficient stock' using errcode = 'P0001';
  end if;
  update devices set
    quantity_available = quantity_available - qty,
    quantity_reserved  = quantity_reserved  + qty
  where id = device_id;
  insert into stock_movements (...) values (...);
commit;
```

### Edge Function Error Handling

Edge Functions catch all errors, log them to `workflow_runs.error_message` and `error_stack`, update the workflow status to `Failed`, and emit a Realtime broadcast so the Admin dashboard shows the failure immediately.

---

## Testing Strategy

### Dual Testing Approach

The testing strategy combines **unit/example tests** for specific behaviors and **property-based tests** for universal invariants.

**Property-based testing library**: `fast-check` (TypeScript-compatible, works in Node.js and browser environments).

**Minimum iterations per property test**: 100.

**Tag format**: Each property test includes a comment:
```ts
// Feature: samsung-wholesale-platform, Property N: [property_text]
```

### Unit Test Coverage Areas

- Route Handler request/response serialisation for each endpoint
- Form validation logic (Zod schemas)
- GTM data layer event construction
- PDF template rendering with mock quotation data
- Admin auth middleware (role permission map)
- Settings masked-value response format

### Property Test Coverage Areas

Property tests are implemented in `__tests__/properties/` using `fast-check`:

| Test File | Properties Covered |
|---|---|
| `inventory.properties.test.ts` | Properties 1, 2, 3, 4 |
| `catalogue.properties.test.ts` | Properties 5, 6 |
| `enquiry-lead.properties.test.ts` | Properties 7, 8, 9, 10, 11 |
| `quotation-engine.properties.test.ts` | Properties 12, 13, 14, 15, 16 |
| `order-fulfilment.properties.test.ts` | Properties 17, 18 |
| `content-engine.properties.test.ts` | Properties 19, 20, 21, 22, 23 |
| `seo-centre.properties.test.ts` | Properties 24, 25 |
| `mcp-layer.properties.test.ts` | Properties 26, 27, 28, 29 |
| `access-control.properties.test.ts` | Properties 30, 31, 32 |
| `automation.properties.test.ts` | Properties 33, 34 |
| `analytics.properties.test.ts` | Properties 35, 36 |

### Integration Test Coverage Areas

Integration tests (using Supabase local dev environment) cover:

- End-to-end enquiry submission → email confirmation (Requirement 3.4)
- Supabase Realtime catalogue sync within 60 seconds (Requirement 2.6)
- Payment webhook signature verification and order status update (Requirement 8.7)
- Follow-up sequence email dispatch at configured intervals (Requirement 6.5)
- Topic discovery job produces scored candidates (Requirement 9.1)
- Article refresh job flags qualifying articles (Requirement 9.9)
- Sitemap generation on article publish (Requirement 4.4, 10.5)
- GSC data pull and display (Requirements 10.1, 16.4)

### Smoke Tests

- Admin login flow and MFA enforcement
- Role definitions present in `admin_users.role` check constraint
- GTM container script loaded after consent
- GSC verification meta tag in `<head>`
- Content Studio pipeline UI renders with all statuses
