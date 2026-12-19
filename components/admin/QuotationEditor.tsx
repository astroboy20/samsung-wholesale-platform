'use client'

/**
 * QuotationEditor
 *
 * Versioned line-item editor for a single quotation. Features:
 *   - Editable device lines with pricing tier preview
 *   - Approval status badge (gated send button)
 *   - Version history drawer
 *   - PDF generation and dispatch actions
 *
 * Requirements: 7.1 – 7.5
 */

import { useCallback, useEffect, useState } from 'react'
import {
  ArrowLeft,
  History,
  FileText,
  CheckCircle,
  AlertCircle,
  Clock,
  Send,
  Plus,
  Trash2,
  X,
  ChevronDown,
  ChevronUp,
} from 'lucide-react'
import { toast } from 'sonner'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface QuotationLine {
  id: string
  quotation_id: string
  device_id: string
  quantity: number
  unit_price_ngn: number
  applied_discount_pct: number
  line_total_ngn: number
  pricing_rule_id: string | null
  // Joined device fields (returned by GET /api/quotations/[id])
  device?: {
    id: string
    model: string
    storage_capacity: string
    series: string
    grade: string
    price_ngn: number
    quantity_available: number
  }
}

interface Lead {
  id: string
  full_name: string
  business_name: string
  email: string
  phone: string | null
  country: string | null
  status: string
}

interface QuotationVersion {
  id: string
  quotation_id: string
  version: number
  pricing_snapshot: Array<{
    device_id: string
    model: string
    storage_capacity: string
    grade: string
    quantity: number
    base_unit_price_ngn: number
    applied_discount_pct: number
    unit_price_ngn: number
    line_total_ngn: number
    pricing_rule_id: string | null
  }>
  total_ngn: number
  saved_by: string | null
  saved_at: string
}

interface Quotation {
  id: string
  reference: string
  version: number
  lead_id: string
  created_by: string | null
  approved_by: string | null
  status:
    | 'Draft'
    | 'Pending Approval'
    | 'Approved'
    | 'Sent'
    | 'Accepted'
    | 'Expired'
    | 'Cancelled'
  total_ngn: number
  accept_token: string
  validity_expires_at: string | null
  sent_at: string | null
  accepted_at: string | null
  created_at: string
  updated_at: string
  // Joined
  lines: QuotationLine[]
  lead: Lead | null
  version_history_count: number
  pdf_url?: string | null
}

// Minimal device shape for the device picker
interface DeviceOption {
  id: string
  model: string
  storage_capacity: string
  series: string
  grade: string
  price_ngn: number
  quantity_available: number
  status: string
}

// Editable line state (before saving)
interface EditLine {
  device_id: string
  quantity: number
  // Derived / display only
  model: string
  storage_capacity: string
  grade: string
  base_price_ngn: number
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const LOCKED_STATUSES: Quotation['status'][] = ['Accepted', 'Expired', 'Cancelled']

const QUOTATION_STATUS_COLORS: Record<string, string> = {
  Draft: '#8b95a4',
  'Pending Approval': '#f59e0b',
  Approved: '#3b82f6',
  Sent: '#8b5cf6',
  Accepted: '#22c55e',
  Expired: '#ef4444',
  Cancelled: '#ef4444',
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function formatNgn(amount: number): string {
  return `₦${amount.toLocaleString('en-NG')}`
}

function formatDate(iso: string | null): string {
  if (!iso) return '—'
  try {
    return new Date(iso).toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    })
  } catch {
    return iso
  }
}

function formatDateTime(iso: string | null): string {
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

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

function StatusBadge({ status }: { status: string }) {
  const color = QUOTATION_STATUS_COLORS[status] ?? '#8b95a4'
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
      {status}
    </em>
  )
}

function ApprovalBadge({
  approvedBy,
  totalNgn,
  approvalLimit,
}: {
  approvedBy: string | null
  totalNgn: number
  approvalLimit: number
}) {
  const requiresApproval = totalNgn > approvalLimit
  if (!requiresApproval) return null

  if (approvedBy) {
    return (
      <div
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 5,
          fontSize: 8,
          fontWeight: 600,
          color: '#22c55e',
          background: '#f0fdf4',
          border: '1px solid #bbf7d0',
          borderRadius: 4,
          padding: '3px 8px',
        }}
      >
        <CheckCircle size={10} />
        Approved
      </div>
    )
  }

  return (
    <div
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 5,
        fontSize: 8,
        fontWeight: 600,
        color: '#f59e0b',
        background: '#fffbeb',
        border: '1px solid #fde68a',
        borderRadius: 4,
        padding: '3px 8px',
      }}
    >
      <AlertCircle size={10} />
      Approval required
    </div>
  )
}

// ---------------------------------------------------------------------------
// Version History Drawer
// ---------------------------------------------------------------------------

interface VersionHistoryDrawerProps {
  quotationId: string
  currentVersion: number
  onClose: () => void
}

