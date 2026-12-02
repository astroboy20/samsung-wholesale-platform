import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { createServerClient, createAnonServerClient } from '@/lib/supabase/server'
import { requirePermission } from '@/lib/admin-auth'

/**
 * GET  /api/settings  — Return all platform settings; mask secret fields.
 * PATCH /api/settings — Update a single setting by key; write audit log.
 *
 * Requirements: 15.1, 15.2, 32 (credentials never exposed in responses)
 */

// ---------------------------------------------------------------------------
// Secret field keys — values are masked in GET responses
// ---------------------------------------------------------------------------

const SECRET_KEYS = new Set([
  'payment_webhook_secret',
  'gsc_api_key',
  'resend_api_key',
  'openai_api_key',
  'anthropic_api_key',
])

const MASK = '••••••••'

// ---------------------------------------------------------------------------
// Zod schemas
// ---------------------------------------------------------------------------

/**
 * A PATCH body updates exactly one setting by key.
 * The value is supplied as one of value_text / value_int / value_bool
 * matching the type of the existing setting row.
 */
const patchBodySchema = z
  .object({
    key: z.string().min(1, 'key is required'),
    value_text: z.string().optional(),
    value_int: z.number().int().optional(),
    value_bool: z.boolean().optional(),
  })
  .refine(
    (data) =>
      data.value_text !== undefined ||
      data.value_int !== undefined ||
      data.value_bool !== undefined,
    { message: 'At least one of value_text, value_int, or value_bool must be supplied' }
  )

// ---------------------------------------------------------------------------
// Helper — mask a single setting row
// ---------------------------------------------------------------------------

function maskSetting(row: Record<string, unknown>): Record<string, unknown> {
  if (SECRET_KEYS.has(row.key as string)) {
    return {
      ...row,
      value_text: row.value_text != null ? MASK : null,
    }
  }
  return row
}

// ---------------------------------------------------------------------------
// GET /api/settings
// ---------------------------------------------------------------------------

export async function GET(request: NextRequest) {
  const denied = await requirePermission('settings:read')(request)
  if (denied) return denied

  const supabase = createServerClient()

  const { data: settings, error } = await supabase
    .from('settings')
    .select('*')
    .order('key', { ascending: true })

  if (error) {
    console.error('[GET /api/settings] Supabase error:', error.message)
    return NextResponse.json({ error: 'Failed to fetch settings' }, { status: 500 })
  }

  // Mask secret fields — raw values must never be returned to any client.
  // Property 32: Credentials Not Exposed in API Responses
  const masked = (settings ?? []).map(maskSetting)

  return NextResponse.json({ settings: masked })
}

// ---------------------------------------------------------------------------
// PATCH /api/settings
// ---------------------------------------------------------------------------

export async function PATCH(request: NextRequest) {
  const denied = await requirePermission('settings:write')(request)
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

  const { key, value_text, value_int, value_bool } = parsed.data
  const supabase = createServerClient()

  // Resolve admin user for audit log
  let adminId: string | null = null
  try {
    const anonClient = await createAnonServerClient()
    const {
      data: { user },
    } = await anonClient.auth.getUser()
    if (user) {
      const { data: adminUser } = await supabase
        .from('admin_users')
        .select('id')
        .eq('auth_id', user.id)
        .single()
      if (adminUser) adminId = adminUser.id
    }
  } catch {
    // Non-blocking — audit log will record null admin_id
  }

  // Fetch the existing setting to capture before_value and validate key exists
  const { data: existing, error: fetchError } = await supabase
    .from('settings')
    .select('*')
    .eq('key', key)
    .single()

  if (fetchError || !existing) {
    return NextResponse.json(
      { error: `Setting key '${key}' not found` },
      { status: 404 }
    )
  }

  const beforeValue = maskSetting({ ...existing })

  // Build the update payload — only supply the matching value column
  const updatePayload: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
    updated_by: adminId,
  }

  if (value_text !== undefined) updatePayload.value_text = value_text
  if (value_int !== undefined) updatePayload.value_int = value_int
  if (value_bool !== undefined) updatePayload.value_bool = value_bool

  const { data: updated, error: updateError } = await supabase
    .from('settings')
    .update(updatePayload)
    .eq('key', key)
    .select('*')
    .single()

  if (updateError || !updated) {
    console.error('[PATCH /api/settings] Update error:', updateError?.message)
    return NextResponse.json({ error: 'Failed to update setting' }, { status: 500 })
  }

  const afterValue = maskSetting({ ...updated })

  // Write audit log — record before/after (secrets remain masked)
  try {
    const ip =
      request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ??
      request.headers.get('x-real-ip') ??
      null

    await supabase.from('audit_logs').insert({
      admin_id: adminId,
      action_type: 'update',
      resource_type: 'setting',
      resource_id: updated.id,
      before_value: beforeValue,
      after_value: afterValue,
      ip_address: ip,
    })
  } catch {
    // Audit log failure must not block the response
  }

  return NextResponse.json({ setting: afterValue })
}
