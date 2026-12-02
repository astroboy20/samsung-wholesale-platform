import { NextRequest, NextResponse } from 'next/server'
import { createServerClient, createAnonServerClient } from '@/lib/supabase/server'

// ---------------------------------------------------------------------------
// Role definitions
// ---------------------------------------------------------------------------

/** All four admin roles in ascending privilege order. */
export type AdminRole = 'Viewer' | 'Editor' | 'Approver' | 'Super Admin'

/** All permission strings used across Route Handlers and RLS checks. */
export type Permission =
  // Inventory
  | 'inventory:read'
  | 'inventory:write'
  | 'inventory:delete'
  // Batches
  | 'batches:read'
  | 'batches:write'
  // CRM / Leads
  | 'leads:read'
  | 'leads:write'
  // Enquiries
  | 'enquiries:read'
  | 'enquiries:write'
  // Quotations
  | 'quotations:read'
  | 'quotations:write'
  | 'quotations:approve'
  // Orders
  | 'orders:read'
  | 'orders:write'
  // Payments
  | 'payments:read'
  | 'payments:write'
  // Dispatch
  | 'dispatch:read'
  | 'dispatch:write'
  // Content
  | 'content:read'
  | 'content:write'
  // Topics
  | 'topics:read'
  // SEO / Analytics
  | 'analytics:read'
  // Automation / Workflows
  | 'workflows:read'
  | 'workflows:write'
  | 'workflows:emergency_stop'
  // Settings
  | 'settings:read'
  | 'settings:write'
  // Admin user management
  | 'admin_users:read'
  | 'admin_users:write'
  // Audit logs
  | 'audit_logs:read'
  // MCP logs
  | 'mcp_logs:read'

// ---------------------------------------------------------------------------
// ROLE_PERMISSIONS map
// ---------------------------------------------------------------------------

/**
 * Authoritative map of which permissions each role holds.
 * Requirements: 14.2, 14.4
 *
 * Role hierarchy (additive):
 *   Viewer        — read-only across all modules
 *   Editor        — Viewer + write access to core business modules
 *   Approver      — Editor + quotation approval
 *   Super Admin   — full access including settings, users, automation controls
 */
export const ROLE_PERMISSIONS: Record<AdminRole, Set<Permission>> = {
  Viewer: new Set<Permission>([
    'inventory:read',
    'batches:read',
    'leads:read',
    'enquiries:read',
    'quotations:read',
    'orders:read',
    'payments:read',
    'dispatch:read',
    'content:read',
    'topics:read',
    'analytics:read',
    'workflows:read',
    'settings:read',
    'admin_users:read',
    'audit_logs:read',
    'mcp_logs:read',
  ]),

  Editor: new Set<Permission>([
    // Inherits all Viewer permissions
    'inventory:read',
    'inventory:write',
    'batches:read',
    'batches:write',
    'leads:read',
    'leads:write',
    'enquiries:read',
    'enquiries:write',
    'quotations:read',
    'quotations:write',
    'orders:read',
    'orders:write',
    'payments:read',
    'payments:write',
    'dispatch:read',
    'dispatch:write',
    'content:read',
    'content:write',
    'topics:read',
    'analytics:read',
    'workflows:read',
    // Settings and admin users: read-only for Editor
    'settings:read',
    'admin_users:read',
    'audit_logs:read',
    'mcp_logs:read',
  ]),

  Approver: new Set<Permission>([
    // Inherits all Editor permissions
    'inventory:read',
    'inventory:write',
    'batches:read',
    'batches:write',
    'leads:read',
    'leads:write',
    'enquiries:read',
    'enquiries:write',
    'quotations:read',
    'quotations:write',
    'quotations:approve',   // Approver-only permission
    'orders:read',
    'orders:write',
    'payments:read',
    'payments:write',
    'dispatch:read',
    'dispatch:write',
    'content:read',
    'content:write',
    'topics:read',
    'analytics:read',
    'workflows:read',
    'settings:read',
    'admin_users:read',
    'audit_logs:read',
    'mcp_logs:read',
  ]),

  'Super Admin': new Set<Permission>([
    // Full access to every permission
    'inventory:read',
    'inventory:write',
    'inventory:delete',
    'batches:read',
    'batches:write',
    'leads:read',
    'leads:write',
    'enquiries:read',
    'enquiries:write',
    'quotations:read',
    'quotations:write',
    'quotations:approve',
    'orders:read',
    'orders:write',
    'payments:read',
    'payments:write',
    'dispatch:read',
    'dispatch:write',
    'content:read',
    'content:write',
    'topics:read',
    'analytics:read',
    'workflows:read',
    'workflows:write',
    'workflows:emergency_stop',
    'settings:read',
    'settings:write',
    'admin_users:read',
    'admin_users:write',
    'audit_logs:read',
    'mcp_logs:read',
  ]),
}

