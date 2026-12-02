'use client'

/**
 * SettingsPanel
 *
 * Four-tab admin settings interface:
 *   General       — core business settings (thresholds, validity periods, cadence)
 *   Integrations  — masked inputs for secret credentials (GTM, GSC, webhooks)
 *   Users & Perms — admin user list with role dropdowns and deactivate controls
 *   Audit Log     — paginated, searchable audit trail
 *
 * Requirements: 15.1 – 15.4
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Settings,
  Users,
  Link,
  ClipboardList,
  Eye,
  EyeOff,
  Save,
  Plus,
  ChevronLeft,
  ChevronRight,
  Search,
  UserCheck,
  UserX,
  X,
  RefreshCw,
} from 'lucide-react'
import { toast } from 'sonner'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type AdminRole = 'Viewer' | 'Editor' | 'Approver' | 'Super Admin'

interface Setting {
  id: string
  key: string
  value_text: string | null
  value_int: number | null
  value_bool: boolean | null
  description: string | null
  updated_at: string
}

interface AdminUser {
  id: string
  full_name: string
  email: string
  role: AdminRole
  is_active: boolean
  mfa_enrolled: boolean
  created_at: string
  updated_at: string
}

interface AuditLog {
  id: string
  admin_id: string | null
  action_type: 'create' | 'update' | 'delete' | 'auth'
  resource_type: string
  resource_id: string | null
  before_value: Record<string, unknown> | null
  after_value: Record<string, unknown> | null
  ip_address: string | null
  created_at: string
}

type TabId = 'general' | 'integrations' | 'users' | 'audit'

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const ADMIN_ROLES: AdminRole[] = ['Viewer', 'Editor', 'Approver', 'Super Admin']

const MASK = '••••••••'

/** Keys that display a password-style masked input in the Integrations tab */
const SECRET_SETTING_KEYS = new Set([
  'payment_webhook_secret',
  'gsc_api_key',
  'resend_api_key',
  'openai_api_key',
  'anthropic_api_key',
])

/** Keys shown in the General tab */
const GENERAL_SETTING_KEYS = [
  'low_stock_threshold',
  'quotation_approval_limit_ngn',
  'quotation_validity_days',
  'email_sender_name',
  'email_sender_address',
  'content_publish_cadence_days',
]

/** Keys shown in the Integrations tab */
const INTEGRATION_SETTING_KEYS = [
  'gtm_container_id',
  'gsc_site_url',
  'payment_webhook_secret',
  'gsc_api_key',
]

const FRIENDLY_LABELS: Record<string, string> = {
  low_stock_threshold: 'Low Stock Threshold',
  quotation_approval_limit_ngn: 'Quotation Approval Limit (NGN)',
  quotation_validity_days: 'Quotation Validity (days)',
  email_sender_name: 'Email Sender Name',
  email_sender_address: 'Email Sender Address',
  content_publish_cadence_days: 'Content Publish Cadence (days)',
  gtm_container_id: 'GTM Container ID',
  gsc_site_url: 'Google Search Console Site URL',
  payment_webhook_secret: 'Payment Webhook Secret',
  gsc_api_key: 'GSC API Key',
}

const ACTION_COLOR: Record<AuditLog['action_type'], string> = {
  create: '#22c55e',
  update: '#f59e0b',
  delete: '#ef4444',
  auth: '#3b82f6',
}

const PAGE_SIZE = 20

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function formatDate(iso: string | null): string {
  if (!iso) return '—'
  try {
    return new Date(iso).toLocaleString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return iso
  }
}

function roleBadgeColor(role: AdminRole): string {
  const map: Record<AdminRole, string> = {
    Viewer: '#8b95a4',
    Editor: '#3b82f6',
    Approver: '#8b5cf6',
    'Super Admin': '#f59e0b',
  }
  return map[role] ?? '#8b95a4'
}

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

function RoleBadge({ role }: { role: AdminRole }) {
  const color = roleBadgeColor(role)
  return (
    <em
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        fontSize: 9,
        fontStyle: 'normal',
        fontWeight: 600,
        color,
        background: `${color}18`,
        borderRadius: 4,
        padding: '2px 7px',
        whiteSpace: 'nowrap',
      }}
    >
      {role}
    </em>
  )
}

