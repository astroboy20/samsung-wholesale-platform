# Requirements Document

## Introduction

Boadel Mobile Wholesale is a Nigerian business that sources pre-owned Samsung smartphones and sells them in bulk to B2B buyers. The platform replaces a manual, WhatsApp-and-spreadsheet operation with a fully automated B2B wholesale operating system.

The system comprises three layers:

1. **Public B2B website** — an SEO-optimised catalogue and lead-capture surface for wholesale buyers.
2. **Admin dashboard** — an internal workspace for managing inventory, CRM, quotations, orders, payments, content, SEO, automation, and settings.
3. **Automation engine** — background jobs and event-driven workflows that handle inventory sync, lead nurturing, quotation lifecycles, order conversion, payment reconciliation, fulfilment, content production, and business reporting.

The backend is Supabase (PostgreSQL database, Auth, Storage, Edge Functions, Realtime). The frontend is Next.js 16 App Router with TypeScript, Tailwind CSS, and shadcn/ui. An existing public-site shell, product catalogue, quote form, and admin workspace UI are already in place and must be preserved and extended.

---

## Glossary

- **Platform**: The complete Boadel Mobile Wholesale system described in this document.
- **Buyer**: A verified B2B business that purchases wholesale stock from Boadel.
- **Enquiry**: An unqualified inbound wholesale request submitted via the public website.
- **Lead**: A qualified Enquiry that has been assigned to a CRM contact record.
- **Quotation**: A versioned, formal pricing document generated from a Lead and sent to a Buyer.
- **Order**: A confirmed purchase record created when a Buyer accepts a Quotation.
- **Batch**: A group of devices received in a single stock intake event, identified by a batch reference number.
- **Grade**: A standardised condition label applied to devices in a Batch (e.g., Grade A, Grade B).
- **Stock_Sync**: The automated process that keeps the public catalogue in sync with the Supabase inventory.
- **Content_Engine**: The autonomous pipeline that researches, generates, reviews, corrects, schedules, and publishes blog articles.
- **Topic**: A candidate blog subject scored by the Content_Engine before being promoted to a draft article.
- **Article**: A published or draft blog post managed by the Content_Engine.
- **Automation_Centre**: The admin interface and runtime that monitors, triggers, pauses, and logs background workflows.
- **MCP**: Model Context Protocol — the integration layer that exposes Platform data to AI clients under scoped permissions.
- **Admin**: An authenticated internal user with elevated permissions to manage Platform content and operations.
- **SEO_Centre**: The admin module that surfaces search performance data, topic gaps, and on-page optimisation signals.
- **Quotation_Engine**: The subsystem that applies versioned pricing rules, quantity tiers, and approval limits to generate a Quotation.
- **Webhook**: An HTTP callback from an external payment provider used to confirm payment events.

---

## Requirements

### Requirement 1: Inventory Management

**User Story:** As an Admin, I want to manage the full lifecycle of device inventory — from intake to dispatch — so that stock levels on the public site always reflect actual availability.

#### Acceptance Criteria

1. THE Platform SHALL store each device in Supabase with model, storage capacity, series, condition Grade, batch reference, quantity available, quantity reserved, price (NGN), images, and status (Active, Low Stock, Archived).
2. WHEN an Admin creates a new stock Batch, THE Platform SHALL generate a unique batch reference, record intake date, supplier, and quantity received, and set all devices in that Batch to Active status.
3. WHEN available quantity for a device SKU reaches a configured low-stock threshold, THE Platform SHALL update that SKU's status to Low Stock and emit a notification to the Admin dashboard.
4. WHEN an Order is confirmed, THE Platform SHALL atomically decrement available quantity and increment reserved quantity for each line item, so that total quantity (available + reserved) equals the quantity at Order confirmation.
5. WHEN an Order is dispatched, THE Platform SHALL decrement reserved quantity by the dispatched amount and record the dispatch event with timestamp and tracking reference.
6. IF a stock update would cause available quantity to go below zero, THEN THE Platform SHALL reject the update and return a descriptive error without modifying the inventory record.
7. THE Admin dashboard SHALL display inventory in a filterable, searchable table showing model, storage, Grade, batch reference, available quantity, reserved quantity, and status.
8. WHERE a device has an associated video asset, THE Platform SHALL store the asset reference and serve it on the public catalogue alongside the device images.