function VersionHistoryDrawer({
  quotationId,
  currentVersion,
  onClose,
}: VersionHistoryDrawerProps) {
  const [versions, setVersions] = useState<QuotationVersion[]>([])
  const [loading, setLoading] = useState(true)
  const [expanded, setExpanded] = useState<string | null>(null)

  useEffect(() => {
    async function load() {
      setLoading(true)
      try {
        const res = await fetch(`/api/quotations/${quotationId}/versions`)
        if (!res.ok) throw new Error('Failed to load versions')
        const data = await res.json()
        setVersions(Array.isArray(data) ? data : (data.versions ?? []))
      } catch {
        toast.error('Could not load version history')
      } finally {
        setLoading(false)
      }
    }
    load()
  }, [quotationId])

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 50,
        display: 'flex',
        justifyContent: 'flex-end',
      }}
    >
      {/* Backdrop */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          background: 'rgba(7, 27, 70, 0.3)',
        }}
        onClick={onClose}
      />

      {/* Drawer panel */}
      <div
        style={{
          position: 'relative',
          width: 420,
          maxWidth: '100vw',
          background: '#fff',
          borderLeft: '1px solid #e4e8ed',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        {/* Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '14px 18px',
            borderBottom: '1px solid #e4e8ed',
          }}
        >
          <div>
            <div
              style={{
                fontSize: 11,
                fontWeight: 700,
                color: '#1a2332',
                display: 'flex',
                alignItems: 'center',
                gap: 6,
              }}
            >
              <History size={13} />
              Version history
            </div>
            <div style={{ fontSize: 8, color: '#8994a2', marginTop: 2 }}>
              Current version: v{currentVersion}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              color: '#8994a2',
              display: 'flex',
              alignItems: 'center',
              padding: 4,
            }}
            aria-label="Close version history"
          >
            <X size={14} />
          </button>
        </div>

        {/* Body */}
        <div style={{ overflow: 'auto', flex: 1, padding: '12px 0' }}>
          {loading && (
            <div
              style={{
                padding: '32px 18px',
                textAlign: 'center',
                fontSize: 9,
                color: '#8994a2',
              }}
            >
              Loading versions…
            </div>
          )}

          {!loading && versions.length === 0 && (
            <div
              style={{
                padding: '32px 18px',
                textAlign: 'center',
                fontSize: 9,
                color: '#c0c8d2',
              }}
            >
              No historical versions recorded yet.
            </div>
          )}

          {!loading &&
            versions
              .slice()
              .sort((a, b) => b.version - a.version)
              .map((v) => {
                const isExpanded = expanded === v.id
                const isCurrent = v.version === currentVersion
                return (
                  <div
                    key={v.id}
                    style={{
                      borderBottom: '1px solid #f0f2f5',
                    }}
                  >
                    {/* Version row header */}
                    <button
                      type="button"
                      onClick={() => setExpanded(isExpanded ? null : v.id)}
                      style={{
                        width: '100%',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '10px 18px',
                        background: isCurrent ? '#f0f6ff' : 'transparent',
                        border: 'none',
                        cursor: 'pointer',
                        textAlign: 'left',
                      }}
                    >
                      <div>
                        <div
                          style={{
                            fontSize: 9,
                            fontWeight: 700,
                            color: isCurrent ? '#1a6dd7' : '#1a2332',
                            display: 'flex',
                            alignItems: 'center',
                            gap: 6,
                          }}
                        >
                          Version {v.version}
                          {isCurrent && (
                            <em
                              style={{
                                fontStyle: 'normal',
                                fontSize: 7,
                                background: '#dbeafe',
                                color: '#1a6dd7',
                                padding: '1px 5px',
                                borderRadius: 3,
                              }}
                            >
                              Current
                            </em>
                          )}
                        </div>
                        <div
                          style={{
                            fontSize: 8,
                            color: '#8994a2',
                            marginTop: 2,
                            display: 'flex',
                            alignItems: 'center',
                            gap: 4,
                          }}
                        >
                          <Clock size={9} />
                          {formatDateTime(v.saved_at)} · {formatNgn(v.total_ngn)}
                        </div>
                      </div>
                      {isExpanded ? (
                        <ChevronUp size={12} color="#8994a2" />
                      ) : (
                        <ChevronDown size={12} color="#8994a2" />
                      )}
                    </button>

                    {/* Expanded snapshot */}
                    {isExpanded && (
                      <div
                        style={{
                          padding: '0 18px 12px',
                          background: '#fafbfc',
                        }}
                      >
                        <table
                          style={{
                            width: '100%',
                            borderCollapse: 'collapse',
                            fontSize: 8,
                          }}
                        >
                          <thead>
                            <tr
                              style={{
                                color: '#8994a2',
                                textTransform: 'uppercase',
                                letterSpacing: '0.07em',
                                fontSize: 7,
                              }}
                            >
                              <th
                                style={{
                                  textAlign: 'left',
                                  padding: '6px 0 4px',
                                  fontWeight: 700,
                                }}
                              >
                                Device
                              </th>
                              <th
                                style={{
                                  textAlign: 'right',
                                  padding: '6px 0 4px',
                                  fontWeight: 700,
                                }}
                              >
                                Qty
                              </th>
                              <th
                                style={{
                                  textAlign: 'right',
                                  padding: '6px 0 4px',
                                  fontWeight: 700,
                                }}
                              >
                                Unit price
                              </th>
                              <th
                                style={{
                                  textAlign: 'right',
                                  padding: '6px 0 4px',
                                  fontWeight: 700,
                                }}
                              >
                                Line total
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {v.pricing_snapshot.map((line, idx) => (
                              <tr key={idx} style={{ borderTop: '1px solid #eef0f3' }}>
                                <td style={{ padding: '6px 0', color: '#1a2332', fontWeight: 600 }}>
                                  {line.model}{' '}
                                  <span style={{ color: '#8994a2', fontWeight: 400 }}>
                                    {line.storage_capacity} · {line.grade}
                                  </span>
                                  {line.applied_discount_pct > 0 && (
                                    <em
                                      style={{
                                        fontStyle: 'normal',
                                        display: 'inline-block',
                                        marginLeft: 4,
                                        fontSize: 7,
                                        color: '#22c55e',
                                        background: '#f0fdf4',
                                        padding: '1px 4px',
                                        borderRadius: 3,
                                      }}
                                    >
                                      -{line.applied_discount_pct}%
                                    </em>
                                  )}
                                </td>
                                <td
                                  style={{ textAlign: 'right', padding: '6px 0', color: '#5b6e82' }}
                                >
                                  {line.quantity}
                                </td>
                                <td
                                  style={{ textAlign: 'right', padding: '6px 0', color: '#5b6e82' }}
                                >
                                  {formatNgn(line.unit_price_ngn)}
                                </td>
                                <td
                                  style={{
                                    textAlign: 'right',
                                    padding: '6px 0',
                                    fontWeight: 700,
                                    color: '#1a2332',
                                  }}
                                >
                                  {formatNgn(line.line_total_ngn)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                          <tfoot>
                            <tr style={{ borderTop: '2px solid #e4e8ed' }}>
                              <td
                                colSpan={3}
                                style={{
                                  padding: '6px 0',
                                  fontSize: 8,
                                  fontWeight: 700,
                                  color: '#1a2332',
                                  textAlign: 'right',
                                }}
                              >
                                Total
                              </td>
                              <td
                                style={{
                                  textAlign: 'right',
                                  padding: '6px 0',
                                  fontWeight: 700,
                                  color: '#1a2332',
                                  fontSize: 10,
                                }}
                              >
                                {formatNgn(v.total_ngn)}
                              </td>
                            </tr>
                          </tfoot>
                        </table>
                      </div>
                    )}
                  </div>
                )
              })}
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

interface Props {
  quotationId: string
  onClose?: () => void
  onSaved?: () => void
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

export default function QuotationEditor({ quotationId, onClose, onSaved }: Props) {
  const [quotation, setQuotation] = useState<Quotation | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // Available devices for the line picker
  const [deviceOptions, setDeviceOptions] = useState<DeviceOption[]>([])
  const [devicesLoading, setDevicesLoading] = useState(false)

  // Editable lines state
  const [editLines, setEditLines] = useState<EditLine[]>([])
  const [isDirty, setIsDirty] = useState(false)

  // Approval limit from settings
  const [approvalLimit, setApprovalLimit] = useState(5_000_000)

  // Action states
  const [saving, setSaving] = useState(false)
  const [approving, setApproving] = useState(false)
  const [sending, setSending] = useState(false)
  const [generatingPdf, setGeneratingPdf] = useState(false)

  // UI state
  const [showVersionDrawer, setShowVersionDrawer] = useState(false)
  const [showDevicePicker, setShowDevicePicker] = useState(false)
  const [deviceSearchQuery, setDeviceSearchQuery] = useState('')

  // ---------------------------------------------------------------------------
  // Fetch quotation
  // ---------------------------------------------------------------------------

  const fetchQuotation = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch(`/api/quotations/${quotationId}`)
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        throw new Error(data.error ?? 'Quotation not found')
      }
      const data: Quotation = await res.json()
      setQuotation(data)

      // Initialise edit lines from the fetched lines
      const lines: EditLine[] = (data.lines ?? []).map((l) => ({
        device_id: l.device_id,
        quantity: l.quantity,
        model: l.device?.model ?? 'Unknown device',
        storage_capacity: l.device?.storage_capacity ?? '',
        grade: l.device?.grade ?? '',
        base_price_ngn: l.device?.price_ngn ?? l.unit_price_ngn,
      }))
      setEditLines(lines)
      setIsDirty(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load quotation')
    } finally {
      setLoading(false)
    }
  }, [quotationId])

  // ---------------------------------------------------------------------------
  // Fetch approval limit from settings
  // ---------------------------------------------------------------------------

  useEffect(() => {
    async function loadSettings() {
      try {
        const res = await fetch('/api/settings')
        if (!res.ok) return
        const settings: Array<{ key: string; value_int: number | null }> = await res.json()
        const limitSetting = settings.find((s) => s.key === 'quotation_approval_limit_ngn')
        if (limitSetting?.value_int != null) {
          setApprovalLimit(limitSetting.value_int)
        }
      } catch {
        // Non-fatal — use default
      }
    }
    loadSettings()
  }, [])

  useEffect(() => {
    fetchQuotation()
  }, [fetchQuotation])

  // ---------------------------------------------------------------------------
  // Load available devices when picker opens
  // ---------------------------------------------------------------------------

  useEffect(() => {
    if (!showDevicePicker) return
    async function loadDevices() {
      setDevicesLoading(true)
      try {
        const res = await fetch('/api/inventory?status=Active')
        if (!res.ok) throw new Error('Failed to load devices')
        const data: DeviceOption[] = await res.json()
        setDeviceOptions(data)
      } catch {
        toast.error('Could not load devices')
      } finally {
        setDevicesLoading(false)
      }
    }
    loadDevices()
  }, [showDevicePicker])

  // ---------------------------------------------------------------------------
  // Edit line helpers
  // ---------------------------------------------------------------------------

  function updateLineQuantity(index: number, quantity: number) {
    setEditLines((prev) =>
      prev.map((l, i) => (i === index ? { ...l, quantity } : l))
    )
    setIsDirty(true)
  }

  function removeLine(index: number) {
    setEditLines((prev) => prev.filter((_, i) => i !== index))
    setIsDirty(true)
  }

  function addDeviceToLines(device: DeviceOption) {
    // Avoid adding a device that's already in the list
    if (editLines.some((l) => l.device_id === device.id)) {
      toast.info(`${device.model} ${device.storage_capacity} is already in this quotation`)
      setShowDevicePicker(false)
      return
    }
    setEditLines((prev) => [
      ...prev,
      {
        device_id: device.id,
        quantity: 1,
        model: device.model,
        storage_capacity: device.storage_capacity,
        grade: device.grade,
        base_price_ngn: device.price_ngn,
      },
    ])
    setIsDirty(true)
    setShowDevicePicker(false)
    setDeviceSearchQuery('')
  }

  // ---------------------------------------------------------------------------
  // Save (edit lines)
  // ---------------------------------------------------------------------------

  async function handleSave() {
    if (!quotation || editLines.length === 0) return

    setSaving(true)
    try {
      const res = await fetch(`/api/quotations/${quotation.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          device_lines: editLines.map((l) => ({
            device_id: l.device_id,
            quantity: l.quantity,
          })),
        }),
      })

      const data = await res.json()

      if (!res.ok) {
        throw new Error(data.error ?? 'Failed to save changes')
      }

      toast.success('Quotation saved — a new version has been recorded')
      await fetchQuotation()
      onSaved?.()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save')
    } finally {
      setSaving(false)
    }
  }

  // ---------------------------------------------------------------------------
  // Approve
  // ---------------------------------------------------------------------------

  async function handleApprove() {
    if (!quotation) return

    setApproving(true)
    try {
      const res = await fetch(`/api/quotations/${quotation.id}/approve`, {
        method: 'POST',
      })

      const data = await res.json()

      if (!res.ok) {
        throw new Error(data.error ?? 'Failed to approve quotation')
      }

      toast.success('Quotation approved')
      await fetchQuotation()
      onSaved?.()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to approve')
    } finally {
      setApproving(false)
    }
  }

  // ---------------------------------------------------------------------------
  // Send (transitions status to Sent)
  // ---------------------------------------------------------------------------

  async function handleSend() {
    if (!quotation) return

    // Guard: approval required but not yet approved
    const needsApproval = quotation.total_ngn > approvalLimit && !quotation.approved_by
    if (needsApproval) {
      toast.error('This quotation requires approval before it can be sent')
      return
    }

    setSending(true)
    try {
      const res = await fetch(`/api/quotations/${quotation.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'send' }),
      })

      const data = await res.json()

      if (!res.ok) {
        throw new Error(data.error ?? 'Failed to send quotation')
      }

      toast.success('Quotation sent to buyer')
      await fetchQuotation()
      onSaved?.()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to send')
    } finally {
      setSending(false)
    }
  }

  // ---------------------------------------------------------------------------
  // Generate PDF
  // ---------------------------------------------------------------------------

  async function handleGeneratePdf() {
    if (!quotation) return

    setGeneratingPdf(true)
    try {
      const res = await fetch(`/api/quotations/${quotation.id}/pdf`, {
        method: 'POST',
      })

      const data = await res.json()

      if (!res.ok) {
        throw new Error(data.error ?? 'Failed to generate document')
      }

      const shareUrl: string = data.pdf_url

      // Update local state immediately — no refresh needed
      setQuotation(prev => prev ? { ...prev, pdf_url: shareUrl } : prev)

      toast.success('Quotation link ready — share with your buyer')

      // Open in new tab so admin can verify it looks right
      window.open(shareUrl, '_blank', 'noopener,noreferrer')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to generate document')
    } finally {
      setGeneratingPdf(false)
    }
  }

  function handleCopyLink() {
    if (!quotation?.pdf_url) return
    navigator.clipboard.writeText(quotation.pdf_url)
      .then(() => toast.success('Link copied to clipboard'))
      .catch(() => toast.error('Could not copy — please copy the link manually'))
  }

  function handleShareWhatsApp() {
    if (!quotation?.pdf_url) return
    const lead = quotation.lead
    const firstName = lead?.full_name?.split(' ')[0] ?? 'there'
    const msg = [
      `Hi ${firstName}, please find your quotation from Boadel Mobile Wholesale below.`,
      ``,
      `Reference: ${quotation.reference}`,
      `Valid until: ${formatDate(quotation.validity_expires_at)}`,
      ``,
      `View quotation: ${quotation.pdf_url}`,
    ].join('\n')

    // If we have the buyer's phone number, open a direct chat; otherwise open the share dialog
    const phone = lead?.phone?.replace(/\D/g, '') // strip non-digits
    const waUrl = phone
      ? `https://wa.me/${phone}?text=${encodeURIComponent(msg)}`
      : `https://wa.me/?text=${encodeURIComponent(msg)}`

    window.open(waUrl, '_blank', 'noopener,noreferrer')
  }

  function handleShareEmail() {
    if (!quotation?.pdf_url) return
    const lead = quotation.lead
    const firstName = lead?.full_name?.split(' ')[0] ?? 'there'
    const subject = encodeURIComponent(
      `Your quotation from Boadel Mobile — ${quotation.reference}`
    )
    const body = encodeURIComponent(
      [
        `Hi ${firstName},`,
        ``,
        `Please find your wholesale quotation from Boadel Mobile below:`,
        ``,
        `  Reference:   ${quotation.reference}`,
        `  Valid until: ${formatDate(quotation.validity_expires_at)}`,
        `  View online: ${quotation.pdf_url}`,
        ``,
        `Please don't hesitate to get in touch if you have any questions.`,
        ``,
        `Best regards,`,
        `Boadel Mobile Wholesale`,
        `wholesale@boadelmobile.com`,
      ].join('\n')
    )
    // Pre-fill the recipient's email address automatically
    window.location.href = `mailto:${lead?.email ?? ''}?subject=${subject}&body=${body}`
  }

  // ---------------------------------------------------------------------------
  // Derived state
  // ---------------------------------------------------------------------------

  const isLocked = quotation
    ? LOCKED_STATUSES.includes(quotation.status)
    : false

  const canEdit = !isLocked && quotation?.status !== 'Sent'

  const needsApproval =
    quotation != null &&
    quotation.total_ngn > approvalLimit &&
    !quotation.approved_by

  const canSend =
    quotation?.status === 'Draft' ||
    quotation?.status === 'Approved' ||
    quotation?.status === 'Pending Approval'

  const canApprove =
    quotation?.status === 'Draft' || quotation?.status === 'Pending Approval'

  // Filtered device options for the picker
  const filteredDevices = deviceOptions.filter((d) => {
    if (!deviceSearchQuery) return true
    const q = deviceSearchQuery.toLowerCase()
    return (
      d.model.toLowerCase().includes(q) ||
      d.storage_capacity.toLowerCase().includes(q) ||
      d.series.toLowerCase().includes(q) ||
      d.grade.toLowerCase().includes(q)
    )
  })

  // ---------------------------------------------------------------------------
  // Loading state
  // ---------------------------------------------------------------------------

  if (loading) {
    return (
      <div className="inventory-panel" style={{ minHeight: 400 }}>
        <div
          style={{
            padding: '64px 20px',
            textAlign: 'center',
            color: '#8994a2',
            fontSize: 9,
          }}
        >
          Loading quotation…
        </div>
      </div>
    )
  }

  if (error || !quotation) {
    return (
      <div className="inventory-panel" style={{ minHeight: 300 }}>
        <div style={{ padding: '24px 20px' }}>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 4,
                background: 'none',
                border: 'none',
                cursor: 'pointer',
                fontSize: 9,
                color: '#5b6e82',
                marginBottom: 16,
              }}
            >
              <ArrowLeft size={12} /> Back
            </button>
          )}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              color: '#ef4444',
              fontSize: 10,
              padding: '12px 16px',
              background: '#fef2f2',
              borderRadius: 6,
              border: '1px solid #fecaca',
            }}
          >
            <AlertCircle size={14} />
            {error ?? 'Quotation not found'}
          </div>
        </div>
      </div>
    )
  }

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------

  return (
    <>
      <div className="inventory-panel">
        {/* ── Header ───────────────────────────────────────────── */}
        <div
          style={{
            padding: '14px 18px',
            borderBottom: '1px solid #e4e8ed',
            display: 'flex',
            alignItems: 'flex-start',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          {/* Back button */}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 4,
                background: 'none',
                border: 'none',
                cursor: 'pointer',
                fontSize: 9,
                color: '#5b6e82',
                marginTop: 2,
                flexShrink: 0,
              }}
            >
              <ArrowLeft size={12} /> Back
            </button>
          )}

          {/* Title block */}
          <div style={{ flex: 1, minWidth: 0 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                flexWrap: 'wrap',
                marginBottom: 2,
              }}
            >
              <span
                style={{
                  fontFamily: 'monospace',
                  fontSize: 13,
                  fontWeight: 700,
                  color: '#1a2332',
                }}
              >
                {quotation.reference}
              </span>
              <span style={{ fontSize: 9, color: '#8994a2' }}>v{quotation.version}</span>
              <StatusBadge status={quotation.status} />
              <ApprovalBadge
                approvedBy={quotation.approved_by}
                totalNgn={quotation.total_ngn}
                approvalLimit={approvalLimit}
              />
            </div>
            <div style={{ fontSize: 8, color: '#8994a2' }}>
              {quotation.lead
                ? `${quotation.lead.full_name} · ${quotation.lead.business_name}`
                : '—'}
              {quotation.validity_expires_at && (
                <>
                  {' · '}
                  <span>
                    {isLocked ? 'Expired' : 'Valid until'}{' '}
                    {formatDate(quotation.validity_expires_at)}
                  </span>
                </>
              )}
            </div>
          </div>

          {/* Action buttons */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 7,
              flexShrink: 0,
              flexWrap: 'wrap',
            }}
          >
            {/* Version history */}
            <button
              type="button"
              className="admin-button subtle"
              onClick={() => setShowVersionDrawer(true)}
              style={{ display: 'flex', alignItems: 'center', gap: 5 }}
              title="View version history"
            >
              <History size={11} />
              History ({quotation.version_history_count})
            </button>

            {/* Generate / open document */}
            <button
              type="button"
              className="admin-button subtle"
              disabled={generatingPdf}
              onClick={handleGeneratePdf}
              style={{ display: 'flex', alignItems: 'center', gap: 5 }}
              title={quotation.pdf_url ? 'Regenerate shareable link' : 'Generate shareable link'}
            >
              <FileText size={11} />
              {generatingPdf
                ? 'Generating…'
                : quotation.pdf_url
                ? 'Regenerate link'
                : 'Generate link'}
            </button>

            {/* Share buttons — shown once a link exists */}
            {quotation.pdf_url && (
              <>
                <a
                  href={quotation.pdf_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="admin-button subtle"
                  style={{ display: 'flex', alignItems: 'center', gap: 5 }}
                  title="Open quotation page"
                >
                  <FileText size={11} />
                  Open
                </a>
                <button
                  type="button"
                  className="admin-button subtle"
                  onClick={handleCopyLink}
                  style={{ display: 'flex', alignItems: 'center', gap: 5 }}
                  title={quotation.pdf_url}
                >
                  Copy link
                </button>
                <button
                  type="button"
                  className="admin-button subtle"
                  onClick={handleShareWhatsApp}
                  style={{ display: 'flex', alignItems: 'center', gap: 5, color: '#25d366' }}
                  title={quotation.lead?.phone
                    ? `Send to ${quotation.lead.phone} via WhatsApp`
                    : 'Share via WhatsApp (no phone number on file)'}
                >
                  WhatsApp{quotation.lead?.phone ? ` · ${quotation.lead.phone}` : ''}
                </button>
                <button
                  type="button"
                  className="admin-button subtle"
                  onClick={handleShareEmail}
                  style={{ display: 'flex', alignItems: 'center', gap: 5 }}
                  title={quotation.lead?.email
                    ? `Send to ${quotation.lead.email}`
                    : 'Share via Email'}
                >
                  Email{quotation.lead?.email ? ` · ${quotation.lead.email}` : ''}
                </button>
              </>
            )}

            {/* Approve */}
            {canApprove && needsApproval && (
              <button
                type="button"
                className="admin-button subtle"
                disabled={approving}
                onClick={handleApprove}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 5,
                  borderColor: '#bbf7d0',
                  color: '#15803d',
                }}
              >
                <CheckCircle size={11} />
                {approving ? 'Approving…' : 'Approve'}
              </button>
            )}

            {/* Send — gated by approval */}
            {canSend && (
              <button
                type="button"
                className="admin-button primary"
                disabled={sending || needsApproval || isDirty}
                onClick={handleSend}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 5,
                  opacity: needsApproval || isDirty ? 0.5 : 1,
                  cursor: needsApproval || isDirty ? 'not-allowed' : 'pointer',
                }}
                title={
                  needsApproval
                    ? 'Approval required before sending'
                    : isDirty
                    ? 'Save changes before sending'
                    : 'Send quotation to buyer'
                }
              >
                <Send size={11} />
                {sending ? 'Sending…' : 'Send to buyer'}
              </button>
            )}
          </div>
        </div>

        {/* ── Approval gate notice ──────────────────────────────── */}
        {needsApproval && (
          <div
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: 10,
              padding: '10px 18px',
              background: '#fffbeb',
              borderBottom: '1px solid #fde68a',
              fontSize: 9,
              color: '#92400e',
            }}
          >
            <AlertCircle size={12} style={{ flexShrink: 0, marginTop: 1 }} />
            <div>
              <strong>Approval required.</strong> This quotation total (
              {formatNgn(quotation.total_ngn)}) exceeds the approval limit (
              {formatNgn(approvalLimit)}). An Approver or Super Admin must approve before
              this quotation can be sent.
            </div>
          </div>
        )}

        {/* ── Line-item editor ─────────────────────────────────── */}
        <div style={{ padding: '16px 18px' }}>
          {/* Section label */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 10,
            }}
          >
            <div
              style={{
                fontSize: 9,
                fontWeight: 700,
                color: '#8994a2',
                textTransform: 'uppercase',
                letterSpacing: '0.08em',
              }}
            >
              Line items
            </div>
            {canEdit && (
              <button
                type="button"
                className="admin-button subtle"
                onClick={() => setShowDevicePicker(true)}
                style={{ display: 'flex', alignItems: 'center', gap: 5 }}
              >
                <Plus size={11} />
                Add device
              </button>
            )}
          </div>

          {/* Lines table */}
          <div
            style={{
              border: '1px solid #e4e8ed',
              borderRadius: 6,
              overflow: 'hidden',
            }}
          >
            {/* Table header */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: canEdit
                  ? '2fr 0.6fr 0.9fr 0.7fr 0.9fr 32px'
                  : '2fr 0.6fr 0.9fr 0.7fr 0.9fr',
                gap: 8,
                padding: '7px 12px',
                background: '#fbfcfd',
                borderBottom: '1px solid #e4e8ed',
                fontSize: 7,
                fontWeight: 700,
                letterSpacing: '0.08em',
                color: '#8994a2',
                textTransform: 'uppercase',
              }}
            >
              <span>Device</span>
              <span>Grade</span>
              <span style={{ textAlign: 'right' }}>Base price</span>
              <span style={{ textAlign: 'center' }}>Qty</span>
              <span style={{ textAlign: 'right' }}>Line total</span>
              {canEdit && <span />}
            </div>

            {/* Empty state */}
            {editLines.length === 0 && (
              <div
                style={{
                  padding: '24px',
                  textAlign: 'center',
                  fontSize: 9,
                  color: '#c0c8d2',
                }}
              >
                No device lines. {canEdit && 'Click "Add device" to add one.'}
              </div>
            )}

            {/* Line rows */}
            {editLines.map((line, index) => {
              // Look up the saved line for applied_discount_pct display
              const savedLine = quotation.lines?.find(
                (l) => l.device_id === line.device_id
              )
              const discountPct = savedLine?.applied_discount_pct ?? 0
              const unitPrice = savedLine?.unit_price_ngn ?? line.base_price_ngn
              const lineTotal = unitPrice * line.quantity

              return (
                <div
                  key={`${line.device_id}-${index}`}
                  style={{
                    display: 'grid',
                    gridTemplateColumns: canEdit
                      ? '2fr 0.6fr 0.9fr 0.7fr 0.9fr 32px'
                      : '2fr 0.6fr 0.9fr 0.7fr 0.9fr',
                    gap: 8,
                    padding: '10px 12px',
                    borderBottom:
                      index < editLines.length - 1 ? '1px solid #f0f2f5' : 'none',
                    alignItems: 'center',
                    fontSize: 9,
                    color: '#637087',
                  }}
                >
                  {/* Device name */}
                  <span>
                    <strong style={{ display: 'block', fontSize: 10, color: '#273a5a' }}>
                      {line.model}
                    </strong>
                    <small style={{ color: '#8994a2' }}>{line.storage_capacity}</small>
                  </span>

                  {/* Grade */}
                  <span>
                    <em className="grade-badge">{line.grade}</em>
                  </span>

                  {/* Base price with discount preview */}
                  <span style={{ textAlign: 'right' }}>
                    <span style={{ color: '#1a2332' }}>{formatNgn(line.base_price_ngn)}</span>
                    {discountPct > 0 && (
                      <em
                        style={{
                          display: 'block',
                          fontStyle: 'normal',
                          fontSize: 7,
                          color: '#22c55e',
                          marginTop: 1,
                        }}
                      >
                        -{discountPct}% tier discount → {formatNgn(unitPrice)}
                      </em>
                    )}
                  </span>

                  {/* Quantity input (editable) or readonly */}
                  <span style={{ textAlign: 'center' }}>
                    {canEdit ? (
                      <input
                        type="number"
                        value={line.quantity}
                        min={1}
                        onChange={(e) =>
                          updateLineQuantity(index, Math.max(1, parseInt(e.target.value, 10) || 1))
                        }
                        style={{
                          width: 60,
                          border: '1px solid #d8dde5',
                          borderRadius: 3,
                          padding: '4px 6px',
                          fontSize: 10,
                          textAlign: 'center',
                          color: '#162544',
                          background: 'white',
                          outline: 'none',
                        }}
                        aria-label={`Quantity for ${line.model}`}
                      />
                    ) : (
                      <strong style={{ color: '#1a2332' }}>{line.quantity}</strong>
                    )}
                  </span>

                  {/* Line total */}
                  <span style={{ textAlign: 'right' }}>
                    <strong style={{ color: '#1a2332', fontSize: 10 }}>
                      {formatNgn(isDirty ? lineTotal : (savedLine?.line_total_ngn ?? lineTotal))}
                    </strong>
                  </span>

                  {/* Remove button */}
                  {canEdit && (
                    <span>
                      <button
                        type="button"
                        onClick={() => removeLine(index)}
                        style={{
                          background: 'none',
                          border: 'none',
                          cursor: 'pointer',
                          color: '#a0abb8',
                          display: 'flex',
                          alignItems: 'center',
                          padding: 4,
                        }}
                        aria-label={`Remove ${line.model}`}
                        title="Remove line"
                      >
                        <Trash2 size={12} />
                      </button>
                    </span>
                  )}
                </div>
              )
            })}

            {/* Total row */}
            {editLines.length > 0 && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'flex-end',
                  gap: 12,
                  padding: '10px 12px',
                  borderTop: '2px solid #e4e8ed',
                  background: '#fafbfc',
                }}
              >
                <span
                  style={{
                    fontSize: 9,
                    fontWeight: 700,
                    color: '#8994a2',
                    textTransform: 'uppercase',
                    letterSpacing: '0.07em',
                  }}
                >
                  Grand total
                </span>
                <span
                  style={{
                    fontSize: 14,
                    fontWeight: 700,
                    color: '#1a2332',
                    letterSpacing: '-0.03em',
                  }}
                >
                  {formatNgn(quotation.total_ngn)}
                </span>
                {quotation.total_ngn > approvalLimit && (
                  <em
                    style={{
                      fontStyle: 'normal',
                      fontSize: 8,
                      color: '#f59e0b',
                      background: '#fffbeb',
                      border: '1px solid #fde68a',
                      padding: '1px 5px',
                      borderRadius: 3,
                    }}
                  >
                    Above approval limit
                  </em>
                )}
              </div>
            )}
          </div>

          {/* Save / discard unsaved changes */}
          {canEdit && isDirty && (
            <div
              style={{
                display: 'flex',
                justifyContent: 'flex-end',
                gap: 7,
                marginTop: 12,
              }}
            >
              <button
                type="button"
                className="admin-button subtle"
                disabled={saving}
                onClick={() => {
                  // Revert to saved lines
                  const lines: EditLine[] = (quotation.lines ?? []).map((l) => ({
                    device_id: l.device_id,
                    quantity: l.quantity,
                    model: l.device?.model ?? 'Unknown device',
                    storage_capacity: l.device?.storage_capacity ?? '',
                    grade: l.device?.grade ?? '',
                    base_price_ngn: l.device?.price_ngn ?? l.unit_price_ngn,
                  }))
                  setEditLines(lines)
                  setIsDirty(false)
                }}
              >
                Discard changes
              </button>
              <button
                type="button"
                className="admin-button primary"
                disabled={saving || editLines.length === 0}
                onClick={handleSave}
                style={{ display: 'flex', alignItems: 'center', gap: 5 }}
              >
                {saving ? 'Saving…' : 'Save changes'}
              </button>
            </div>
          )}
        </div>

        {/* ── Metadata footer ──────────────────────────────────── */}
        <div
          style={{
            padding: '12px 18px',
            borderTop: '1px solid #e4e8ed',
            display: 'flex',
            gap: 24,
            flexWrap: 'wrap',
            fontSize: 8,
            color: '#8994a2',
          }}
        >
          <span>
            Created:{' '}
            <strong style={{ color: '#3d4f68' }}>{formatDateTime(quotation.created_at)}</strong>
          </span>
          <span>
            Updated:{' '}
            <strong style={{ color: '#3d4f68' }}>{formatDateTime(quotation.updated_at)}</strong>
          </span>
          {quotation.sent_at && (
            <span>
              Sent:{' '}
              <strong style={{ color: '#3d4f68' }}>{formatDateTime(quotation.sent_at)}</strong>
            </span>
          )}
          {quotation.accepted_at && (
            <span>
              Accepted:{' '}
              <strong style={{ color: '#3d4f68' }}>
                {formatDateTime(quotation.accepted_at)}
              </strong>
            </span>
          )}
          <span>
            Validity:{' '}
            <strong style={{ color: '#3d4f68' }}>
              {formatDate(quotation.validity_expires_at)}
            </strong>
          </span>
        </div>
      </div>

      {/* ── Device picker modal ───────────────────────────────── */}
      {showDevicePicker && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 50,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {/* Backdrop */}
          <div
            style={{
              position: 'absolute',
              inset: 0,
              background: 'rgba(7, 27, 70, 0.3)',
            }}
            onClick={() => {
              setShowDevicePicker(false)
              setDeviceSearchQuery('')
            }}
          />

          {/* Modal */}
          <div
            style={{
              position: 'relative',
              width: 540,
              maxWidth: 'calc(100vw - 32px)',
              maxHeight: '80vh',
              background: '#fff',
              borderRadius: 8,
              border: '1px solid #e4e8ed',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
            }}
          >
            {/* Modal header */}
            <div
              style={{
                padding: '14px 18px',
                borderBottom: '1px solid #e4e8ed',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <div
                style={{ fontSize: 11, fontWeight: 700, color: '#1a2332' }}
              >
                Add device to quotation
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowDevicePicker(false)
                  setDeviceSearchQuery('')
                }}
                style={{
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  color: '#8994a2',
                  display: 'flex',
                  alignItems: 'center',
                  padding: 4,
                }}
                aria-label="Close device picker"
              >
                <X size={14} />
              </button>
            </div>

            {/* Search */}
            <div
              style={{
                padding: '10px 18px',
                borderBottom: '1px solid #e4e8ed',
              }}
            >
              <input
                type="text"
                autoFocus
                value={deviceSearchQuery}
                onChange={(e) => setDeviceSearchQuery(e.target.value)}
                placeholder="Search model, storage, grade…"
                style={{
                  width: '100%',
                  border: '1px solid #d8dde5',
                  borderRadius: 4,
                  padding: '8px 10px',
                  fontSize: 11,
                  color: '#162544',
                  outline: 'none',
                }}
              />
            </div>

            {/* Device list */}
            <div style={{ overflow: 'auto', flex: 1 }}>
              {devicesLoading && (
                <div
                  style={{
                    padding: '24px',
                    textAlign: 'center',
                    fontSize: 9,
                    color: '#8994a2',
                  }}
                >
                  Loading devices…
                </div>
              )}

              {!devicesLoading && filteredDevices.length === 0 && (
                <div
                  style={{
                    padding: '24px',
                    textAlign: 'center',
                    fontSize: 9,
                    color: '#c0c8d2',
                  }}
                >
                  No active devices found.
                </div>
              )}

              {!devicesLoading &&
                filteredDevices.map((device) => {
                  const alreadyAdded = editLines.some((l) => l.device_id === device.id)
                  return (
                    <button
                      key={device.id}
                      type="button"
                      disabled={alreadyAdded}
                      onClick={() => addDeviceToLines(device)}
                      style={{
                        width: '100%',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '10px 18px',
                        border: 'none',
                        borderBottom: '1px solid #f0f2f5',
                        background: alreadyAdded ? '#f7f8fa' : 'white',
                        cursor: alreadyAdded ? 'not-allowed' : 'pointer',
                        textAlign: 'left',
                        opacity: alreadyAdded ? 0.5 : 1,
                      }}
                    >
                      <div>
                        <div style={{ fontSize: 10, fontWeight: 600, color: '#1a2332' }}>
                          {device.model}{' '}
                          <span style={{ color: '#8994a2', fontWeight: 400 }}>
                            {device.storage_capacity}
                          </span>
                        </div>
                        <div style={{ fontSize: 8, color: '#8994a2', marginTop: 2 }}>
                          {device.series} · Grade {device.grade} · {device.quantity_available} available
                        </div>
                      </div>
                      <div style={{ textAlign: 'right', flexShrink: 0 }}>
                        <div style={{ fontSize: 10, fontWeight: 700, color: '#1a2332' }}>
                          {formatNgn(device.price_ngn)}
                        </div>
                        {alreadyAdded && (
                          <div style={{ fontSize: 7, color: '#8994a2', marginTop: 1 }}>
                            Already added
                          </div>
                        )}
                      </div>
                    </button>
                  )
                })}
            </div>
          </div>
        </div>
      )}

      {/* ── Version history drawer ────────────────────────────── */}
      {showVersionDrawer && (
        <VersionHistoryDrawer
          quotationId={quotation.id}
          currentVersion={quotation.version}
          onClose={() => setShowVersionDrawer(false)}
        />
      )}
    </>
  )
}
