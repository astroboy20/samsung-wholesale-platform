-- =============================================================================
-- Migration 017: Register monthly MCP tool logs cleanup workflow
-- =============================================================================

-- 1. Register the workflow record (matches pattern of migrations 008–015)
INSERT INTO workflows (name, trigger_type, category, cron_expression, status, is_paused)
VALUES (
  'mcp-logs-cleanup',
  'scheduled',
  'maintenance',
  '0 3 1 * *',
  'Active',
  false
)
ON CONFLICT (name) DO UPDATE
  SET
    trigger_type    = excluded.trigger_type,
    category        = excluded.category,
    cron_expression = excluded.cron_expression,
    status          = excluded.status;

-- 2. Create the SQL function that performs the cleanup.
--    Called by the Edge Function / scheduled job runner when this workflow fires.
CREATE OR REPLACE FUNCTION cleanup_mcp_tool_logs()
RETURNS void LANGUAGE sql SECURITY DEFINER AS $$
  DELETE FROM mcp_tool_logs
  WHERE invoked_at < NOW() - INTERVAL '90 days';
$$;