---

### Requirement 2: Public B2B Website — Catalogue

**User Story:** As a wholesale Buyer, I want to browse current stock and filter by series, model, and grade, so that I can identify the right devices for my business before submitting a pricing request.

#### Acceptance Criteria

1. THE Platform SHALL render the public catalogue from live Supabase inventory data, displaying model, storage, series, Grade, price (NGN), and primary image for each Active device SKU.
2. WHEN a Buyer filters by series, THE Platform SHALL return only device SKUs belonging to that series within 400 ms of the filter interaction.
3. WHEN a Buyer searches by model name, THE Platform SHALL return matching SKUs and highlight the matched term within 400 ms.
4. WHEN available quantity for a device SKU is zero, THE Platform SHALL mark that SKU as Out of Stock on the public catalogue without removing it from the listing.
5. THE Platform SHALL surface a bulk-selection interface that lets a Buyer add multiple models with quantities, then proceed to the quote request form with those selections pre-populated.
6. WHEN stock inventory is updated in the Admin dashboard, THE Stock_Sync SHALL update the public catalogue within 60 seconds without requiring a full page deployment.

---

### Requirement 3: Public B2B Website — Wholesale Enquiry & Quote Request

**User Story:** As a Buyer, I want to submit a structured multi-model enquiry with my business details, so that Boadel can generate an accurate quotation for my specific requirement.

#### Acceptance Criteria

1. THE Platform SHALL provide a quote request form that collects: full name, business name, work email, phone number, country, delivery destination, one or more device lines (model, storage, quantity, Grade preference), and optional notes.
2. WHEN a Buyer submits the quote request form, THE Platform SHALL validate all required fields, and IF any required field is empty THEN THE Platform SHALL surface an inline validation message identifying the missing field without submitting the form.
3. WHEN a valid quote request form is submitted, THE Platform SHALL create an Enquiry record in Supabase, assign a unique reference number, record the submission timestamp, and set status to New.
4. WHEN an Enquiry is created, THE Platform SHALL send a confirmation email to the Buyer's submitted email address within 60 seconds, containing the enquiry reference number and a summary of the requested devices.
5. WHEN an Enquiry is created, THE Platform SHALL create or match a Lead record in the CRM for the submitted email address, applying deduplication logic so that duplicate email submissions update the existing Lead rather than creating a new record.

---

### Requirement 4: Public B2B Website — Blog and Knowledge Centre

**User Story:** As a wholesale Buyer, I want to read practical guides and market insights, so that I can make better purchasing decisions and understand the Boadel offering.

#### Acceptance Criteria

1. THE Platform SHALL render blog Articles from Supabase, displaying title, category, excerpt, publication date, estimated read time, and featured image on the blog listing page.
2. WHEN a Buyer filters the blog by topic category, THE Platform SHALL return only Articles in that category and update the displayed list without a full page reload.
3. WHEN a Buyer searches the blog by keyword, THE Platform SHALL return Articles whose title, excerpt, or body content matches the keyword, within 400 ms.
4. THE Platform SHALL generate a static sitemap entry for each published Article, updated within 10 minutes of a new Article being published.
5. WHEN a Buyer navigates to a blog Article URL, THE Platform SHALL render the full article body, metadata (author, date, category, read time), and structured data (JSON-LD Article schema) for search engine consumption.
6. THE Platform SHALL paginate the blog listing at 6 Articles per page and provide accessible previous/next navigation controls.

---

### Requirement 5: Public B2B Website — Supporting Pages

