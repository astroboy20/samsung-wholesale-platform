-- Migration 020: Enable pgmq extension and create queues
--
-- pgmq (Postgres Message Queue) is used by event-driven edge functions:
--   enquiry-confirmation  → queues: enquiry-confirmation, contact-confirmation
--   dispatch-emailer      → queue:  dispatch-emailer
--   follow-up-emailer     → queue:  follow-up-emailer
--   lead-score            → queue:  lead-score
--
-- The extension must be created before the queues.

CREATE EXTENSION IF NOT EXISTS pgmq;

-- Create all queues used by edge functions.
-- pgmq.create() is idempotent — safe to run multiple times.
SELECT pgmq.create('enquiry-confirmation');
SELECT pgmq.create('contact-confirmation');
SELECT pgmq.create('dispatch-emailer');
SELECT pgmq.create('follow-up-emailer');
SELECT pgmq.create('lead-score');
