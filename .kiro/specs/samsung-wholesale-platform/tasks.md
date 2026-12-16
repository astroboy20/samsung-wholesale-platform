# Implementation Plan: Samsung Wholesale Platform

## Overview

Build the complete Boadel Mobile Wholesale platform by extending the existing Next.js App Router shell with a Supabase backend. The work is organised into nine phases that must be executed in order: foundation first, then public site, then admin dashboard, then measurement, then the autonomous content engine (Sanity CMS + Google Docs + AI), then automation jobs, then the MCP layer, then SEO/analytics, and finally the test suite.

The implementation language is **TypeScript** throughout — matching the existing codebase.

---

## Tasks

---

### Phase 1 — Foundation: Supabase, Schema, Auth, RLS

- [x] 1. Install and configure Supabase client packages
  - Add `@supabase/supabase-js` and `@supabase/ssr` to `package.json`
  - Create `lib/supabase/server.ts` exporting a `createServerClient()` factory using `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`
  - Create `lib/supabase/browser.ts` exporting a singleton browser client using the anon key
  - Create `lib/supabase/middleware.ts` with a `withAuth` helper that reads the session cookie and refreshes tokens
  - Add all required environment variables to `.env.local.example` with descriptive comments; never commit real values
  - _Requirements: 14.1, 15.5_

- [x] 2. Write the complete database migration
  - [x] 2.1 Create `supabase/migrations/001_initial_schema.sql`
    - Define all 24 tables in dependency order: `admin_users`, `batches`, `devices`, `stock_movements`, `leads`, `lead_status_history`, `follow_up_sequences`, `enquiries`, `pricing_rules`, `quotations`, `quotation_versions`, `quotation_lines`, `orders`, `order_lines`, `payments`, `dispatch_records`, `topics`, `articles`, `content_review_results`, `workflows`, `workflow_runs`, `audit_logs`, `settings`, `contact_submissions`, `mcp_tool_logs`
    - Apply all `check` constraints, `unique` indexes, and default values exactly as specified in the design
    - Insert default `settings` rows: `low_stock_threshold=10`, `quotation_approval_limit_ngn=5000000`, `quotation_validity_days=14`, `email_sender_name`, `email_sender_address`, `content_publish_cadence_days=2`, `gtm_container_id`, `gsc_site_url`, `payment_webhook_secret`
    - _Requirements: 1.1, 7.2, 15.1_

  - [x] 2.2 Create `supabase/migrations/002_rls_policies.sql`
    - Enable RLS on all tables
    - Create the `auth.admin_role()` helper function
    - Apply public read policies for `devices` (`status != 'Archived'`) and `articles` (`status = 'Published'`)
    - Apply Viewer, Editor, Approver, and Super Admin policies per the design's RLS matrix
    - Apply buyer-scoped policies for `enquiries`, `quotations`, and `contact_submissions`
    - _Requirements: 14.2, 14.4_

  - [x] 2.3 Create `supabase/migrations/003_storage_buckets.sql`
    - Create six storage buckets: `device-images`, `device-videos`, `quotation-pdfs`, `import-files`, `editorial-images`, `site-assets`
    - Apply public read policy to `device-images`, `device-videos`, `editorial-images`, `site-assets`
    - Apply admin-only read policy to `quotation-pdfs` and `import-files`
    - _Requirements: 1.8_

  - [x] 2.4 Create `supabase/migrations/004_triggers.sql`
    - Write a `trim_workflow_runs` trigger that keeps only the most recent 500 `workflow_runs` rows per workflow after each INSERT
    - Write an `update_updated_at` trigger function and attach it to all tables with an `updated_at` column
    - _Requirements: 13.6_

- [x] 3. Set up Admin authentication with Supabase Auth
  - [x] 3.1 Create `app/admin/login/page.tsx` — a Server Component that renders an email/password sign-in form
    - Use Supabase Auth `signInWithPassword`; on success, redirect to `/admin` or the `returnTo` query parameter
    - _Requirements: 14.1, 14.3_

  - [x] 3.2 Create `app/admin/layout.tsx` — the auth-gating Server Component
    - Call `createServerClient().auth.getUser()` and verify an `admin_users` row exists for the returned `auth_id`
    - If unauthenticated, redirect to `/admin/login?returnTo={originalPath}`
    - Render the `AdminWorkspace` shell and a `RealtimeProvider` context for authenticated users
    - _Requirements: 14.3_

  - [x] 3.3 Create `lib/admin-auth.ts`
    - Export a `ROLE_PERMISSIONS` map covering all four roles and all permission strings defined in the design
    - Export a `checkPermission(role, permission)` function that returns `boolean`
    - Export a `requirePermission(permission)` middleware factory for use in Route Handlers — returns HTTP 403 and writes to `audit_logs` on denial
    - _Requirements: 14.2, 14.4, 14.5_

- [ ] 4. Checkpoint — Verify Supabase foundation
  - Run `supabase db reset` locally; confirm all migrations apply cleanly and all tables, RLS policies, and storage buckets are present. Ask the user if any questions arise.

---

### Phase 2 — Public B2B Website

- [x] 5. Connect the stock catalogue to Supabase
  - [x] 5.1 Create `app/wholesale-stock/page.tsx` as a Server Component
    - Replace the static `phones.ts` import with a `createServerClient()` query: `SELECT * FROM devices WHERE status != 'Archived' ORDER BY series`
    - Pass the fetched devices to `StockPage` as a prop; update `StockPage` to accept a `devices` prop instead of reading from `phones.ts`
    - Use `cache: 'no-store'` to serve live inventory data
    - _Requirements: 2.1, 2.6_

  - [x] 5.2 Update `components/pages/StockPage.tsx` and `components/catalogue/ProductList.tsx`
    - Remove the `phones.ts` import; accept `devices: Device[]` from Supabase as props
    - Pass `grade` and `quantity_available` from each device row down to `ProductCard`; mark SKUs with `quantity_available === 0` as Out of Stock visually
    - Update `BulkEnquiry` to use the same live device data
    - _Requirements: 2.1, 2.4, 2.5_

  - [x] 5.3 Create `app/api/inventory/route.ts` — GET handler
    - Accept optional query params `series`, `model`, `grade`, `status`; validate with Zod
    - Query `devices` with matching filters; return JSON array
    - Enforce response within 400 ms by adding a Supabase index on `(series, status)`
    - _Requirements: 2.2, 2.3_

- [x] 6. Implement the Enquiry / Quote Request submission flow
  - [x] 6.1 Create `app/api/enquiries/route.ts` — POST handler
    - Validate the request body with a Zod schema covering all required fields (full name, business name, email, phone, country, delivery_destination, device_lines, notes)
    - Generate a unique `reference` (format `ENQ-{YYYYMMDD}-{random4hex}`)
    - INSERT the `enquiries` row; create or match a `leads` row (deduplication by `lower(email)`)
    - Enqueue a confirmation email job to pgmq; return the new enquiry reference as JSON
    - _Requirements: 3.3, 3.5, 6.1, 6.2_

  - [x] 6.2 Update `components/catalogue/QuoteForm.tsx`
    - Replace the `setSent(true)` mock with a real `fetch('/api/enquiries', { method: 'POST', body })` call
    - Display inline field-level validation errors from the API response before submission
    - Push a `generate_lead` event to `window.dataLayer` on successful submission
    - _Requirements: 3.1, 3.2, 3.3, 11.2_

  - [x] 6.3 Update `components/catalogue/BulkEnquiry.tsx`
    - Change the `href` link to also work for the quote form flow after Supabase integration
    - Ensure pre-population of device lines from URL params is preserved
    - _Requirements: 2.5_

- [x] 7. Connect the blog to Supabase
  - [x] 7.1 Create `app/blog/page.tsx` as a Server Component
    - Replace the static `articles.ts` import with a `createServerClient()` query: `SELECT id, slug, title, category, excerpt, published_at, estimated_read_time_min, featured_image_url FROM articles WHERE status = 'Published' ORDER BY published_at DESC`
    - Pass results to `BlogPage`; use `revalidate: 600` (10-minute ISR) to stay fresh
    - _Requirements: 4.1, 9.8_

  - [x] 7.2 Update `components/pages/BlogPage.tsx`
    - Remove the `articles.ts` import; accept `articles: Article[]` as a prop
    - Preserve all existing filter, search, and pagination logic — replace only the data source
    - _Requirements: 4.1, 4.2, 4.3, 4.6_

  - [x] 7.3 Create `app/blog/[slug]/page.tsx` as a Server Component
    - Fetch the article by slug: `SELECT * FROM articles WHERE slug = $slug AND status = 'Published'`
    - Return 404 if not found
    - Pass data to `ArticlePage`; include JSON-LD Article structured data in the page `<head>`
    - _Requirements: 4.5_

  - [x] 7.4 Create `app/sitemap.xml/route.ts`
    - Query all published articles and all static public pages; generate a valid XML sitemap
    - Set `Cache-Control: s-maxage=600` so the sitemap is refreshed within 10 minutes of a new publication
    - _Requirements: 4.4, 10.5_