**User Story:** As a wholesale Buyer or prospective partner, I want to find information about Boadel's business, contact options, and legal terms, so that I can make an informed decision about working with them.

#### Acceptance Criteria

1. THE Platform SHALL render an About page containing the business overview, value proposition, and team information sourced from editable Admin-managed content.
2. THE Platform SHALL render a Contact page with a general enquiry form collecting name, email, phone, enquiry type, and message.
3. WHEN a valid Contact form is submitted, THE Platform SHALL create a Contact record in Supabase and send a confirmation email to the submitter within 60 seconds.
4. THE Platform SHALL render Privacy Policy and Terms of Service pages from Admin-managed rich text content stored in Supabase.
5. THE Platform SHALL include a persistent cookie consent banner that records Buyer consent to analytics tracking before activating Google Analytics 4 and Google Ads conversion tracking scripts.

---

### Requirement 6: Admin Dashboard — CRM and Lead Management

**User Story:** As an Admin, I want a centralised CRM view of all Buyers and Leads, so that I can track relationship status, qualification, and follow-up activity from a single interface.

#### Acceptance Criteria

1. THE Platform SHALL automatically create a Lead record when a new Enquiry is received, populating it with the Buyer's contact details, requested devices, source URL, and submission timestamp.
2. WHEN a new Enquiry matches an existing Lead by email address, THE Platform SHALL update the existing Lead record with the new Enquiry details rather than creating a duplicate Lead.
3. THE Platform SHALL score each Lead on a numeric scale of 1–100 based on configurable criteria including enquiry quantity, Buyer country, and business type, and display the score alongside each Lead in the CRM list.
4. THE Platform SHALL allow an Admin to manually update Lead status (New, In Review, Qualified, Nurturing, Converted, Lost) and record the status change timestamp and acting Admin user.
5. THE Platform SHALL support automated follow-up email sequences for Leads in the Nurturing status, sending pre-configured messages at defined intervals without manual Admin action.
6. WHEN a Lead is converted to an Order, THE Platform SHALL update the Lead status to Converted, link the Lead to the resulting Order record, and stop any active follow-up sequences for that Lead.
7. THE Admin CRM interface SHALL display a searchable, filterable list of all Leads with columns for buyer name, company, status, score, last activity, and assigned enquiries count.

---

### Requirement 7: Admin Dashboard — Quotation Engine

**User Story:** As an Admin, I want to generate versioned, PDF-exportable quotations from Lead data using configurable pricing rules, so that buyers receive accurate, professional pricing documents.

#### Acceptance Criteria

1. THE Platform SHALL generate a Quotation from a Lead record, pre-populating device lines with model, storage, Grade, unit price, and quantity drawn from current inventory data.
2. THE Quotation_Engine SHALL apply versioned pricing rules that support: base unit price, quantity-tier discounts (e.g., 5% off for 50+ units), and optional percentage adjustments, so that the calculated line totals and grand total reflect the applied rules.
3. WHEN an Admin saves a Quotation, THE Platform SHALL create a new version record preserving the previous version's pricing data, so that all historical versions remain retrievable.
4. THE Platform SHALL enforce approval limits: WHEN a Quotation total exceeds the configured threshold, THEN THE Platform SHALL require approval by a user with the Approver role before the Quotation can be sent to the Buyer.
5. WHEN a Quotation is approved and sent, THE Platform SHALL generate a PDF containing the Boadel logo, Quotation reference, version number, Buyer details, itemised device lines, applied pricing rules, grand total (NGN), validity period, and payment terms.
6. WHEN a Quotation's validity period expires, THE Platform SHALL update its status to Expired and notify the assigned Admin.
7. THE Platform SHALL allow a Buyer to accept a Quotation via a unique secure link, triggering automatic Order creation from the accepted Quotation data.

---

### Requirement 8: Admin Dashboard — Orders and Fulfilment

**User Story:** As an Admin, I want to manage confirmed orders from creation through dispatch, so that I have a complete record of every transaction and can coordinate fulfilment accurately.