function StatusBadge({ active }: { active: boolean }) {
  const color = active ? '#22c55e' : '#ef4444'
  return (
    <em
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 4,
        fontSize: 9,
        fontStyle: 'normal',
        fontWeight: 600,
        color,
        background: `${color}18`,
        borderRadius: 4,
        padding: '2px 7px',
        whiteSpace: 'nowrap',
      }}
    >
      <i
        style={{
          display: 'inline-block',
          width: 5,
          height: 5,
          borderRadius: '50%',
          background: color,
          flexShrink: 0,
        }}
      />
      {active ? 'Active' : 'Inactive'}
    </em>
  )
}

// ---------------------------------------------------------------------------
// Invite User Modal
// ---------------------------------------------------------------------------

interface InviteModalProps {
  onClose: () => void
  onInvited: () => void
}

function InviteModal({ onClose, onInvited }: InviteModalProps) {
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<AdminRole>('Viewer')
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit() {
    if (!fullName.trim()) { toast.error('Full name is required'); return }
    if (!email.trim()) { toast.error('Email is required'); return }

    setSubmitting(true)
    try {
      const res = await fetch('/api/admin/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ full_name: fullName, email, role }),
      })
      const data = await res.json()
      if (!res.ok) {
        toast.error((data as { error?: string }).error ?? 'Failed to invite user')
        return
      }
      toast.success(`Invitation sent to ${email}`)
      onInvited()
    } catch {
      toast.error('Network error — please try again')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0,0,0,0.45)',
        zIndex: 1000,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
      onClick={onClose}
    >
      <div
        style={{
          background: '#fff',
          borderRadius: 8,
          padding: 24,
          minWidth: 360,
          maxWidth: 440,
          boxShadow: '0 8px 32px rgba(0,0,0,0.18)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 20 }}>
          <span style={{ fontWeight: 700, fontSize: 13, color: '#1a2332' }}>
            Invite Admin User
          </span>
          <button
            type="button"
            onClick={onClose}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#8994a2', padding: 0 }}
          >
            <X size={16} />
          </button>
        </div>

        {/* Fields */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 10 }}>
            <span style={{ color: '#4b5563', fontWeight: 600 }}>
              Full Name <span style={{ color: '#ef4444' }}>*</span>
            </span>
            <input
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="e.g. Jane Doe"
              style={{ border: '1px solid #e2e8f0', borderRadius: 4, padding: '6px 8px', fontSize: 11, outline: 'none' }}
            />
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 10 }}>
            <span style={{ color: '#4b5563', fontWeight: 600 }}>
              Work Email <span style={{ color: '#ef4444' }}>*</span>
            </span>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="jane@example.com"
              style={{ border: '1px solid #e2e8f0', borderRadius: 4, padding: '6px 8px', fontSize: 11, outline: 'none' }}
            />
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 10 }}>
            <span style={{ color: '#4b5563', fontWeight: 600 }}>Role</span>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as AdminRole)}
              style={{ border: '1px solid #e2e8f0', borderRadius: 4, padding: '6px 8px', fontSize: 11, background: '#fff' }}
            >
              {ADMIN_ROLES.map((r) => (
                <option key={r} value={r}>{r}</option>
              ))}
            </select>
          </label>
        </div>

        {/* Footer */}
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 20 }}>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            style={{ padding: '6px 14px', borderRadius: 4, border: '1px solid #e2e8f0', background: '#f9fafb', fontSize: 10, cursor: 'pointer', fontWeight: 600, color: '#4b5563' }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={submitting}
            style={{ padding: '6px 14px', borderRadius: 4, border: 'none', background: '#1a2332', color: '#fff', fontSize: 10, cursor: submitting ? 'not-allowed' : 'pointer', fontWeight: 600, opacity: submitting ? 0.7 : 1 }}
          >
            {submitting ? 'Sending…' : 'Send Invite'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// General Tab
// ---------------------------------------------------------------------------

interface GeneralTabProps {
  settings: Setting[]
  onSaved: () => void
}

function GeneralTab({ settings, onSaved }: GeneralTabProps) {
  // Build a local edit map from initial settings
  const [edits, setEdits] = useState<Record<string, string>>(() => {
    const map: Record<string, string> = {}
    for (const s of settings) {
      if (GENERAL_SETTING_KEYS.includes(s.key)) {
        map[s.key] = s.value_int != null
          ? String(s.value_int)
          : s.value_text ?? ''
      }
    }
    return map
  })
  const [saving, setSaving] = useState<string | null>(null)

  async function handleSave(key: string) {
    const rawValue = edits[key] ?? ''
    const existing = settings.find((s) => s.key === key)
    if (!existing) return

    // Determine which value column to send
    const isInt = existing.value_int != null
    const payload: Record<string, unknown> = { key }
    if (isInt) {
      const num = parseInt(rawValue, 10)
      if (isNaN(num)) { toast.error('Value must be a number'); return }
      payload.value_int = num
    } else {
      payload.value_text = rawValue
    }

    setSaving(key)
    try {
      const res = await fetch('/api/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const data = await res.json()
      if (!res.ok) {
        toast.error((data as { error?: string }).error ?? 'Failed to save setting')
        return
      }
      toast.success(`${FRIENDLY_LABELS[key] ?? key} updated`)
      onSaved()
    } catch {
      toast.error('Network error — please try again')
    } finally {
      setSaving(null)
    }
  }

  const displayedKeys = GENERAL_SETTING_KEYS.filter((k) =>
    settings.some((s) => s.key === k)
  )

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <p style={{ fontSize: 10, color: '#8994a2', margin: 0 }}>
        Core business rules and notification thresholds. Changes take effect immediately and are logged.
      </p>
      {displayedKeys.map((key) => {
        const setting = settings.find((s) => s.key === key)
        if (!setting) return null
        const isInt = setting.value_int != null
        return (
          <div
            key={key}
            style={{
              display: 'flex',
              alignItems: 'flex-end',
              gap: 10,
              padding: '12px 14px',
              background: '#f8fafc',
              borderRadius: 6,
              border: '1px solid #e2e8f0',
            }}
          >
            <div style={{ flex: 1 }}>
              <label
                htmlFor={`setting-${key}`}
                style={{ display: 'block', fontSize: 10, fontWeight: 600, color: '#4b5563', marginBottom: 4 }}
              >
                {FRIENDLY_LABELS[key] ?? key}
              </label>
              {setting.description && (
                <p style={{ fontSize: 9, color: '#8994a2', margin: '0 0 6px' }}>
                  {setting.description}
                </p>
              )}
              <input
                id={`setting-${key}`}
                type={isInt ? 'number' : 'text'}
                value={edits[key] ?? ''}
                onChange={(e) => setEdits((prev) => ({ ...prev, [key]: e.target.value }))}
                style={{
                  width: '100%',
                  border: '1px solid #d1d5db',
                  borderRadius: 4,
                  padding: '6px 8px',
                  fontSize: 11,
                  outline: 'none',
                  boxSizing: 'border-box',
                  background: '#fff',
                }}
              />
            </div>
            <button
              type="button"
              disabled={saving === key}
              onClick={() => handleSave(key)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 4,
                padding: '7px 12px',
                borderRadius: 4,
                border: 'none',
                background: '#1a2332',
                color: '#fff',
                fontSize: 10,
                cursor: saving === key ? 'not-allowed' : 'pointer',
                fontWeight: 600,
                opacity: saving === key ? 0.7 : 1,
                whiteSpace: 'nowrap',
              }}
            >
              <Save size={11} />
              {saving === key ? 'Saving…' : 'Save'}
            </button>
          </div>
        )
      })}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Integrations Tab
// ---------------------------------------------------------------------------

interface IntegrationsTabProps {
  settings: Setting[]
  onSaved: () => void
}

function IntegrationsTab({ settings, onSaved }: IntegrationsTabProps) {
  const [edits, setEdits] = useState<Record<string, string>>(() => {
    const map: Record<string, string> = {}
    for (const s of settings) {
      if (INTEGRATION_SETTING_KEYS.includes(s.key)) {
        // For masked secrets the edit starts empty — user must type to overwrite
        const isSecret = SECRET_SETTING_KEYS.has(s.key)
        map[s.key] = isSecret ? '' : (s.value_text ?? '')
      }
    }
    return map
  })
  const [revealed, setRevealed] = useState<Record<string, boolean>>({})
  const [saving, setSaving] = useState<string | null>(null)

  async function handleSave(key: string) {
    const rawValue = edits[key] ?? ''
    const isSecret = SECRET_SETTING_KEYS.has(key)

    // For secrets: if the field is left blank, skip saving — no accidental overwrites
    if (isSecret && rawValue.trim() === '') {
      toast.error('Enter a new value to update this secret, or leave the field blank to keep the current value.')
      return
    }

    setSaving(key)
    try {
      const res = await fetch('/api/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key, value_text: rawValue }),
      })
      const data = await res.json()
      if (!res.ok) {
        toast.error((data as { error?: string }).error ?? 'Failed to save setting')
        return
      }
      toast.success(`${FRIENDLY_LABELS[key] ?? key} updated`)
      // Reset the edit field for secrets so it goes back to empty placeholder
      if (isSecret) {
        setEdits((prev) => ({ ...prev, [key]: '' }))
        setRevealed((prev) => ({ ...prev, [key]: false }))
      }
      onSaved()
    } catch {
      toast.error('Network error — please try again')
    } finally {
      setSaving(null)
    }
  }

  const displayedKeys = INTEGRATION_SETTING_KEYS.filter((k) =>
    settings.some((s) => s.key === k)
  )

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <p style={{ fontSize: 10, color: '#8994a2', margin: 0 }}>
        Integration credentials are stored encrypted. Existing secret values are never displayed.
        Enter a new value and click Save to overwrite.
      </p>
      {displayedKeys.map((key) => {
        const setting = settings.find((s) => s.key === key)
        if (!setting) return null
        const isSecret = SECRET_SETTING_KEYS.has(key)
        const showReveal = isSecret
        const inputType =
          isSecret && !revealed[key] ? 'password' : 'text'

        return (
          <div
            key={key}
            style={{
              padding: '12px 14px',
              background: '#f8fafc',
              borderRadius: 6,
              border: '1px solid #e2e8f0',
            }}
          >
            <label
              htmlFor={`integration-${key}`}
              style={{ display: 'block', fontSize: 10, fontWeight: 600, color: '#4b5563', marginBottom: 4 }}
            >
              {FRIENDLY_LABELS[key] ?? key}
              {isSecret && (
                <span
                  style={{
                    marginLeft: 8,
                    fontSize: 8,
                    fontWeight: 400,
                    color: '#8994a2',
                    background: '#e5e7eb',
                    borderRadius: 3,
                    padding: '1px 5px',
                  }}
                >
                  ENCRYPTED
                </span>
              )}
            </label>
            {setting.description && (
              <p style={{ fontSize: 9, color: '#8994a2', margin: '0 0 6px' }}>
                {setting.description}
              </p>
            )}
            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <input
                id={`integration-${key}`}
                type={inputType}
                value={edits[key] ?? ''}
                onChange={(e) => setEdits((prev) => ({ ...prev, [key]: e.target.value }))}
                placeholder={
                  isSecret
                    ? 'Enter new value to overwrite…'
                    : setting.value_text ?? ''
                }
                autoComplete="new-password"
                style={{
                  flex: 1,
                  border: '1px solid #d1d5db',
                  borderRadius: 4,
                  padding: '6px 8px',
                  fontSize: 11,
                  outline: 'none',
                  background: '#fff',
                }}
              />
              {showReveal && (
                <button
                  type="button"
                  onClick={() => setRevealed((prev) => ({ ...prev, [key]: !prev[key] }))}
                  title={revealed[key] ? 'Hide' : 'Show'}
                  style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#8994a2', padding: 4 }}
                >
                  {revealed[key] ? <EyeOff size={14} /> : <Eye size={14} />}
                </button>
              )}
              <button
                type="button"
                disabled={saving === key}
                onClick={() => handleSave(key)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 4,
                  padding: '7px 12px',
                  borderRadius: 4,
                  border: 'none',
                  background: '#1a2332',
                  color: '#fff',
                  fontSize: 10,
                  cursor: saving === key ? 'not-allowed' : 'pointer',
                  fontWeight: 600,
                  opacity: saving === key ? 0.7 : 1,
                  whiteSpace: 'nowrap',
                }}
              >
                <Save size={11} />
                {saving === key ? 'Saving…' : 'Save'}
              </button>
            </div>
          </div>
        )
      })}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Users & Permissions Tab
// ---------------------------------------------------------------------------

interface UsersTabProps {
  onUserChanged: () => void
}

function UsersTab({ onUserChanged }: UsersTabProps) {
  const [users, setUsers] = useState<AdminUser[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [showInviteModal, setShowInviteModal] = useState(false)
  const [savingId, setSavingId] = useState<string | null>(null)
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const fetchUsers = useCallback(
    async (opts: { page: number; search: string }) => {
      setLoading(true)
      try {
        const params = new URLSearchParams()
        params.set('page', String(opts.page))
        params.set('limit', String(PAGE_SIZE))
        if (opts.search) params.set('search', opts.search)
        const res = await fetch(`/api/admin/users?${params.toString()}`)
        if (!res.ok) throw new Error('Failed to fetch users')
        const data = await res.json()
        setUsers(data.users ?? [])
        setTotal(data.total ?? 0)
      } catch {
        toast.error('Could not load admin users')
      } finally {
        setLoading(false)
      }
    },
    []
  )

  useEffect(() => {
    fetchUsers({ page: 1, search: '' })
  }, [fetchUsers])

  useEffect(() => {
    return () => { if (debounceRef.current) clearTimeout(debounceRef.current) }
  }, [])

  function handleSearchChange(value: string) {
    setSearch(value)
    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(() => {
      setPage(1)
      fetchUsers({ page: 1, search: value })
    }, 300)
  }

  function handlePageChange(newPage: number) {
    setPage(newPage)
    fetchUsers({ page: newPage, search })
  }

  async function handleRoleChange(userId: string, newRole: AdminRole) {
    setSavingId(userId)
    try {
      const res = await fetch('/api/admin/users', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: userId, role: newRole }),
      })
      const data = await res.json()
      if (!res.ok) {
        toast.error((data as { error?: string }).error ?? 'Failed to update role')
        return
      }
      toast.success('Role updated')
      setUsers((prev) =>
        prev.map((u) => (u.id === userId ? { ...u, role: newRole } : u))
      )
      onUserChanged()
    } catch {
      toast.error('Network error — please try again')
    } finally {
      setSavingId(null)
    }
  }

  async function handleToggleActive(user: AdminUser) {
    const action = user.is_active ? 'deactivate' : 'reactivate'
    if (
      user.is_active &&
      !window.confirm(
        `Deactivate ${user.full_name}? Their current session will be invalidated immediately.`
      )
    ) {
      return
    }

    setSavingId(user.id)
    try {
      const res = await fetch('/api/admin/users', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: user.id, is_active: !user.is_active }),
      })
      const data = await res.json()
      if (!res.ok) {
        toast.error((data as { error?: string }).error ?? `Failed to ${action} user`)
        return
      }
      toast.success(`${user.full_name} ${action}d`)
      setUsers((prev) =>
        prev.map((u) => (u.id === user.id ? { ...u, is_active: !u.is_active } : u))
      )
      onUserChanged()
    } catch {
      toast.error('Network error — please try again')
    } finally {
      setSavingId(null)
    }
  }

  function handleInvited() {
    setShowInviteModal(false)
    fetchUsers({ page: 1, search })
    onUserChanged()
  }

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const startIdx = (page - 1) * PAGE_SIZE + 1
  const endIdx = Math.min(page * PAGE_SIZE, total)

  return (
    <>
      {showInviteModal && (
        <InviteModal
          onClose={() => setShowInviteModal(false)}
          onInvited={handleInvited}
        />
      )}

      <div className="inventory-panel" style={{ padding: 0, border: 'none', boxShadow: 'none' }}>
        {/* Toolbar */}
        <div className="inventory-toolbar">
          <label htmlFor="user-search">
            <Search size={11} />
            <input
              id="user-search"
              type="text"
              placeholder="Search name or email…"
              value={search}
              onChange={(e) => handleSearchChange(e.target.value)}
            />
          </label>
          <div className="inventory-tools" style={{ marginLeft: 'auto' }}>
            {loading && (
              <span style={{ fontSize: 8, color: '#8994a2', marginRight: 6 }}>Loading…</span>
            )}
            <button
              type="button"
              onClick={() => setShowInviteModal(true)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 4,
                padding: '5px 12px',
                borderRadius: 4,
                border: 'none',
                background: '#1a2332',
                color: '#fff',
                fontSize: 10,
                cursor: 'pointer',
                fontWeight: 600,
              }}
            >
              <Plus size={12} />
              Invite User
            </button>
          </div>
        </div>

        {/* Table */}
        <div className="data-table">
          <div
            className="data-row data-head"
            style={{ gridTemplateColumns: '1.5fr 1.5fr 1fr 0.8fr 0.6fr 0.8fr' }}
          >
            <span>NAME</span>
            <span>EMAIL</span>
            <span>ROLE</span>
            <span>STATUS</span>
            <span>MFA</span>
            <span>ACTIONS</span>
          </div>

          {users.length === 0 && !loading && (
            <div style={{ padding: '32px 16px', textAlign: 'center', color: '#8994a2', fontSize: 9 }}>
              No admin users found.
            </div>
          )}

          {users.map((user) => {
            const isBusy = savingId === user.id
            return (
              <div
                key={user.id}
                className="data-row"
                style={{ gridTemplateColumns: '1.5fr 1.5fr 1fr 0.8fr 0.6fr 0.8fr', opacity: isBusy ? 0.6 : 1 }}
              >
                {/* Name */}
                <span style={{ fontWeight: 600, fontSize: 10, color: '#1a2332' }}>
                  {user.full_name}
                </span>

                {/* Email */}
                <span style={{ fontSize: 9, color: '#4b5563' }}>{user.email}</span>

                {/* Role dropdown */}
                <span>
                  <select
                    value={user.role}
                    disabled={isBusy}
                    onChange={(e) => handleRoleChange(user.id, e.target.value as AdminRole)}
                    style={{
                      border: '1px solid #e2e8f0',
                      borderRadius: 4,
                      padding: '3px 6px',
                      fontSize: 10,
                      background: '#fff',
                      cursor: 'pointer',
                      color: roleBadgeColor(user.role),
                      fontWeight: 600,
                    }}
                  >
                    {ADMIN_ROLES.map((r) => (
                      <option key={r} value={r}>{r}</option>
                    ))}
                  </select>
                </span>

                {/* Active status */}
                <span>
                  <StatusBadge active={user.is_active} />
                </span>

                {/* MFA */}
                <span style={{ fontSize: 9, color: user.mfa_enrolled ? '#22c55e' : '#8994a2' }}>
                  {user.mfa_enrolled ? 'Enrolled' : '—'}
                </span>

                {/* Actions */}
                <span>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleToggleActive(user)}
                    title={user.is_active ? 'Deactivate account' : 'Reactivate account'}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 3,
                      padding: '3px 10px',
                      borderRadius: 4,
                      border: 'none',
                      background: user.is_active ? '#fef2f2' : '#f0fdf4',
                      color: user.is_active ? '#ef4444' : '#22c55e',
                      fontSize: 9,
                      cursor: isBusy ? 'not-allowed' : 'pointer',
                      fontWeight: 600,
                    }}
                  >
                    {user.is_active ? (
                      <><UserX size={11} /> Deactivate</>
                    ) : (
                      <><UserCheck size={11} /> Reactivate</>
                    )}
                  </button>
                </span>
              </div>
            )
          })}
        </div>

        {/* Pagination */}
        <div className="table-foot">
          <span>
            {total === 0
              ? 'No users'
              : `Showing ${startIdx}–${endIdx} of ${total} user${total !== 1 ? 's' : ''}`}
          </span>
          <div>
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => handlePageChange(page - 1)}
              style={{ display: 'flex', alignItems: 'center', gap: 2 }}
            >
              <ChevronLeft size={12} /> Previous
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => handlePageChange(page + 1)}
              style={{ display: 'flex', alignItems: 'center', gap: 2 }}
            >
              Next <ChevronRight size={12} />
            </button>
          </div>
        </div>
      </div>
    </>
  )
}