- [x] 8. Build supporting public pages
  - [x] 8.1 Create `app/about/page.tsx`, `app/privacy-policy/page.tsx`, and `app/terms-of-service/page.tsx`
    - Fetch page content from the `settings` table (or a dedicated `pages` table if preferred) using a Server Component
    - Render rich text content; return 404 if content is not configured
    - _Requirements: 5.1, 5.4_

  - [x] 8.2 Update `components/pages/ContactPage.tsx` and wire `app/contact/page.tsx`
    - Create `app/api/contact/route.ts` — POST handler: validate fields, INSERT into `contact_submissions`, enqueue confirmation email
    - Replace the existing mock submit with a real `fetch('/api/contact', { method: 'POST', body })` call
    - _Requirements: 5.2, 5.3_

- [x] 9. Implement cookie consent and GTM
  - [x] 9.1 Create `components/site/CookieBanner.tsx`
    - Client Component: on first visit with no `boadel_consent` cookie, render a banner with "Accept" and "Decline" buttons
    - On "Accept", set `boadel_consent=granted` (1-year expiry) and push `consent_update` to `window.dataLayer`
    - On "Decline", set `boadel_consent=denied` and block analytics scripts
    - _Requirements: 5.5, 11.1_

  - [x] 9.2 Create `components/site/GtmScript.tsx`
    - Server Component: read `boadel_consent` cookie; render the GTM container `<script>` tag only when consent is granted
    - Load the GTM container ID from `NEXT_PUBLIC_GTM_CONTAINER_ID`
    - _Requirements: 11.1_

  - [x] 9.3 Update `app/layout.tsx`
    - Import and render `CookieBanner` and `GtmScript`
    - Add `verification.google: process.env.GSC_VERIFICATION_TOKEN` to the `metadata` export
    - _Requirements: 11.1, 11.6_

  - [x] 9.4 Add GTM data layer events to public site Client Components
    - Push `view_item` from `ProductCard` when it enters the viewport (Intersection Observer)
    - Push `begin_checkout` from `BulkEnquiry` when the user clicks "Continue to quote"
    - Push `page_view` from a `usePathname` effect in a `components/site/PageViewTracker.tsx` Client Component mounted in the root layout
    - _Requirements: 11.3, 11.4, 11.5_

- [x] 10. Checkpoint — Verify public site with live data
  - Confirm catalogue renders devices from Supabase, enquiry form submits to the API, blog renders from Supabase, sitemap returns valid XML, and GTM script loads after consent. Ask the user if any questions arise.

---

### Phase 3 — Admin Dashboard Core

- [x] 11. Set up Admin app structure and shared data infrastructure
  - Create the full `app/admin/` route tree as defined in the design: `inventory`, `stock-intake`, `buyers`, `enquiries`, `quotations/[id]`, `orders`, `payments`, `fulfilment`, `content/calendar`, `seo`, `analytics`, `automation`, `mcp`, `settings`
  - Each route exports a minimal Server Component that passes data to the corresponding Client Component; stub out unimplemented sections with `<SectionPlaceholder />`
  - Create `lib/admin-data.ts` with typed fetch helpers for each domain (wraps `fetch('/api/...')` with error handling)
  - _Requirements: 14.2_

- [x] 12. Build Inventory Management admin module
  - [x] 12.1 Create `components/admin/InventoryTable.tsx`
    - Paginated, searchable, filterable table (model, storage, grade, batch ref, available, reserved, status)
    - Fetch data from `GET /api/inventory`; support query params `series`, `model`, `grade`, `status`
    - Render the Low Stock status badge and "Out of Stock" indicator
    - _Requirements: 1.1, 1.3, 1.7_

  - [x] 12.2 Create `app/api/inventory/route.ts` — POST handler
    - Validate body with Zod; INSERT `devices` row; INSERT `batches` row if new batch
    - Write to `audit_logs`; return created device JSON
    - _Requirements: 1.1, 1.2, 14.5_

  - [x] 12.3 Create `app/api/inventory/[id]/route.ts` — PATCH and DELETE handlers
    - PATCH: validate fields, UPDATE `devices`; use a serializable transaction for quantity changes; reject if `quantity_available` would go negative (HTTP 422)
    - DELETE: set `status = 'Archived'` (soft delete only); write audit log
    - INSERT `stock_movements` row on every quantity change
    - _Requirements: 1.4, 1.5, 1.6, 14.5_

  - [x] 12.4 Create `components/admin/BatchIntakeForm.tsx` and `app/api/inventory/batches/route.ts`
    - Form collects: batch reference, intake date, supplier, quantity received, notes, and one or more device lines
    - POST handler: generate unique batch reference if not provided; INSERT `batches` and all `devices` rows; INSERT `stock_movements` with `movement_type = 'intake'`
    - _Requirements: 1.2_

- [x] 13. Build CRM and Lead Management admin module
  - [x] 13.1 Create `app/api/leads/route.ts` — GET handler
    - Support query params for `status`, `search`, `assigned_admin`, pagination; return lead list with `enquiry_count`
    - _Requirements: 6.7_

  - [x] 13.2 Create `app/api/leads/[id]/status/route.ts` — POST handler
    - Validate `new_status` against the allowed enum; UPDATE `leads.status`; INSERT `lead_status_history` row; write audit log
    - _Requirements: 6.4, 14.5_

  - [x] 13.3 Create `components/admin/LeadList.tsx` and `components/admin/LeadDetail.tsx`
    - `LeadList`: searchable/filterable table with buyer name, company, status, score, last activity, enquiry count
    - `LeadDetail`: timeline view of `lead_status_history`; status change control; linked enquiries and quotations list
    - _Requirements: 6.3, 6.7_

  - [x] 13.4 Create `app/api/enquiries/route.ts` — GET handler (admin view)
    - Return all enquiries with lead linkage; support filtering by status, search by reference or buyer name
    - _Requirements: 6.7_

- [x] 14. Build Quotation Engine admin module
  - [x] 14.1 Create `app/api/quotations/route.ts` — POST handler
    - Accept `lead_id`; SELECT lead + device lines; SELECT active `pricing_rules`
    - Apply tier discount calculation per design spec; INSERT `quotations`, `quotation_lines`, `quotation_versions[v1]`
    - Generate unique reference (`QT-{YYYYMMDD}-{random4hex}`); return draft quotation JSON
    - _Requirements: 7.1, 7.2_

  - [x] 14.2 Create `app/api/quotations/[id]/route.ts` — GET and PATCH handlers
    - PATCH: before modifying lines, INSERT a `quotation_versions` snapshot of the current state; then UPDATE `quotation_lines` and recalculate `total_ngn`
    - Enforce approval gate: if `total_ngn > quotation_approval_limit_ngn` and `approved_by` is null, reject send actions with HTTP 422
    - _Requirements: 7.3, 7.4_

  - [x] 14.3 Create `app/api/quotations/[id]/approve/route.ts` — POST handler
    - Verify requesting user has role `Approver` or `Super Admin`; set `approved_by` and `status = 'Approved'`; write audit log
    - _Requirements: 7.4_

  - [x] 14.4 Create `app/api/quotations/[id]/pdf/route.ts` — POST handler
    - Invoke the `pdf-generator` Edge Function with `quotation_id`; wait for the returned `pdf_url`; update `quotations.pdf_url`
    - _Requirements: 7.5_

  - [x] 14.5 Create `app/api/quotations/accept/[token]/route.ts` — POST handler
    - Look up quotation by `accept_token`; verify not Expired; set `status = 'Accepted'`, `accepted_at = now()`; INSERT `orders` and `order_lines` from quotation data; UPDATE `leads.status = 'Converted'`; stop active follow-up sequences
    - _Requirements: 7.7, 6.6_

  - [x] 14.6 Create `components/admin/QuotationEditor.tsx`
    - Versioned line-item editor; pricing tier preview; approval status badge; "Send" button (gated by approval); version history drawer
    - _Requirements: 7.1–7.5_