#### Acceptance Criteria

1. WHEN an Order is created (from an accepted Quotation or manual Admin entry), THE Platform SHALL record: Order reference, Buyer, device lines with quantities and unit prices, order total (NGN), creation timestamp, and initial status (Pending Payment).
2. WHEN an Admin manually marks an Order as Paid, THE Platform SHALL record the payment amount, payment date, and acting Admin, then update Order status to Paid.
3. WHEN an Order is marked Paid, THE Platform SHALL reserve the ordered quantities in inventory so they cannot be allocated to a concurrent Order.
4. WHEN an Admin records a dispatch event, THE Platform SHALL update Order status to Dispatched, record the tracking reference and dispatch timestamp, and send a dispatch confirmation email to the Buyer.
5. THE Orders list in the Admin dashboard SHALL be filterable by status (Pending Payment, Paid, Dispatched, Complete, Cancelled) and searchable by Order reference or Buyer name.
6. WHEN an Order is cancelled, THE Platform SHALL release any reserved inventory quantities back to available stock and record the cancellation reason and acting Admin user.
7. WHERE an automated payment Webhook integration is configured in Settings, THE Platform SHALL verify the Webhook signature, match the payment to an Order by reference, and update Order status to Paid without requiring manual Admin action.

---

### Requirement 9: Autonomous Content Engine

**User Story:** As an Admin, I want the platform to automatically research, produce, review, correct, schedule, and publish blog articles, so that the knowledge centre grows with minimal manual effort and supports organic search acquisition.

#### Acceptance Criteria

1. THE Content_Engine SHALL run a weekly Topic discovery job that identifies candidate blog Topics by analysing a configured set of seed keywords, existing Article coverage gaps, and buyer intent signals, producing a scored candidate list.
2. THE Content_Engine SHALL score each candidate Topic on a scale of 0–25 using five equally-weighted criteria: business relevance, search intent alignment, evidence quality, originality relative to published Articles, and practical usefulness to wholesale buyers.
3. WHEN a Topic scores 15 or above AND is not a duplicate of a published or scheduled Article, THE Content_Engine SHALL promote it to a draft Article record in Supabase with status Draft.
4. THE Content_Engine SHALL generate article body content for each promoted draft, using the Topic score data, configured editorial guidelines, and seed keywords to produce a structured draft with title, sections, meta description, and estimated read time.
5. WHEN a generated draft Article is created, THE Platform SHALL run an automated quality review against 8 configurable checks (including minimum word count, presence of internal links, keyword density, meta description length, heading structure, factual plausibility flag, originality score, and readability grade).
6. WHEN an Article fails one or more quality checks, THE Content_Engine SHALL attempt automated correction and re-run the failed checks. IF correction is unsuccessful after one retry, THEN THE Platform SHALL set the Article status to Needs Review and surface it in the Admin Content Studio.
7. WHEN an Article passes all 8 quality checks, THE Content_Engine SHALL schedule it for publication according to the configured publishing cadence (minimum 2 days between publications), setting status to Scheduled.
8. WHEN a scheduled Article's publication time arrives, THE Platform SHALL set the Article status to Published, generate the public URL, update the blog listing, and update the sitemap.
9. THE Content_Engine SHALL run a monthly Article refresh job that identifies Published Articles older than 90 days with declining organic impressions and flags them for content update with status Needs Refresh.
10. THE Admin Content Studio SHALL display the full pipeline — Draft, Generating, Quality Review, Needs Review, Scheduled, Published, Needs Refresh — with article title, topic cluster, quality check score, status, and last updated timestamp.

---

### Requirement 10: Admin Dashboard — SEO Centre

**User Story:** As an Admin, I want a consolidated SEO view of organic search performance, topic coverage, and on-page health, so that I can direct the content strategy toward the highest-value search opportunities.

#### Acceptance Criteria

