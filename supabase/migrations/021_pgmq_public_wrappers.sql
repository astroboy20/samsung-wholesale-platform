-- Migration 021: Public RPC wrappers for pgmq v1.x
--
-- pgmq v1.x moved all functions into the pgmq schema.
-- Edge functions and Next.js routes call supabase.rpc('pgmq_read', ...)
-- which requires public-schema wrappers. These are thin pass-throughs.

-- pgmq_send: enqueue a single message
CREATE OR REPLACE FUNCTION public.pgmq_send(queue_name text, msg jsonb)
RETURNS bigint
LANGUAGE sql
SECURITY DEFINER
AS $$
  SELECT pgmq.send(queue_name, msg);
$$;

-- pgmq_read: dequeue up to qty messages (with visibility timeout vt seconds)
CREATE OR REPLACE FUNCTION public.pgmq_read(queue_name text, vt integer, qty integer)
RETURNS SETOF jsonb
LANGUAGE sql
SECURITY DEFINER
AS $$
  SELECT to_jsonb(m) FROM pgmq.read(queue_name, vt, qty) m;
$$;

-- pgmq_delete: acknowledge and delete a single message by msg_id
CREATE OR REPLACE FUNCTION public.pgmq_delete(queue_name text, msg_id bigint)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
AS $$
  SELECT pgmq.delete(queue_name, msg_id);
$$;