- [x] 15. Build Orders and Fulfilment admin module
  - [x] 15.1 Create `app/api/orders/route.ts` — GET and POST handlers
    - GET: filterable by `status`; searchable by reference or buyer name
    - POST (manual order creation): validate body; INSERT `orders` and `order_lines`; set initial status `Pending Payment`
    - _Requirements: 8.1, 8.5_

  - [x] 15.2 Create `app/api/orders/[id]/route.ts` — PATCH handler
    - Support status transitions with business-rule enforcement (e.g., Paid → reserves inventory, Cancelled → releases inventory)
    - On cancellation: release reserved quantities atomically; record `cancellation_reason` and `cancelled_by`; write audit log
    - _Requirements: 8.2, 8.3, 8.6_

  - [x] 15.3 Create `app/api/orders/[id]/dispatch/route.ts` — POST handler
    - INSERT `dispatch_records` with `quantity_dispatched`, `tracking_reference`, `carrier`, `dispatched_at`
    - UPDATE `orders.status = 'Dispatched'`; enqueue dispatch confirmation email
    - Decrement `devices.quantity_reserved` by dispatched amount; INSERT `stock_movements` with `movement_type = 'dispatch'`
    - _Requirements: 1.5, 8.4_

  - [x] 15.4 Create `app/api/webhooks/payment/route.ts` — POST handler
    - Verify HMAC signature against `payment_webhook_secret` from `settings`; reject with 401 if invalid
    - Match payment to order by reference; INSERT `payments` row; UPDATE `orders.status = 'Paid'`
    - _Requirements: 8.7_

  - [x] 15.5 Create `components/admin/OrderList.tsx`
    - Filterable/searchable order table; status filter chips; dispatch action button
    - _Requirements: 8.5_

- [x] 16. Build Admin dashboard overview and Realtime notifications
  - [x] 16.1 Create `components/admin/RealtimeToast.tsx`
    - Subscribe to `admin-notifications` Supabase Realtime channel; handle `enquiries INSERT`, `devices UPDATE (Low Stock)`, `workflow_runs UPDATE (Failed)`, `quotations UPDATE (Accepted)` events
    - Display toast notifications with appropriate messages; dismiss after 2.8 seconds
    - _Requirements: 1.3, 13.1_

  - [x] 16.2 Connect the Admin overview dashboard to real data
    - Replace static mock data in `AdminWorkspace` with live metrics from API route `/api/analytics?summary=true`
    - Connect the inventory panel to `GET /api/inventory`; connect workflow panel to `GET /api/automation/workflows`
    - _Requirements: 16.1_

- [x] 17. Build Settings and User Management module
  - [x] 17.1 Create `app/api/settings/route.ts` — GET and PATCH handlers
    - GET: return all settings; mask secret fields with `••••••••`
    - PATCH: validate new value; write to `settings`; INSERT audit log entry with before/after values
    - _Requirements: 15.1, 15.2, 32 (credentials never exposed)_

  - [x] 17.2 Create `app/api/admin/users/route.ts` — GET, POST, PATCH handlers
    - GET: list all admin users
    - POST: create Supabase Auth account + `admin_users` row; assign role; send invite email
    - PATCH: update `role` or `is_active`; invalidate existing session if deactivated; write audit log
    - _Requirements: 15.3_

  - [x] 17.3 Create `components/admin/SettingsPanel.tsx`
    - Tabs: General, Integrations, Users & Permissions, Audit Log
    - Settings form with masked inputs for secret values; user list with role dropdowns and deactivate controls
    - _Requirements: 15.1–15.4_

- [x] 18. Checkpoint — Verify admin dashboard core
  - Confirm inventory CRUD, batch intake, CRM lead management, quotation creation and approval flow, order dispatch, payment webhook, and settings update all work end to end. Ask the user if any questions arise.

---

### Phase 4 — Google Measurement

- [x] 19. Complete Google Measurement instrumentation
  - [x] 19.1 Verify GTM script loads correctly after consent (from Phase 2 task 9)
    - Write a unit test that renders `GtmScript` with `boadel_consent=granted` cookie set and asserts the `<script>` tag is present in the output
    - Write a unit test that renders `GtmScript` with no consent cookie and asserts no `<script>` tag is present
    - _Requirements: 11.1_

  - [x] 19.2 Audit all GTM data layer pushes
    - Confirm `page_view` fires on every client-side navigation using `usePathname` in `PageViewTracker`
    - Confirm `view_item` fires when a `ProductCard` enters the viewport
    - Confirm `begin_checkout` fires on the BulkEnquiry "Continue to quote" click
    - Confirm `generate_lead` fires on successful enquiry form submission
    - Add `contact_form_submit` push to the Contact form success handler
    - _Requirements: 11.2–11.5_

  - [x] 19.3 Verify GSC verification meta tag renders
    - Write a unit test that renders `app/layout.tsx` metadata and asserts `verification.google` equals `process.env.GSC_VERIFICATION_TOKEN`
    - _Requirements: 11.6_

---

### Phase 5 — Autonomous Content Engine (Sanity + Google Docs)

> **Architecture**: Content ideas and published articles are stored in **Sanity CMS**. The content worker runs server-side, reads approved source documents from **Google Drive/Docs**, and also queries the live Supabase `devices` table so generated topics always reflect models currently in stock. It writes `contentIdea` and `blogPost` drafts to Sanity, runs quality checks, and auto-schedules 2 posts per week (Tuesday + Friday). Posts auto-publish after a 24-hour admin review window unless rejected. Admin only needs to intervene when quality checks fail. The public blog queries Sanity via GROQ. Sanity MCP is used only during development to inspect schemas and test content operations — the production worker uses the Sanity JS client directly. The existing Supabase `topics`, `articles`, and `content_review_results` tables in the migration remain but are unused by the content engine.

- [x] 20. Set up Sanity CMS project and schemas
  - [x] 20.1 Scaffold a new Sanity project
    - Run `npm create sanity@latest` targeting the existing Next.js workspace root; choose the "Clean project with no predefined schemas" template; set dataset to `production`
    - Add `next-sanity` and `@sanity/client` to `package.json`; add `sanity` as a dev dependency for the Studio embed
    - Add a Studio route at `app/studio/[[...tool]]/page.tsx` using `'use client'` and `NextStudio`; this route must be excluded from the admin auth middleware
    - _Requirements: 9.10_

  - [x] 20.2 Create `sanity/schemaTypes/contentIdea.ts`
    - Fields: `title` (string), `summary` (text), `searchIntent` (string), `targetAudience` (string), `primaryKeyword` (string), `secondaryKeywords` (array of strings), `aeoQuestions` (array of strings), `articleOutline` (array of block), `priorityScore` (number 0–25), `priorityScoreExplanation` (text), `sourceDocumentIds` (array of strings — Google Doc IDs), `researchUrls` (array of url), `duplicateCheckKey` (string, unique), `status` (string enum: `new | selected | briefReady | draftCreated | rejected`)
    - _Requirements: 9.1, 9.2_

  - [x] 20.3 Create `sanity/schemaTypes/blogPost.ts`
    - Fields: `title` (string), `slug` (slug, required), `excerpt` (text), `body` (Portable Text / block array), `mainImage` (image with `alt` field), `category` (string), `primaryKeyword` (string), `secondaryKeywords` (array of strings), `metaTitle` (string), `metaDescription` (string), `faqs` (array of `{ question: string, answer: text }`), `sourceReferences` (array of `{ docId: string, url: url }`), `editorialStatus` (string enum: `draft | inReview | approved | published | rejected`), `publishedAt` (datetime), `lastFactCheckedAt` (datetime)
    - _Requirements: 9.4, 9.5, 9.8_

  - [x] 20.4 Register both schema types in `sanity/schemaTypes/index.ts` and verify they appear correctly in the Sanity Studio at `/studio`
    - _Requirements: 9.10_