1. THE SEO_Centre SHALL display organic search performance data pulled from Google Search Console, including total impressions, clicks, average position, and click-through rate, filterable by date range.
2. THE SEO_Centre SHALL identify topic gaps — keywords with high impression count but no matching Published Article — and surface them as content opportunities.
3. THE Platform SHALL evaluate each Published Article against a set of configurable on-page SEO checks (including title tag length, meta description presence, H1 presence, internal link count, and image alt text coverage) and display a per-article health score.
4. WHEN an Article's SEO health score falls below the configured minimum threshold, THE Platform SHALL surface it in the SEO_Centre with the failing checks highlighted.
5. THE SEO_Centre SHALL generate and serve a valid XML sitemap at `/sitemap.xml` containing all public pages and Published Articles, updated within 10 minutes of any page or Article status change.

---

### Requirement 11: Google Measurement Integration

**User Story:** As an Admin, I want full Google measurement instrumentation on the public site, so that I can track acquisition, buyer behaviour, and conversion events accurately.

#### Acceptance Criteria

1. THE Platform SHALL load the Google Tag Manager container script on all public pages via a server-side rendered `<script>` tag in the Next.js root layout, gated behind Buyer cookie consent.
2. WHEN a Buyer submits a quote request form, THE Platform SHALL fire a `generate_lead` conversion event to both Google Analytics 4 and Google Ads via the configured GTM data layer push.
3. WHEN a Buyer views a product page or catalogue entry, THE Platform SHALL push a `view_item` event to the GTM data layer with item ID, model name, price, and category.
4. THE Platform SHALL push a `page_view` event to GA4 on every client-side navigation, using Next.js router events to capture virtual page views in the App Router.
5. WHEN a Buyer clicks a CTA that leads to the quote form, THE Platform SHALL push a `begin_checkout` event with the pre-selected device lines.
6. THE Platform SHALL send Google Search Console ownership verification metadata in the Next.js root layout `<head>`.

---

### Requirement 12: MCP Integration Layer

**User Story:** As an AI client or automation agent, I want to query and act on Platform data through a structured, permission-scoped API, so that I can power intelligent workflows without direct database access.

#### Acceptance Criteria

1. THE Platform SHALL expose a set of public read-only MCP tools that allow unauthenticated AI clients to list available device SKUs, retrieve device details by model, and fetch current stock levels.
2. THE Platform SHALL expose authenticated Buyer MCP tools that allow a verified Buyer session to submit an Enquiry, check Quotation status by reference, and confirm Order acceptance — requiring a valid Supabase session token.
3. THE Platform SHALL expose scoped Admin MCP actions that allow an authenticated Admin to update inventory quantities, change Lead status, trigger a content generation batch, and retrieve business analytics summaries — requiring a Supabase service-role or Admin-role token.
4. WHEN an MCP tool call is received, THE Platform SHALL validate the input against the tool's declared JSON schema and IF validation fails THEN return a structured error response with the failing field names.
5. THE Platform SHALL log all MCP tool invocations with timestamp, tool name, authenticated identity (or "anonymous"), input payload hash, and outcome, retaining logs for 90 days.
6. THE Platform SHALL enforce rate limits on public MCP tool calls of no more than 60 requests per minute per IP address, returning HTTP 429 when the limit is exceeded.

---

### Requirement 13: Automation Centre

**User Story:** As an Admin, I want a centralised interface to monitor, control, and configure all background workflows, so that I can maintain operational health without diving into infrastructure tooling.

#### Acceptance Criteria

