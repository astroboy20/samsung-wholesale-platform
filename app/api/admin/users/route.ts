import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { createServerClient, createAnonServerClient } from '@/lib/supabase/server'
import { requirePermission, type AdminRole } from '@/lib/admin-auth'

/**
 * GET   /api/admin/users  — List all admin users.
 * POST  /api/admin/users  — Create a Supabase Auth account + admin_users row.
 * PATCH /api/admin/users  — Update role or is_active; invalidate session if deactivated.
 *
 * Requirements: 15.3
 */

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const ADMIN_ROLES: AdminRole[] = ['Viewer', 'Editor', 'Approver', 'Super Admin']

// ---------------------------------------------------------------------------
// Zod schemas
// ---------------------------------------------------------------------------

const getQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  search: z.string().optional(),
  role: z.enum(['Viewer', 'Editor', 'Approver', 'Super Admin']).optional(),
  is_active: z
    .string()
    .transform((v) => v === 'true')
    .optional(),
})

const postBodySchema = z.object({
  full_name: z.string().min(1, 'full_name is required'),
  email: z
    .string()
    .email('email must be a valid email address')
    .min(1, 'email is required'),
  role: z.enum(['Viewer', 'Editor', 'Approver', 'Super Admin']),
  /**
   * Temporary password for the new account.
   * The invited user should be prompted to change it on first login.
   * If not supplied, a random one is generated and the user will need to
   * reset via the "Forgot password" flow.
   */
  temporary_password: z.string().min(8).optional(),
})

const patchBodySchema = z.object({
  id: z.string().uuid('id must be a valid UUID'),
  role: z.enum(['Viewer', 'Editor', 'Approver', 'Super Admin']).optional(),
  is_active: z.boolean().optional(),
}).refine(
  (data) => data.role !== undefined || data.is_active !== undefined,
  { message: 'At least one of role or is_active must be supplied' }
)

// ---------------------------------------------------------------------------
// Helper — resolve requesting admin user
// ---------------------------------------------------------------------------

async function resolveAdminUser(request: NextRequest) {
  try {
    const anonClient = await createAnonServerClient()
    const {
      data: { user },
    } = await anonClient.auth.getUser()
    if (!user) return null

    const supabase = createServerClient()
    const { data } = await supabase
      .from('admin_users')
      .select('id, role')
      .eq('auth_id', user.id)
      .eq('is_active', true)
      .single()
    return data ?? null
  } catch {
    return null
  }
}

// ---------------------------------------------------------------------------
// GET /api/admin/users
// ---------------------------------------------------------------------------

export async function GET(request: NextRequest) {
  const denied = await requirePermission('admin_users:read')(request)
  if (denied) return denied

  const { searchParams } = request.nextUrl
  const rawParams = {
    page: searchParams.get('page') ?? undefined,
    limit: searchParams.get('limit') ?? undefined,
    search: searchParams.get('search') ?? undefined,
    role: searchParams.get('role') ?? undefined,
    is_active: searchParams.get('is_active') ?? undefined,
  }

  const parsed = getQuerySchema.safeParse(rawParams)
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Validation failed', fields: parsed.error.flatten().fieldErrors },
      { status: 422 }
    )
  }

  const { page, limit, search, role, is_active } = parsed.data
  const offset = (page - 1) * limit
  const supabase = createServerClient()

  let query = supabase
    .from('admin_users')
    .select('id, full_name, email, role, is_active, mfa_enrolled, created_at, updated_at', {
      count: 'exact',
    })

  if (search) {
    query = query.or(
      `full_name.ilike.%${search}%,email.ilike.%${search}%`
    )
  }
  if (role) {
    query = query.eq('role', role)
  }
  if (is_active !== undefined) {
    query = query.eq('is_active', is_active)
  }

  query = query
    .order('created_at', { ascending: false })
    .range(offset, offset + limit - 1)

  const { data: users, error, count } = await query

  if (error) {
    console.error('[GET /api/admin/users] Supabase error:', error.message)
    return NextResponse.json({ error: 'Failed to fetch admin users' }, { status: 500 })
  }

  return NextResponse.json({
    users: users ?? [],
    total: count ?? 0,
    page,
    limit,
  })
}

// ---------------------------------------------------------------------------
// POST /api/admin/users
// ---------------------------------------------------------------------------

