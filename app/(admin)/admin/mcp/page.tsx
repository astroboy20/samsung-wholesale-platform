import MCPRegistry from '@/components/admin/MCPRegistry'

/**
 * MCP integrations page — Server Component.
 * Renders the MCPRegistry client component which displays recent
 * mcp_tool_logs rows and rate-limit hit counts.
 * Requirements: 12.5
 */
export default async function McpPage() {
  return <MCPRegistry />
}