1. THE Automation_Centre SHALL display a registry of all configured workflows with: workflow name, trigger type (scheduled / event-driven), current status (Running, Completed, Queued, Failed, Paused), last run timestamp, and last run duration.
2. WHEN a workflow execution fails, THE Platform SHALL update the workflow status to Failed, record the error message and stack trace, and surface the failure in the Automation_Centre dashboard with a Needs Attention indicator.
3. THE Platform SHALL allow an Admin to manually trigger any configured workflow from the Automation_Centre interface.
4. THE Platform SHALL provide an Emergency Stop control that pauses all running and scheduled workflows simultaneously, requiring a confirmation step before execution.
5. WHEN Emergency Stop is activated, THE Platform SHALL complete any in-flight atomic operations (e.g., inventory reservation writes) before halting, so that no inventory or financial record is left in a partial state.
6. THE Platform SHALL maintain an execution history log for each workflow, retaining the last 500 execution records per workflow with status, duration, trigger source, and any associated error.
7. THE Automation_Centre SHALL display a system health score as a percentage of successful workflow runs over the preceding 30 days.

---

### Requirement 14: Admin Authentication and Role-Based Access

**User Story:** As a business owner, I want role-based access control over the admin dashboard, so that staff can only access the functions relevant to their responsibilities.

#### Acceptance Criteria

1. THE Platform SHALL use Supabase Auth to authenticate Admin users, requiring email and password, and optionally enforcing multi-factor authentication for accounts with the Approver or Super Admin role.
2. THE Platform SHALL define three Admin roles: Viewer (read-only access to all Admin modules), Editor (read/write access to inventory, content, and CRM modules), and Super Admin (full access including settings, users, and automation controls).
3. WHEN an unauthenticated user attempts to access any route under `/admin`, THE Platform SHALL redirect them to the Admin login page and return them to the originally requested URL after successful authentication.
4. WHEN an authenticated Admin attempts an action outside their role's permitted scope, THE Platform SHALL return an authorisation error and log the attempt in the audit log.
5. THE Platform SHALL maintain an audit log recording: timestamp, Admin user, action type, affected resource type and ID, and before/after values for all Create, Update, and Delete operations across inventory, CRM, orders, and settings.

---

### Requirement 15: Settings and Business Configuration

**User Story:** As a Super Admin, I want to configure platform-wide business rules, pricing parameters, notification thresholds, and integration credentials, so that the platform can be adapted without code changes.

#### Acceptance Criteria

1. THE Platform SHALL provide a Settings interface that allows a Super Admin to configure: low-stock threshold per SKU, Quotation approval limit (NGN), Quotation validity period (days), email sender identity, content publishing cadence, and optionally a payment provider Webhook secret for automated payment matching.
2. WHEN a Settings value is changed, THE Platform SHALL record the previous value, new value, acting Admin, and timestamp in the audit log.
3. THE Platform SHALL allow a Super Admin to manage Admin user accounts: create, deactivate, and change role assignments, with all changes reflected immediately in session validation.
4. WHERE multi-factor authentication is enabled for a role, THE Platform SHALL enforce MFA enrolment for all existing accounts of that role within 7 days of the setting being activated.
5. THE Platform SHALL store all integration credentials (payment Webhook secrets, Google Search Console API keys, GTM container IDs) as encrypted Supabase secrets, never returning raw values in API responses.

---

### Requirement 16: Analytics Dashboard

**User Story:** As an Admin, I want a consolidated analytics view of commercial performance across acquisition, engagement, and conversion, so that I can make data-informed decisions about inventory, pricing, and content.

#### Acceptance Criteria

1. THE Analytics dashboard SHALL display the following key metrics for a configurable date range: total Enquiries received, Enquiry-to-Quotation conversion rate, Quotation-to-Order conversion rate, total Order value (NGN), average order size (units), and total Published Articles.
2. THE Platform SHALL surface a channel attribution breakdown showing the proportion of Enquiries arriving via organic search, direct, referral, and paid channels, sourced from GA4 data.
3. THE Analytics dashboard SHALL display a time-series chart of daily Enquiry volume for the selected date range.
4. THE Platform SHALL display content performance metrics per Article: organic impressions, clicks, and average position, sourced from Google Search Console, alongside Article status and publication date.
5. WHEN the Analytics dashboard data is more than 24 hours stale, THE Platform SHALL display a staleness indicator and provide a manual refresh action.