// ---------------------------------------------------------------------------
// Audit Log Tab
// ---------------------------------------------------------------------------

function AuditLogTab() {
  const [logs, setLogs] = useState<AuditLog[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [expanded, setExpanded] = useState<string | null>(null)
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const fetchLogs = useCallback(
    async (opts: { page: number; search: string }) => {
      setLoading(true)
      try {
        const params = new URLSearchParams()
        params.set('page', String(opts.page))
        params.set('limit', String(PAGE_SIZE))
        if (opts.search) params.set('search', opts.search)
        const res = await fetch(`/api/audit-logs?${params.toString()}`)
        if (!res.ok) throw new Error('Failed to fetch audit logs')
        const data = await res.json()
        setLogs(data.logs ?? [])
        setTotal(data.total ?? 0)
      } catch {
        toast.error('Could not load audit logs')
      } finally {
        setLoading(false)
      }
    },
    []
  )

  useEffect(() => {
    fetchLogs({ page: 1, search: '' })
  }, [fetchLogs])

  useEffect(() => {
    return () => { if (debounceRef.current) clearTimeout(debounceRef.current) }
  }, [])

  function handleSearchChange(value: string) {
    setSearch(value)
    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(() => {
      setPage(1)
      fetchLogs({ page: 1, search: value })
    }, 300)
  }

  function handlePageChange(newPage: number) {
    setPage(newPage)
    fetchLogs({ page: newPage, search })
  }

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const startIdx = (page - 1) * PAGE_SIZE + 1
  const endIdx = Math.min(page * PAGE_SIZE, total)

  return (
    <div className="inventory-panel" style={{ padding: 0, border: 'none', boxShadow: 'none' }}>
      {/* Toolbar */}
      <div className="inventory-toolbar">
        <label htmlFor="audit-search">
          <Search size={11} />
          <input
            id="audit-search"
            type="text"
            placeholder="Search resource type or action…"
            value={search}
            onChange={(e) => handleSearchChange(e.target.value)}
          />
        </label>
        <div className="inventory-tools" style={{ marginLeft: 'auto' }}>
          {loading && <span style={{ fontSize: 8, color: '#8994a2' }}>Loading…</span>}
          <button
            type="button"
            onClick={() => fetchLogs({ page, search })}
            title="Refresh"
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#8994a2', padding: 4 }}
          >
            <RefreshCw size={13} />
          </button>
        </div>
      </div>

      {/* Table */}
      <div className="data-table">
        <div
          className="data-row data-head"
          style={{ gridTemplateColumns: '0.8fr 0.8fr 1fr 1fr 0.9fr 0.9fr' }}
        >
          <span>ACTION</span>
          <span>RESOURCE</span>
          <span>ADMIN</span>
          <span>IP ADDRESS</span>
          <span>TIMESTAMP</span>
          <span>DETAILS</span>
        </div>

        {logs.length === 0 && !loading && (
          <div style={{ padding: '32px 16px', textAlign: 'center', color: '#8994a2', fontSize: 9 }}>
            No audit log entries found.
          </div>
        )}

        {logs.map((log) => {
          const color = ACTION_COLOR[log.action_type] ?? '#8994a2'
          const isExpanded = expanded === log.id
          return (
            <div key={log.id}>
              <div
                className="data-row"
                style={{ gridTemplateColumns: '0.8fr 0.8fr 1fr 1fr 0.9fr 0.9fr', cursor: 'pointer' }}
                onClick={() => setExpanded(isExpanded ? null : log.id)}
              >
                {/* Action */}
                <span>
                  <em
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      fontSize: 9,
                      fontStyle: 'normal',
                      fontWeight: 600,
                      color,
                      background: `${color}18`,
                      borderRadius: 4,
                      padding: '2px 6px',
                      textTransform: 'uppercase',
                    }}
                  >
                    {log.action_type}
                  </em>
                </span>

                {/* Resource */}
                <span style={{ fontSize: 9, color: '#4b5563' }}>
                  {log.resource_type}
                </span>

                {/* Admin */}
                <span style={{ fontSize: 9, color: '#8994a2' }}>
                  {log.admin_id ? log.admin_id.slice(0, 8) + '…' : 'System'}
                </span>

                {/* IP */}
                <span style={{ fontSize: 9, color: '#8994a2', fontFamily: 'monospace' }}>
                  {log.ip_address ?? '—'}
                </span>

                {/* Timestamp */}
                <span style={{ fontSize: 9, color: '#8994a2' }}>
                  {formatDate(log.created_at)}
                </span>

                {/* Expand */}
                <span style={{ fontSize: 9, color: '#3b82f6', cursor: 'pointer' }}>
                  {isExpanded ? 'Hide ▲' : 'Show ▼'}
                </span>
              </div>

              {/* Expanded before/after diff */}
              {isExpanded && (
                <div
                  style={{
                    padding: '10px 14px',
                    background: '#f8fafc',
                    borderTop: '1px solid #e2e8f0',
                    display: 'grid',
                    gridTemplateColumns: '1fr 1fr',
                    gap: 12,
                  }}
                >
                  <div>
                    <p style={{ fontSize: 9, fontWeight: 700, color: '#4b5563', margin: '0 0 4px' }}>
                      Before
                    </p>
                    <pre
                      style={{
                        fontSize: 9,
                        margin: 0,
                        whiteSpace: 'pre-wrap',
                        wordBreak: 'break-all',
                        color: '#6b7280',
                        background: '#fff',
                        border: '1px solid #e2e8f0',
                        borderRadius: 4,
                        padding: 8,
                        maxHeight: 120,
                        overflow: 'auto',
                      }}
                    >
                      {log.before_value ? JSON.stringify(log.before_value, null, 2) : 'null'}
                    </pre>
                  </div>
                  <div>
                    <p style={{ fontSize: 9, fontWeight: 700, color: '#4b5563', margin: '0 0 4px' }}>
                      After
                    </p>
                    <pre
                      style={{
                        fontSize: 9,
                        margin: 0,
                        whiteSpace: 'pre-wrap',
                        wordBreak: 'break-all',
                        color: '#1a2332',
                        background: '#fff',
                        border: '1px solid #e2e8f0',
                        borderRadius: 4,
                        padding: 8,
                        maxHeight: 120,
                        overflow: 'auto',
                      }}
                    >
                      {log.after_value ? JSON.stringify(log.after_value, null, 2) : 'null'}
                    </pre>
                  </div>
                </div>
              )}
            </div>
          )
        })}
      </div>

      {/* Pagination */}
      <div className="table-foot">
        <span>
          {total === 0
            ? 'No audit entries'
            : `Showing ${startIdx}–${endIdx} of ${total} entr${total !== 1 ? 'ies' : 'y'}`}
        </span>
        <div>
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => handlePageChange(page - 1)}
            style={{ display: 'flex', alignItems: 'center', gap: 2 }}
          >
            <ChevronLeft size={12} /> Previous
          </button>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => handlePageChange(page + 1)}
            style={{ display: 'flex', alignItems: 'center', gap: 2 }}
          >
            Next <ChevronRight size={12} />
          </button>
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// SettingsPanel (root)
// ---------------------------------------------------------------------------

