-- Migration 006: Grant service_role full access to all tables.
-- Required because Supabase's service_role key bypasses RLS but still needs
-- table-level GRANT privileges when tables are created in the public schema.

GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;
GRANT ALL ON ALL ROUTINES IN SCHEMA public TO service_role;