// ---------------------------------------------------------------------------
// checkPermission
// ---------------------------------------------------------------------------

/**
 * Returns true if the given role holds the requested permission.
 *
 * @example
 *   checkPermission('Editor', 'quotations:approve') // false
 *   checkPermission('Approver', 'quotations:approve') // true
 *
 * Requirements: 14.2, 14.4
 */
export function checkPermission(role: AdminRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role]?.has(permission) ?? false
}

// ---------------------------------------------------------------------------
// requirePermission middleware factory
// ---------------------------------------------------------------------------

/**
 * Middleware factory for Next.js Route Handlers.
 *
 * Returns a function that:
 *   1. Reads the current Supabase Auth session from the request cookies.
 *   2. Looks up the authenticated user's admin_users row to get their role.
 *   3. Checks whether the role holds the required permission via checkPermission().
 *   4. If the check passes, returns null so the Route Handler can proceed.
 *   5. If the check fails, writes a row to audit_logs and returns a
 *      NextResponse with HTTP 403.
 *
 * Usage in a Route Handler:
 *   ```ts
 *   const denied = await requirePermission('inventory:write')(request)
 *   if (denied) return denied
 *   ```
 *
 * Requirements: 14.4, 14.5
 */
export function requirePermission(permission: Permission) {
  return async (request: NextRequest): Promise<NextResponse | null> => {
    const anonClient = await createAnonServerClient()
    const serviceClient = createServerClient()

    // Resolve the authenticated user via the anon client (reads session cookie).
    const {
      data: { user },
      error: authError,
    } = await anonClient.auth.getUser()

    if (authError || !user) {
      return NextResponse.json(
        { error: 'Unauthenticated', message: 'A valid admin session is required.' },
        { status: 401 }
      )
    }

    // Look up the admin_users record via the service client (bypasses RLS).
    const { data: adminUser } = await serviceClient
      .from('admin_users')
      .select('id, role')
      .eq('auth_id', user.id)
      .eq('is_active', true)
      .single()

    if (!adminUser) {
      return NextResponse.json(
        { error: 'Forbidden', message: 'Your account does not have admin access.' },
        { status: 403 }
      )
    }

    const role = adminUser.role as AdminRole

    if (!checkPermission(role, permission)) {
      // Write a denial record to audit_logs (best-effort; non-blocking).
      const ip =
        request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ??
        request.headers.get('x-real-ip') ??
        null

      await serviceClient.from('audit_logs').insert({
        admin_id: adminUser.id,
        action_type: 'auth',
        resource_type: 'permission_check',
        resource_id: null,
        before_value: null,
        after_value: { permission, outcome: 'denied', role },
        ip_address: ip,
      })

      return NextResponse.json(
        {
          error: 'Forbidden',
          message: `Your role (${role}) does not have the '${permission}' permission.`,
        },
        { status: 403 }
      )
    }

    // Permission granted — let the Route Handler continue.
    return null
  }
}