export default function SettingsPanel() {
  const [activeTab, setActiveTab] = useState<TabId>('general')
  const [settings, setSettings] = useState<Setting[]>([])
  const [loadingSettings, setLoadingSettings] = useState(true)

  const fetchSettings = useCallback(async () => {
    setLoadingSettings(true)
    try {
      const res = await fetch('/api/settings')
      if (!res.ok) throw new Error('Failed to fetch settings')
      const data = await res.json()
      setSettings(data.settings ?? [])
    } catch {
      toast.error('Could not load settings')
    } finally {
      setLoadingSettings(false)
    }
  }, [])

  useEffect(() => {
    fetchSettings()
  }, [fetchSettings])

  // ---------------------------------------------------------------------------
  // Tab definitions
  // ---------------------------------------------------------------------------

  const TABS: Array<{ id: TabId; label: string; icon: React.ReactNode }> = [
    { id: 'general', label: 'General', icon: <Settings size={12} /> },
    { id: 'integrations', label: 'Integrations', icon: <Link size={12} /> },
    { id: 'users', label: 'Users & Permissions', icon: <Users size={12} /> },
    { id: 'audit', label: 'Audit Log', icon: <ClipboardList size={12} /> },
  ]

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 0 }}>
      {/* Tab bar */}
      <div
        style={{
          display: 'flex',
          borderBottom: '1px solid #e2e8f0',
          marginBottom: 24,
          gap: 0,
        }}
      >
        {TABS.map((tab) => {
          const isActive = activeTab === tab.id
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 5,
                padding: '8px 16px',
                border: 'none',
                borderBottom: isActive ? '2px solid #1a2332' : '2px solid transparent',
                background: 'none',
                fontSize: 10,
                fontWeight: isActive ? 700 : 500,
                color: isActive ? '#1a2332' : '#8994a2',
                cursor: 'pointer',
                transition: 'color 0.15s',
                marginBottom: -1,
              }}
            >
              {tab.icon}
              {tab.label}
            </button>
          )
        })}
      </div>

      {/* Tab content */}
      {loadingSettings && (activeTab === 'general' || activeTab === 'integrations') ? (
        <p style={{ fontSize: 10, color: '#8994a2', padding: '24px 0' }}>
          Loading settings…
        </p>
      ) : (
        <>
          {activeTab === 'general' && (
            <GeneralTab settings={settings} onSaved={fetchSettings} />
          )}
          {activeTab === 'integrations' && (
            <IntegrationsTab settings={settings} onSaved={fetchSettings} />
          )}
          {activeTab === 'users' && (
            <UsersTab onUserChanged={() => {}} />
          )}
          {activeTab === 'audit' && (
            <AuditLogTab />
          )}
        </>
      )}
    </div>
  )
}