- [x] 21. Create Sanity and Google API client libraries
  - [x] 21.1 Create `lib/sanity/client.ts`
    - Export a write-enabled `sanityClient` using `NEXT_PUBLIC_SANITY_PROJECT_ID`, `NEXT_PUBLIC_SANITY_DATASET`, `NEXT_PUBLIC_SANITY_API_VERSION`, and `SANITY_API_TOKEN`; set `useCdn: false`
    - Export a separate read-only `sanityReadClient` with `useCdn: true` for public blog page queries
    - Mark the write client as server-only (add `import 'server-only'` guard); never import it into client components
    - _Requirements: 9.4, 15.5_

  - [x] 21.2 Create `lib/sanity/queries.ts`
    - Export `BLOG_LIST_QUERY`: GROQ query returning `_id`, `title`, `slug.current`, `excerpt`, `mainImage`, `category`, `publishedAt`, `metaTitle`, `metaDescription` for all `blogPost` documents where `editorialStatus == "published"` ordered by `publishedAt desc`
    - Export `BLOG_POST_QUERY`: GROQ query fetching a single `blogPost` by `slug.current` where `editorialStatus == "published"`, returning all fields including `body`, `faqs`, and `sourceReferences`
    - Export `CONTENT_IDEAS_QUERY`: GROQ query returning all `contentIdea` documents ordered by `priorityScore desc`
    - _Requirements: 4.1, 4.5, 9.10_

  - [x] 21.3 Create `lib/google/auth.ts`
    - Export a `getGoogleAuthClient()` function that creates an OAuth2 client using `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `GOOGLE_REFRESH_TOKEN`; set credentials and return the client
    - This module is server-only; never expose OAuth credentials to the browser
    - _Requirements: 9.4, 15.5_

  - [x] 21.4 Create `lib/google/drive.ts`
    - Export `listSourceDocuments(folderId: string)`: lists all Google Docs files in the given folder using the Drive API v3; returns `{ id, name, modifiedTime }[]`
    - Export `listSubfolderDocuments(parentFolderId: string)`: recursively lists docs across the six standard subfolders (`01 - Product Knowledge`, `02 - Wholesale Business`, `03 - Customer Questions`, `04 - Research Sources`, `05 - Editorial Briefs`, `06 - Published References`)
    - Use `GOOGLE_SOURCE_FOLDER_ID` as the root folder ID
    - _Requirements: 9.1, 9.4_

  - [x] 21.5 Create `lib/google/docs.ts`
    - Export `readDocument(docId: string): Promise<string>`: fetches the full text content of a Google Doc using the Docs API v1 `documents.get` endpoint; strips formatting markup and returns plain text
    - Export `readMultipleDocuments(docIds: string[]): Promise<{ id: string; name: string; content: string }[]>`: reads up to 10 documents in parallel, skipping any that fail to load
    - _Requirements: 9.4_

  - [x] 21.6 Add all required environment variables to `.env.local.example`
    - `NEXT_PUBLIC_SANITY_PROJECT_ID`, `NEXT_PUBLIC_SANITY_DATASET`, `NEXT_PUBLIC_SANITY_API_VERSION`, `SANITY_API_TOKEN`
    - `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN`, `GOOGLE_SOURCE_FOLDER_ID`
    - `CONTENT_JOB_SECRET` (long random secret for protecting the weekly job endpoint)
    - `NEXT_PUBLIC_SANITY_STUDIO_URL` (URL where the Studio is embedded, e.g. `/studio`)
    - _Requirements: 15.5_

- [x] 22. Implement the content intelligence library
  - [x] 22.1 Create `lib/content/score-topics.ts`
    - Export `scoreTopic(candidate: TopicCandidate, existingTitles: string[]): ScoredTopic`
    - Score five criteria each 0–5: `businessRelevance` (useful to wholesale buyers), `searchIntent` (answers a clear buying decision), `evidenceQuality` (claims supported by source docs), `originality` (meaningfully different from `existingTitles`), `practicalUsefulness` (actionable comparisons or guidance)
    - Compute `score = sum of five criteria` (max 25); set `is_duplicate = true` if Levenshtein similarity > 0.85 to any existing title
    - Return full `scoreBreakdown` alongside the total score
    - _Requirements: 9.2_

  - [x] 22.2 Create `lib/content/deduplicate.ts`
    - Export `checkDuplicate(keyword: string, existingTitles: string[]): boolean`
    - Query Sanity for all published and scheduled `blogPost` titles; compare using normalised string similarity; return `true` if similarity > 0.85 to any existing title
    - _Requirements: 9.3_

  - [x] 22.3 Create `lib/content/discover-topics.ts`
    - Export `runWeeklyContentDiscovery(): Promise<DiscoveryResult>`
    - Steps:
      1. Call `listSubfolderDocuments()` and `readMultipleDocuments()` to load all source docs from Google Drive
      2. Query Supabase `devices` table for all Active and Low Stock devices — include `model`, `series`, `grade`, `quantity_available`, `price_ngn` — to ground topics in real current inventory
      3. Query Sanity for all existing `contentIdea` and published `blogPost` titles for duplicate checking
      4. Call the AI provider with: source doc content + live inventory summary + seed keywords → propose 5–10 candidate topics, biasing toward models with the highest `quantity_available` (most stock to sell)
      5. For each candidate call `scoreTopic()` and `checkDuplicate()`
      6. For the top 2 topics scoring >= 15 and not duplicate: create `contentIdea` documents in Sanity with `status: 'new'`; immediately call `generateBrief()` and `generateArticle()` for each; run `runQualityChecks()`
      7. If quality checks pass: set `scheduledPublishAt` on the Sanity post — first post to next Tuesday 09:00, second to next Friday 09:00 (WAT, UTC+1); set `editorialStatus: 'approved'`; a separate auto-publisher job will check the 24h window before making live
      8. If quality checks fail after 2 attempts: set `editorialStatus: 'inReview'`; write a Supabase `admin-notifications` Realtime event so the admin sees it immediately in the dashboard
      9. Return `DiscoveryResult` with `{ proposed, saved, skippedDuplicate, skippedLowScore, qualityPassed, qualityFailed }` counts
    - Log progress and errors; never throw — return partial results if some steps fail
    - _Requirements: 9.1, 9.2, 9.3, 9.4_

  - [x] 22.4 Create `lib/content/generate-brief.ts`
    - Export `generateBrief(ideaId: string): Promise<void>`
    - Fetch the `contentIdea` from Sanity by `_id`; read its `sourceDocumentIds` from Google Docs; call the AI provider to produce: article outline (H2/H3 structure), AEO questions, primary and secondary keywords, estimated read time
    - PATCH the Sanity `contentIdea` document with the generated outline and set `status: 'briefReady'`
    - _Requirements: 9.4_

  - [x] 22.5 Create `lib/content/generate-article.ts`
    - Export `generateArticle(ideaId: string): Promise<string>` — returns the new Sanity `blogPost` document `_id`
    - Fetch the `contentIdea` brief from Sanity; read all referenced Google Docs source content; query Supabase for current stock of any devices mentioned in the topic (model, grade, quantity, price) to include accurate availability context in the generated content
    - Call the AI provider to generate: `title`, Portable Text `body` (structured sections with H2/H3 headings, paragraphs, internal links to relevant catalogue pages on the site), `excerpt`, `metaTitle`, `metaDescription`, `faqs`, estimated read time
    - Instruct the AI: do not fabricate specific prices, stock counts, or availability claims — use the live inventory data provided or omit the claim
    - Create a `blogPost` document in Sanity with `editorialStatus: 'draft'`; update the `contentIdea` with `status: 'draftCreated'` and a reference to the new post
    - _Requirements: 9.4_

  - [x] 22.6 Create `lib/content/quality-checks.ts`
    - Export `runQualityChecks(post: SanityBlogPost): QualityCheckResult`
    - Run all 8 checks against the Portable Text body:
      1. Word count >= 400
      2. At least one internal link (href starting with `/`)
      3. Keyword density 0.5%–3% for `primaryKeyword`
      4. `metaDescription` length 120–160 characters
      5. At least one H2 block
      6. AI-assessed factual plausibility (call AI provider with a brief prompt)
      7. Semantic similarity < 0.85 to published Sanity articles
      8. Flesch-Kincaid readability grade <= 14
    - Return `{ checks: CheckResult[], passCount: number, failCount: number }`
    - If `failCount > 0` and `attempt < 2`: call AI provider to correct the failing sections; re-run only failed checks; if second pass still fails, set `editorialStatus: 'inReview'` on the Sanity document so it surfaces in the Admin queue
    - If all 8 pass: set `editorialStatus: 'approved'` (not yet published — still requires a human to set `published`)
    - _Requirements: 9.5, 9.6, 9.7_

- [x] 23. Create the weekly content job endpoint and auto-publisher
  - [x] 23.1 Create `app/api/content-jobs/weekly/route.ts` — POST handler
    - Verify `x-content-job-secret` header matches `CONTENT_JOB_SECRET`; return HTTP 401 if invalid or missing
    - Call `runWeeklyContentDiscovery()`; log the result to the Supabase `workflow_runs` table (workflow name `content-discovery`) with status `Completed` or `Failed`
    - Return `{ ok: true, result }` on success; `{ ok: false, error }` with HTTP 500 on failure
    - Register the cron schedule for Monday 05:00 WAT in the Supabase `workflows` table with `cron_expression = '0 4 * * 1'` (UTC)
    - _Requirements: 9.1, 13.1_

  - [x] 23.2 Create `app/api/content-jobs/publish/route.ts` — POST handler (auto-publisher)
    - Verify `x-content-job-secret` header; query Sanity for all `blogPost` documents where `editorialStatus == 'approved'` and `scheduledPublishAt <= now()`
    - For each: check that at least 24 hours have elapsed since `_updatedAt` (the admin review window); if yes, PATCH the Sanity document to `editorialStatus: 'published'` and set `publishedAt: now()`; call `revalidatePath('/blog')` and `revalidatePath('/blog/[slug]')` via `NEXT_REVALIDATION_SECRET`
    - If the post was manually set to `editorialStatus: 'rejected'` within the 24h window, skip it
    - Log each published post to Supabase `workflow_runs` as workflow `content-publisher`
    - Register with `cron_expression = '0 8 * * 2,5'` (Tuesday and Friday 09:00 WAT / 08:00 UTC)
    - _Requirements: 9.8, 13.1_

- [x] 24. Create the manual article generation endpoint (admin override)
  - Create `app/api/content-jobs/generate/route.ts` — POST handler
    - This is for cases where an admin wants to manually promote a specific `contentIdea` to an article outside the weekly cycle (e.g. a timely topic that shouldn't wait)
    - Require Admin auth (verify Supabase session); validate `{ ideaId: string }` body with Zod
    - Call `generateBrief(ideaId)` then `generateArticle(ideaId)` sequentially; call `runQualityChecks()` on the resulting post
    - If quality passes: set `editorialStatus: 'approved'` and `scheduledPublishAt` to next available Tuesday or Friday slot that isn't already taken
    - Log to Supabase `workflow_runs` as workflow `content-generation`; return the new Sanity `blogPost` `_id`
    - _Requirements: 9.4, 9.5, 9.6_

- [x] 25. Update public blog pages to query Sanity
  - [x] 25.1 Update `app/blog/page.tsx`
    - Replace the Supabase query with `sanityReadClient.fetch(BLOG_LIST_QUERY)`; use `revalidate: 600` (10-minute ISR)
    - Pass results to `BlogPage` as `articles` prop; map Sanity fields (`slug.current` → `slug`, Portable Text image → `featured_image_url`) to match the existing `BlogPage` prop interface
    - _Requirements: 4.1, 9.8_

  - [x] 25.2 Update `app/blog/[slug]/page.tsx`
    - Replace the Supabase query with `sanityReadClient.fetch(BLOG_POST_QUERY, { slug })`; return 404 if `editorialStatus !== 'published'` or document not found
    - Render `body` using `@portabletext/react`; include JSON-LD Article structured data with `faqs` mapped to FAQPage schema if `faqs.length > 0`
    - _Requirements: 4.5, 9.8_

  - [x] 25.3 Update `app/sitemap.xml/route.ts`
    - Replace the Supabase articles query with `sanityReadClient.fetch(BLOG_LIST_QUERY)` to get published post slugs; keep all static public page entries unchanged
    - _Requirements: 4.4, 10.5_

- [x] 26. Build the Admin Content Studio UI
  - [x] 26.1 Create `components/admin/ContentStudio.tsx`
    - Fetch data from `GET /api/content/ideas` and `GET /api/content/articles`
    - Pipeline view with status columns:
      - **Needs Attention** (`inReview`) — quality checks failed; admin must review and either reject or manually fix and re-submit
      - **Scheduled** (`approved` with `scheduledPublishAt` in the future) — auto-publishes within the 24h window; admin can click "Reject" to cancel
      - **Published** (`published`) — live on the blog
      - **Ideas** (`new`, `briefReady`) — upcoming topics discovered this week
      - **Rejected** (`rejected`)
    - Each card shows: title, primary keyword, priority score (N/25), status, scheduled publish time (for Scheduled posts), quality check score (N/8) for `inReview` posts with failing checks highlighted
    - "Run discovery now" button → `POST /api/content-jobs/weekly` (manual trigger outside the Monday schedule); "Promote to article" button on `briefReady` ideas → `POST /api/content-jobs/generate`; "Reject" button on `approved` posts → `PATCH /api/content/articles/[id]` with `{ editorialStatus: 'rejected' }`; "Open in Studio" link → Sanity Studio document URL
    - Display next scheduled run time (next Monday 05:00 WAT) in the header
    - _Requirements: 9.10_

  - [x] 26.2 Create `app/api/content/ideas/route.ts` — GET handler
    - Require Admin auth; fetch all `contentIdea` documents from Sanity via the write client; support optional `?status=` filter; return JSON array
    - _Requirements: 9.1, 9.10_

  - [x] 26.3 Create `app/api/content/articles/route.ts` — GET handler
    - Require Admin auth; fetch all `blogPost` documents from Sanity (including drafts — use write client); support optional `?status=` filter and pagination
    - _Requirements: 9.10_

  - [x] 26.4 Create `app/api/content/articles/[id]/route.ts` — PATCH handler
    - Require Admin auth; validate `{ editorialStatus: string }` body with Zod against allowed enum values; PATCH the Sanity document via the write client; write a Supabase `audit_logs` entry
    - _Requirements: 9.6, 9.10, 14.5_

- [x] 27. Checkpoint — Verify content engine
  - Trigger the weekly discovery job manually from the Content Studio; verify it reads Google Drive docs and live Supabase inventory, proposes topics, and creates 2 `contentIdea` + `blogPost` documents in Sanity with `editorialStatus: 'approved'` and correct `scheduledPublishAt` timestamps (Tuesday and Friday); verify the auto-publisher job runs at the scheduled time and publishes both posts; confirm published articles appear on the public `/blog` page within the ISR window and the sitemap includes their slugs; confirm that an article with failing quality checks appears in the **Needs Attention** column and triggers a Realtime notification in the admin dashboard. Ask the user if any questions arise.

---

### Phase 6 — Automation & Background Jobs

- [x] 28. Implement the Stock Sync Edge Function
  - Create `supabase/functions/stock-sync/index.ts`
  - For each device: if `quantity_available == 0` → `status = 'Out of Stock'`; if `0 < quantity_available <= low_stock_threshold` → `status = 'Low Stock'`; otherwise → `status = 'Active'`
  - Broadcast a `stock_updated` event on the `public-catalogue` Realtime channel
  - Call `revalidatePath('/wholesale-stock')` via Next.js revalidation API
  - Register as `stock-sync` with `cron_expression = '* * * * *'` (every 60 seconds)
  - _Requirements: 1.3, 2.6_

- [x] 29. Implement the Enquiry Confirmation email job
  - Create `supabase/functions/enquiry-confirmation/index.ts`
  - Dequeue from pgmq on `enquiries INSERT` event; call Resend with the enquiry reference and device lines summary; mark job complete
  - Implement the contact form confirmation email in the same function (separate queue)
  - Register as `enquiry-confirmation` event-driven workflow
  - _Requirements: 3.4, 5.3_

- [x] 30. Implement the Lead Scoring job
  - Create `supabase/functions/lead-score/index.ts`
  - Dequeue on `leads INSERT/UPDATE`; compute score from configurable criteria (enquiry quantity, country, business type); clamp to [1, 100]; UPDATE `leads.score` and `score_breakdown`
  - Register as `lead-score` event-driven workflow
  - _Requirements: 6.3_

- [x] 31. Implement the Follow-up Emailer Edge Function
  - Create `supabase/functions/follow-up-emailer/index.ts`
  - SELECT `follow_up_sequences` WHERE `status = 'Pending'` AND `next_send_at <= now()` AND lead status is `Nurturing`
  - For each sequence: call Resend with the configured step email; UPDATE `step_number`, `next_send_at` for the next step; mark `Completed` when all steps are done
  - Register as `follow-up-emailer` with `cron_expression = '0 8 * * *'`
  - _Requirements: 6.5_

- [x] 32. Implement Quotation Expiry, PDF Generator, and Dispatch Email jobs
  - [x] 32.1 Create `supabase/functions/quotation-expiry/index.ts`
    - SELECT quotations WHERE `validity_expires_at < now()` AND status not in ('Expired', 'Accepted', 'Cancelled'); UPDATE each to `status = 'Expired'`; emit Admin notification via Realtime
    - Register with `cron_expression = '30 7 * * *'`
    - _Requirements: 7.6_

  - [x] 32.2 Create `supabase/functions/pdf-generator/index.ts`
    - SELECT quotation + lines + lead + pricing rules; render PDF using `@react-pdf/renderer`; upload to `quotation-pdfs` bucket; UPDATE `quotations.pdf_url`
    - _Requirements: 7.5_

  - [x] 32.3 Create `supabase/functions/dispatch-emailer/index.ts`
    - Dequeue on dispatch event; call Resend with tracking reference and order summary; mark job complete
    - _Requirements: 8.4_

- [x] 33. Implement Sitemap Rebuild and Analytics Aggregate jobs
  - [x] 33.1 Create `app/api/webhooks/sanity/route.ts` — POST handler for Sanity webhooks
    - Validate the `sanity-webhook-secret` header against `SANITY_WEBHOOK_SECRET`; return HTTP 401 if invalid
    - On `blogPost` document events where `editorialStatus == 'published'` or `editorialStatus == 'draft'` (unpublish): call `revalidatePath('/blog')`, `revalidatePath('/blog/[slug]')`, and `revalidatePath('/sitemap.xml')` via `NEXT_REVALIDATION_SECRET`
    - Write a `workflow_runs` row for workflow `sitemap-rebuild` with status `Completed` or `Failed`
    - _Requirements: 4.4, 10.5_

  - [x] 33.2 Create `supabase/functions/analytics-aggregate/index.ts`
    - Pull daily enquiry counts from the `enquiries` table; pull GSC data via the GSC API; write aggregate results to a dedicated `analytics_daily` table or JSON blob in `site-assets`
    - Register with `cron_expression = '0 1 * * *'`
    - _Requirements: 16.1, 16.4_

- [x] 34. Implement the Automation Centre admin module
  - [x] 34.1 Create `app/api/automation/workflows/route.ts` — GET handler
    - Return all `workflows` rows with `last_run_at`, `last_run_duration_ms`, and the most recent `workflow_runs` status
    - _Requirements: 13.1_

  - [x] 34.2 Create `app/api/automation/workflows/[id]/trigger/route.ts` — POST handler
    - Require `Super Admin` or `Editor` role; invoke the corresponding Edge Function; INSERT a `workflow_runs` row with `trigger_source = 'manual'`
    - _Requirements: 13.3_

  - [x] 34.3 Create `app/api/automation/emergency-stop/route.ts` — POST handler
    - Require `Super Admin` role and an `{ confirm: true }` body field
    - UPDATE all `workflows.is_paused = true`; INSERT a `workflow_runs` row for each paused workflow; write audit log
    - _Requirements: 13.4, 13.5_

  - [x] 34.4 Create `components/admin/AutomationRegistry.tsx`
    - Workflow list with status badges, last run time, duration, and manual trigger buttons
    - Emergency Stop button with a confirmation modal; system health score (% successful runs last 30 days)
    - _Requirements: 13.1, 13.2, 13.3, 13.4, 13.7_

- [x] 35. Implement Workflow Run Cleanup and Worker Health Score
  - Create `supabase/functions/workflow-run-cleanup/index.ts`
  - DELETE `workflow_runs` rows beyond the 500 most recent per workflow; register with `cron_expression = '0 3 * * 0'`
  - Create `app/api/automation/health/route.ts` — GET handler: query `workflow_runs` for the last 30 days; compute `(completed_count / total_count) * 100`; return as JSON
  - _Requirements: 13.6, 13.7_

- [-] 36. Checkpoint — Verify automation and background jobs
  - Trigger each Edge Function manually from the Automation Centre; confirm workflow_runs are recorded; verify Emergency Stop pauses all workflows; verify cleanup trims runs correctly. Ask the user if any questions arise.

---

### Phase 7 — MCP Integration Layer

- [x] 37. Implement MCP public endpoint
  - Create `app/api/mcp/public/route.ts`
  - Implement `list_devices`, `get_device`, `get_stock_levels` tools; validate inputs against Zod schemas derived from the tool definitions
  - Implement sliding window rate limiting (60 req/min/IP) using an in-memory counter backed by Supabase KV or a lightweight store; return HTTP 429 with `Retry-After` header when exceeded
  - Log every invocation to `mcp_tool_logs` (SHA-256 hash of input payload, outcome, http_status)
  - _Requirements: 12.1, 12.4, 12.5, 12.6_

- [x] 38. Implement MCP buyer endpoint
  - Create `app/api/mcp/buyer/route.ts`
  - Validate `Authorization: Bearer` header via `supabase.auth.getUser(token)`; return HTTP 401 if invalid
  - Implement `submit_enquiry`, `get_quotation_status`, `accept_quotation` tools with Zod validation
  - Log all invocations to `mcp_tool_logs`
  - _Requirements: 12.2, 12.4, 12.5_

- [x] 39. Implement MCP admin endpoint
  - Create `app/api/mcp/admin/route.ts`
  - Validate bearer token for Admin role; return HTTP 403 if role is insufficient
  - Implement `update_inventory`, `update_lead_status`, `trigger_content_batch`, `get_analytics_summary` tools
  - Log all invocations to `mcp_tool_logs`; include `mcp_tool_logs` cleanup in the monthly job (delete rows older than 90 days)
  - _Requirements: 12.3, 12.4, 12.5_

- [x] 40. Build MCP admin monitoring panel
  - Create `components/admin/MCPRegistry.tsx`
  - Display recent `mcp_tool_logs` rows: tool name, identity, outcome, http_status, invoked_at
  - Show rate-limit hit counts; allow filtering by tool name and date range
  - _Requirements: 12.5_

---

### Phase 8 — SEO Centre & Analytics Dashboard

- [x] 41. Build the SEO Centre admin module
  - [x] 41.1 Create `app/api/analytics/route.ts` — GET handler with GSC data
    - Query the `analytics_daily` aggregate; query GSC API for impressions, clicks, average position, CTR for the requested date range
    - Identify topic gaps: keywords with impressions > threshold and no matching Published Article
    - _Requirements: 10.1, 10.2_

  - [x] 41.2 Implement per-article on-page SEO health check
    - Create `lib/seo-checks.ts` with five check functions: title tag length (10–60 chars), meta description present, H1 present, internal link count >= 1, all images have alt text
    - Compute `seo_health_score` as `passing_checks / 5`
    - _Requirements: 10.3_

  - [x] 41.3 Create `components/admin/SEOCentre.tsx` (or extend the existing `seo` route page)
    - GSC metrics table filterable by date range
    - Topic gaps panel with "Create article" shortcut
    - Article health scores table with failing checks highlighted for below-threshold articles
    - _Requirements: 10.1–10.4_

- [x] 42. Build the Analytics Dashboard admin module
  - [x] 42.1 Create `components/admin/AnalyticsDashboard.tsx`
    - Key metrics card: total enquiries, enquiry→quotation conversion rate, quotation→order conversion rate, total order value (NGN), avg order size (units), total published articles
    - Channel attribution breakdown sourced from GA4 data via GTM/GA4 API or GTM-exported BigQuery data
    - Time-series daily enquiry volume chart for the selected date range
    - _Requirements: 16.1, 16.2, 16.3_

  - [x] 42.2 Implement staleness indicator
    - In `app/api/analytics/route.ts`, include `last_refreshed_at` in the response
    - In `AnalyticsDashboard`, if `last_refreshed_at < now() - 24h`, show a staleness banner with a "Refresh now" button that calls `POST /api/analytics/refresh`
    - _Requirements: 16.5_

  - [x] 42.3 Add per-article content performance metrics
    - In the Content Studio and SEO Centre, fetch and display organic impressions, clicks, and average position per article from the GSC aggregate data
    - _Requirements: 16.4_

---

### Phase 9 — Test Suite

- [ ] 43. Set up testing infrastructure
  - Install `vitest`, `@vitest/coverage-v8`, `fast-check`, and `@testing-library/react` as dev dependencies
  - Create `vitest.config.ts` configured for the Next.js App Router environment with TypeScript path aliases
  - Create `__tests__/helpers/fixtures.ts` with factory functions for all major domain objects (Device, Lead, Quotation, Order, Article, Topic, WorkflowRun)
  - _Requirements: (all — test foundation)_

- [ ] 44. Write inventory property tests (`__tests__/properties/inventory.properties.test.ts`)
  - [ ]* 44.1 Write property test for inventory quantity conservation (Property 1)
    - Use `fast-check` arbitraries to generate sequences of reserve/release/dispatch/intake operations; assert that `quantity_available + quantity_reserved` before equals after for non-intake/non-dispatch operations, and that intake increases total and dispatch completion decreases total by the dispatched amount
    - **Property 1: Inventory Quantity Conservation**
    - **Validates: Requirements 1.4, 1.5, 8.3, 8.6**

  - [ ]* 44.2 Write property test for non-negative inventory guard (Property 2)
    - Generate a device with arbitrary `quantity_available` and a decrement larger than `quantity_available`; assert the operation is rejected and `quantity_available` is unchanged
    - **Property 2: Non-negative Inventory Guard**
    - **Validates: Requirements 1.6**

  - [ ]* 44.3 Write property test for low-stock threshold invariant (Property 3)
    - Generate arbitrary `quantity_available` and `threshold`; apply the status-derivation logic; assert status is `Low Stock` or `Out of Stock` iff `quantity_available <= threshold`
    - **Property 3: Low-stock Threshold Invariant**
    - **Validates: Requirements 1.3, 2.4**

  - [ ]* 44.4 Write property test for batch reference uniqueness (Property 4)
    - Generate a list of N batch creation calls; assert all resulting reference strings are distinct
    - **Property 4: Batch Reference Uniqueness**
    - **Validates: Requirements 1.2**

- [ ] 45. Write catalogue property tests (`__tests__/properties/catalogue.properties.test.ts`)
  - [ ]* 45.1 Write property test for catalogue filter correctness (Property 5)
    - Generate a list of devices with arbitrary `series` and `model` values; apply a filter S; assert all returned devices have `series == S`; apply search Q; assert all returned models contain Q case-insensitively
    - **Property 5: Catalogue Filter Correctness**
    - **Validates: Requirements 2.2, 2.3**

  - [ ]* 45.2 Write property test for blog filter and pagination correctness (Property 6)
    - Generate N articles with arbitrary categories and content; apply a topic filter T; assert all returned articles have `category == T`; assert each page slice has at most 6 articles; apply keyword K; assert all returned articles contain K in title, excerpt, or body_md
    - **Property 6: Blog Filter and Pagination Correctness**
    - **Validates: Requirements 4.2, 4.3, 4.6**

- [ ] 46. Write enquiry and lead property tests (`__tests__/properties/enquiry-lead.properties.test.ts`)
  - [ ]* 46.1 Write property test for enquiry reference uniqueness and lead deduplication (Property 7)
    - Generate N valid enquiry submissions; assert all references are distinct; submit M enquiries sharing the same email; assert exactly one lead record exists for that email
    - **Property 7: Enquiry Reference Uniqueness and Lead Deduplication**
    - **Validates: Requirements 3.3, 3.5, 6.1, 6.2**

  - [ ]* 46.2 Write property test for form validation completeness (Property 8)
    - Generate form payloads with one or more required fields missing; assert the submission is rejected with inline validation errors for each missing field and the form is not submitted
    - **Property 8: Form Validation Completeness**
    - **Validates: Requirements 3.2**

  - [ ]* 46.3 Write property test for lead score range invariant (Property 9)
    - Generate arbitrary lead input data; run the scoring function; assert `score` is always in [1, 100]
    - **Property 9: Lead Score Range Invariant**
    - **Validates: Requirements 6.3**

  - [ ]* 46.4 Write property test for lead status audit trail (Property 10)
    - Generate a sequence of arbitrary lead status transitions; assert each transition produces one `lead_status_history` record with non-null `previous_status`, `new_status`, `changed_by`, and `changed_at`
    - **Property 10: Lead Status Audit Trail**
    - **Validates: Requirements 6.4**

  - [ ]* 46.5 Write property test for lead conversion stops sequences (Property 11)
    - Generate a lead with N active follow-up sequences; transition the lead to `Converted`; assert all sequences have `status = 'Stopped'`
    - **Property 11: Lead Conversion Stops Sequences**
    - **Validates: Requirements 6.6**

- [ ] 47. Write quotation engine property tests (`__tests__/properties/quotation-engine.properties.test.ts`)
  - [ ]* 47.1 Write property test for quotation pricing correctness (Property 12)
    - Generate arbitrary quotation lines with quantity Q and pricing rule tiers; run the tier calculation; assert `unit_price_ngn` and `line_total_ngn` are correct for every applicable tier; assert `quotation.total_ngn == SUM(line_total_ngn)`
    - **Property 12: Quotation Pricing Correctness**
    - **Validates: Requirements 7.2**

  - [ ]* 47.2 Write property test for quotation version immutability (Property 13)
    - Generate N sequential saves of a quotation; assert N `quotation_versions` records exist; assert `pricing_snapshot` of each historical version is not modified by subsequent saves
    - **Property 13: Quotation Version Immutability**
    - **Validates: Requirements 7.3**

  - [ ]* 47.3 Write property test for quotation approval gate (Property 14)
    - Generate quotations where `total_ngn > approval_limit`; assert that any send attempt without `approved_by` is rejected
    - **Property 14: Quotation Approval Gate**
    - **Validates: Requirements 7.4**

  - [ ]* 47.4 Write property test for quotation expiry state (Property 15)
    - Generate quotations with arbitrary `validity_expires_at` values; run expiry check logic; assert all quotations with `validity_expires_at < now()` have `status = 'Expired'`
    - **Property 15: Quotation Expiry State**
    - **Validates: Requirements 7.6**

  - [ ]* 47.5 Write property test for order creation completeness (Property 16)
    - Generate order creation events from accepted quotations and from manual admin entry; assert all required fields are present and initial status is `Pending Payment`
    - **Property 16: Order Creation Completeness**
    - **Validates: Requirements 8.1**

- [ ] 48. Write order fulfilment property tests (`__tests__/properties/order-fulfilment.properties.test.ts`)
  - [ ]* 48.1 Write property test for order dispatch audit (Property 17)
    - Generate dispatch events with arbitrary quantities; assert a `dispatch_records` row exists with `quantity_dispatched == Q`, non-null `tracking_reference`, and non-null `dispatched_at`
    - **Property 17: Order Dispatch Audit**
    - **Validates: Requirements 8.4**

  - [ ]* 48.2 Write property test for order status filter correctness (Property 18)
    - Generate lists of orders with arbitrary statuses; apply filter S; assert all returned orders have `status == S`
    - **Property 18: Order Status Filter Correctness**
    - **Validates: Requirements 8.5**

- [ ] 49. Write content engine property tests (`__tests__/properties/content-engine.properties.test.ts`)
  - [ ]* 49.1 Write property test for topic score range and scoring invariant (Property 19)
    - Generate arbitrary topic scoring inputs; assert `score` is always in [0, 25] and equals the sum of five criterion scores each in [0, 5]
    - **Property 19: Topic Score Range and Scoring Invariant**
    - **Validates: Requirements 9.2**

  - [ ]* 49.2 Write property test for content promotion threshold (Property 20)
    - Generate topics with arbitrary scores and `is_duplicate` values; run the promotion logic; assert all topics with `score >= 15` and `is_duplicate = false` are promoted; assert no topic with `score < 15` is promoted
    - **Property 20: Content Promotion Threshold**
    - **Validates: Requirements 9.3**

  - [ ]* 49.3 Write property test for quality review pipeline completeness (Property 21)
    - Generate arbitrary article bodies; run all 8 quality checks; assert exactly 8 check results are returned
    - **Property 21: Quality Review Pipeline Completeness**
    - **Validates: Requirements 9.5, 9.6**

  - [ ]* 49.4 Write property test for publishing cadence invariant (Property 22)
    - Generate a set of articles scheduled via the cadence logic; assert no two articles have `scheduled_at` timestamps within fewer than `content_publish_cadence_days` days of each other
    - **Property 22: Publishing Cadence Invariant**
    - **Validates: Requirements 9.7**

  - [ ]* 49.5 Write property test for article publish state transition (Property 23)
    - Generate scheduled articles with arbitrary `scheduled_at` values in the past; run the publisher logic; assert all qualifying articles have `status = 'Published'` and non-null `published_at`
    - **Property 23: Article Publish State Transition**
    - **Validates: Requirements 9.8**

- [ ] 50. Write SEO Centre property tests (`__tests__/properties/seo-centre.properties.test.ts`)
  - [ ]* 50.1 Write property test for SEO topic gap identification (Property 24)
    - Generate sets of GSC keywords and published articles; run the topic gap logic; assert all identified gaps have impressions above threshold and no matching published article
    - **Property 24: SEO Topic Gap Identification**
    - **Validates: Requirements 10.2**

  - [ ]* 50.2 Write property test for SEO health score calculation (Property 25)
    - Generate articles with arbitrary on-page SEO attributes; run the five SEO checks; assert `seo_health_score == passing_checks / 5`; assert all articles with score below threshold appear in the failing list
    - **Property 25: SEO Health Score Calculation**
    - **Validates: Requirements 10.3, 10.4**

- [ ] 51. Write MCP layer property tests (`__tests__/properties/mcp-layer.properties.test.ts`)
  - [ ]* 51.1 Write property test for MCP authentication enforcement (Property 26)
    - Generate buyer tool calls without a valid JWT; assert HTTP 401; generate admin tool calls with a non-Admin-role JWT; assert HTTP 403
    - **Property 26: MCP Authentication Enforcement**
    - **Validates: Requirements 12.2, 12.3**

  - [ ]* 51.2 Write property test for MCP input validation (Property 27)
    - Generate MCP tool call payloads with arbitrary invalid inputs; assert all responses are structured validation errors (HTTP 422) containing the failing field names
    - **Property 27: MCP Input Validation**
    - **Validates: Requirements 12.4**

  - [ ]* 51.3 Write property test for MCP audit log completeness (Property 28)
    - Generate MCP tool invocations covering success, error, and rate-limited outcomes; assert each invocation produces a `mcp_tool_logs` row with non-null `invoked_at`, `tool_name`, `identity`, `input_hash`, and `outcome`
    - **Property 28: MCP Audit Log Completeness**
    - **Validates: Requirements 12.5**

  - [ ]* 51.4 Write property test for MCP rate limit enforcement (Property 29)
    - Simulate more than 60 requests per 60 seconds from the same IP to the public endpoint; assert that request 61+ receives HTTP 429
    - **Property 29: MCP Rate Limit Enforcement**
    - **Validates: Requirements 12.6**

- [ ] 52. Write access control property tests (`__tests__/properties/access-control.properties.test.ts`)
  - [ ]* 52.1 Write property test for access control enforcement (Property 30)
    - Generate unauthenticated requests to arbitrary `/admin` paths; assert each returns a redirect to `/admin/login?returnTo={originalPath}`; generate authenticated requests where the user's role lacks the required permission; assert HTTP 403 and an audit log entry
    - **Property 30: Access Control Enforcement**
    - **Validates: Requirements 14.3, 14.4**

  - [ ]* 52.2 Write property test for audit log completeness (Property 31)
    - Generate Create, Update, and Delete operations on `devices`, `leads`, `quotations`, `orders`, and `settings`; assert each produces an `audit_logs` record with all required fields non-null and correct before/after values
    - **Property 31: Audit Log Completeness**
    - **Validates: Requirements 14.5, 15.2**

  - [ ]* 52.3 Write property test for credentials not exposed in API responses (Property 32)
    - Generate GET requests to settings endpoints; assert that no response payload contains the raw value of any secret field (payment webhook secret, GSC API key)
    - **Property 32: Credentials Not Exposed in API Responses**
    - **Validates: Requirements 15.5**

- [ ] 53. Write automation property tests (`__tests__/properties/automation.properties.test.ts`)
  - [ ]* 53.1 Write property test for workflow history retention cap (Property 33)
    - Generate more than 500 workflow run records for a single workflow; run the cleanup logic; assert exactly 500 records remain and they are the most recent
    - **Property 33: Workflow History Retention Cap**
    - **Validates: Requirements 13.6**

  - [ ]* 53.2 Write property test for workflow health score calculation (Property 34)
    - Generate sets of `workflow_runs` with arbitrary completed/failed counts; compute the health score; assert it equals `(completed_count / total_count) * 100`
    - **Property 34: Workflow Health Score Calculation**
    - **Validates: Requirements 13.7**

- [ ] 54. Write analytics property tests (`__tests__/properties/analytics.properties.test.ts`)
  - [ ]* 54.1 Write property test for analytics daily count consistency (Property 35)
    - Generate a set of enquiry records spread across arbitrary dates; compute the time-series daily counts; assert their sum equals the total enquiry count in the table for the same period
    - **Property 35: Analytics Daily Count Consistency**
    - **Validates: Requirements 16.3**

  - [ ]* 54.2 Write property test for analytics staleness indicator (Property 36)
    - Generate analytics datasets with `last_refreshed_at` values both older and newer than 24 hours ago; assert the staleness indicator is rendered if and only if `last_refreshed_at < now() - 24h`
    - **Property 36: Analytics Staleness Indicator**
    - **Validates: Requirements 16.5**

- [ ] 55. Write unit tests for core business logic
  - [ ]* 55.1 Write unit tests for Route Handler request/response serialisation
    - Cover at least: `POST /api/enquiries` (valid + invalid), `POST /api/quotations`, `PATCH /api/orders/[id]`, `POST /api/webhooks/payment` (valid + invalid signature)

  - [ ]* 55.2 Write unit tests for form Zod validation schemas
    - Cover all required fields for the quote form, contact form, and batch intake form; test each field's constraints individually

  - [ ]* 55.3 Write unit tests for GTM data layer event construction
    - Verify `generate_lead`, `view_item`, `begin_checkout`, and `page_view` event payloads match the expected shape

  - [ ]* 55.4 Write unit tests for admin auth middleware
    - Cover all four roles against all permission strings; assert `checkPermission` returns correct boolean values

  - [ ]* 55.5 Write unit tests for the settings masked-value response format
    - Assert that GET `/api/settings` returns `••••••••` for `payment_webhook_secret` and `gsc_api_key`

- [ ] 56. Write integration and smoke tests
  - [ ]* 56.1 Write integration test for end-to-end enquiry submission and email confirmation
    - Submit a valid enquiry via `POST /api/enquiries`; assert enquiry record created, lead created or matched, confirmation email enqueued
    - _Requirements: 3.3, 3.4, 3.5_

  - [ ]* 56.2 Write integration test for payment webhook → order status update
    - POST a valid webhook payload with correct HMAC; assert order transitions to `Paid` and payment record is created
    - _Requirements: 8.7_

  - [ ]* 56.3 Write smoke tests for admin auth flow, GTM consent, and GSC verification
    - Verify admin login redirects correctly; verify GTM script appears in HTML only after consent cookie is set; verify GSC meta tag is present in `<head>`
    - _Requirements: 11.1, 11.6, 14.3_

- [ ] 57. Final checkpoint — All tests pass
  - Run `vitest --run --coverage`; ensure all non-optional sub-tasks have passing tests; review coverage report. Ask the user if any questions arise before closing out the implementation.

---

### Phase 10 — Google Sheets Inventory Sync (MCP + scheduled reconciliation)

- [x] 58. Add the Google Sheets client library
  - [x] 58.1 Create `lib/google/sheets.ts`
    - Reuse `getGoogleAuthClient()`; expose `readInventorySheet()`, `writeBackSyncColumns(rows)`, and `appendInventoryRows(rows)` against the `Inventory` tab (columns A–K, header row 1)
    - Require `GOOGLE_INVENTORY_SHEET_ID`; the OAuth refresh token must include the `spreadsheets` scope
  - [x] 58.2 Add `GOOGLE_INVENTORY_SHEET_ID` and `SHEET_SYNC_SECRET` to `.env.local.example`

- [x] 59. Build the reconciliation engine
  - [x] 59.1 Create `lib/inventory/sheet-sync.ts`
    - Export `runSheetInventorySync(adminId?)`: read the sheet, load all non-archived devices, match rows by `device_id` UUID first, then by model + storage + grade
    - Apply sheet quantity/price edits to existing devices with the same guards as `PATCH /api/inventory/[id]`: non-negative quantity, one `stock_movements` row (`movement_type = 'adjustment'`) per quantity delta, and an `audit_logs` row attributed to `adminId` (system identity when scheduled)
    - Create new SKUs for fully valid unmatched rows (`movement_type = 'intake'`); flag ambiguous matches as conflicts without applying them
    - Apply image list (column L, comma-separated URLs → `devices.image_urls`) and video URL (column M → `devices.video_url`) edits to existing SKUs and set them on created SKUs; invalid URLs flag the row as an error without aborting the run
    - Recompute `status` from `quantity_available` vs the `low_stock_threshold` setting; write system-owned columns (`device_id`, `reserved`, `status`, `sync_status`, `last_synced_at`) back to the sheet and append mirror rows for catalogue devices missing from the sheet
    - Return a summary with counts, conflicts, and per-row errors
  - [x] 59.2 Create `app/api/inventory/sheet-sync/route.ts`
    - POST handler protected by `x-sheet-sync-secret` against `SHEET_SYNC_SECRET`; guard against `emergency_stop_active`; upsert the `sheet-stock-sync` workflow and record each pass as a `workflow_runs` row
  - [x] 59.3 Create `supabase/migrations/019_register_sheet_stock_sync_workflow.sql`
    - Register `sheet-stock-sync` (scheduled, inventory, `*/15 * * * *`) and a `sheet_sync_secret` settings row

- [x] 60. Expose sheet sync through the Admin MCP endpoint
  - [x] 60.1 Add `sync_inventory_from_sheet` to `POST /api/mcp/admin`
    - Permission `inventory:write`; invokes `runSheetInventorySync(adminUser.id)` for audit attribution; writes a manual-trigger `workflow_runs` row; returns the reconciliation summary
  - [x] 60.2 Add `get_sheet_sync_status` to `POST /api/mcp/admin`
    - Permission `inventory:read`; returns the `sheet-stock-sync` workflow row, its N most recent runs, and whether `GOOGLE_INVENTORY_SHEET_ID` is configured

---

## Notes

- Tasks marked with `*` are optional and can be skipped for a faster MVP delivery
- Each task references specific requirements from `requirements.md` for traceability
- Property tests use `fast-check` with a minimum of 100 iterations per property; each test file includes the tag comment `// Feature: samsung-wholesale-platform, Property N: [property_text]`
- Phases must be executed in order: Supabase foundation must be in place before any API route can be wired up
- The existing `AdminWorkspace`, `PublicSite`, `QuoteForm`, `BulkEnquiry`, `BlogPage`, `StockPage`, and all catalogue components are preserved and extended — never replaced wholesale
- All monetary values are stored and displayed in Nigerian Naira (NGN)
- The service-role Supabase key is used exclusively in Next.js Route Handlers and Edge Functions — never in client components or public environment variables