export async function POST(request: NextRequest) {
  const denied = await requirePermission('admin_users:write')(request)
  if (denied) return denied

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const parsed = postBodySchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Validation failed', fields: parsed.error.flatten().fieldErrors },
      { status: 422 }
    )
  }

  const { full_name, email, role, temporary_password } = parsed.data
  const supabase = createServerClient()

  // Resolve requesting admin for audit log
  const requestingAdmin = await resolveAdminUser(request)

  // Check for duplicate email in admin_users
  const { data: existingUser } = await supabase
    .from('admin_users')
    .select('id')
    .eq('email', email.toLowerCase())
    .single()

  if (existingUser) {
    return NextResponse.json(
      { error: 'An admin user with this email already exists' },
      { status: 409 }
    )
  }

  // Generate a temporary password if not provided
  const password =
    temporary_password ??
    // 16-char random password: upper + lower + digit + symbol
    Array.from(crypto.getRandomValues(new Uint8Array(16)))
      .map((b) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$'[b % 64])
      .join('')

  // Create Supabase Auth account via admin API (service role)
  const { data: authData, error: authError } =
    await supabase.auth.admin.createUser({
      email,
      password,
      email_confirm: true, // Auto-confirm so they can log in immediately
      user_metadata: { full_name },
    })

  if (authError || !authData.user) {
    console.error('[POST /api/admin/users] Auth createUser error:', authError?.message)
    // Surface specific errors (e.g. duplicate auth account) to the caller
    return NextResponse.json(
      { error: authError?.message ?? 'Failed to create auth account' },
      { status: 500 }
    )
  }

  const authUserId = authData.user.id

  // Insert admin_users row
  const { data: adminUser, error: insertError } = await supabase
    .from('admin_users')
    .insert({
      auth_id: authUserId,
      full_name,
      email: email.toLowerCase(),
      role,
      is_active: true,
      mfa_enrolled: false,
    })
    .select('id, full_name, email, role, is_active, mfa_enrolled, created_at')
    .single()

  if (insertError || !adminUser) {
    console.error('[POST /api/admin/users] Insert error:', insertError?.message)
    // Best-effort: clean up the orphaned auth account
    await supabase.auth.admin.deleteUser(authUserId).catch(() => {})
    return NextResponse.json({ error: 'Failed to create admin user record' }, { status: 500 })
  }

  // Write audit log
  try {
    const ip =
      request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ??
      request.headers.get('x-real-ip') ??
      null

    await supabase.from('audit_logs').insert({
      admin_id: requestingAdmin?.id ?? null,
      action_type: 'create',
      resource_type: 'admin_user',
      resource_id: adminUser.id,
      before_value: null,
      after_value: { full_name, email, role, is_active: true },
      ip_address: ip,
    })
  } catch {
    // Non-blocking
  }

  // Send invite email via Supabase Auth's built-in invite (magic link / password reset)
  // This notifies the user they have an account without exposing the temp password.
  try {
    await supabase.auth.admin.inviteUserByEmail(email, {
      data: { full_name, role },
    })
  } catch {
    // Invite email failure should not block the user creation response
    console.warn('[POST /api/admin/users] Invite email failed for:', email)
  }

  return NextResponse.json(
    {
      user: adminUser,
      // Return the temporary password ONLY if it was auto-generated and no invite email
      // was sent — in production this should be communicated through a separate secure channel.
      // We omit it in the response to reduce exposure; callers should rely on the invite flow.
    },
    { status: 201 }
  )
}

// ---------------------------------------------------------------------------
// PATCH /api/admin/users
// ---------------------------------------------------------------------------

export async function PATCH(request: NextRequest) {
  const denied = await requirePermission('admin_users:write')(request)
  if (denied) return denied

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const parsed = patchBodySchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Validation failed', fields: parsed.error.flatten().fieldErrors },
      { status: 422 }
    )
  }

  const { id, role, is_active } = parsed.data
  const supabase = createServerClient()

  const requestingAdmin = await resolveAdminUser(request)

  // Fetch existing record for before_value and auth_id
  const { data: existing, error: fetchError } = await supabase
    .from('admin_users')
    .select('id, auth_id, full_name, email, role, is_active, mfa_enrolled')
    .eq('id', id)
    .single()

  if (fetchError || !existing) {
    return NextResponse.json({ error: 'Admin user not found' }, { status: 404 })
  }

  // Guard: prevent a Super Admin from deactivating themselves
  if (
    requestingAdmin?.id === id &&
    is_active === false
  ) {
    return NextResponse.json(
      { error: 'You cannot deactivate your own account' },
      { status: 422 }
    )
  }

  // Build update payload
  const updatePayload: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
  }
  if (role !== undefined) updatePayload.role = role
  if (is_active !== undefined) updatePayload.is_active = is_active

  const { data: updated, error: updateError } = await supabase
    .from('admin_users')
    .update(updatePayload)
    .eq('id', id)
    .select('id, full_name, email, role, is_active, mfa_enrolled, updated_at')
    .single()

  if (updateError || !updated) {
    console.error('[PATCH /api/admin/users] Update error:', updateError?.message)
    return NextResponse.json({ error: 'Failed to update admin user' }, { status: 500 })
  }

  // If the account has been deactivated, invalidate all existing sessions
  // by signing the user out of all devices via the admin API.
  if (is_active === false && existing.auth_id) {
    try {
      await supabase.auth.admin.signOut(existing.auth_id, 'global')
    } catch (signOutErr) {
      console.warn(
        '[PATCH /api/admin/users] Session invalidation failed for auth_id:',
        existing.auth_id,
        signOutErr
      )
      // Non-fatal — the is_active flag is already false so the layout guard
      // will redirect on next request even if the cookie persists briefly.
    }
  }

  // Write audit log
  try {
    const ip =
      request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ??
      request.headers.get('x-real-ip') ??
      null

    await supabase.from('audit_logs').insert({
      admin_id: requestingAdmin?.id ?? null,
      action_type: 'update',
      resource_type: 'admin_user',
      resource_id: id,
      before_value: {
        role: existing.role,
        is_active: existing.is_active,
      },
      after_value: {
        role: updated.role,
        is_active: updated.is_active,
      },
      ip_address: ip,
    })
  } catch {
    // Non-blocking
  }

  return NextResponse.json({ user: updated })
}

// ---------------------------------------------------------------------------
// Expose ADMIN_ROLES for use in UI components
// ---------------------------------------------------------------------------
export { ADMIN_ROLES }
