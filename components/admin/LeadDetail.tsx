'use client'

import { useCallback, useEffect, useState } from 'react'
import { ArrowLeft, Clock, CheckCircle, AlertCircle, Plus } from 'lucide-react'
import { toast } from 'sonner'
import type { Lead, Enquiry, Quotation } from '@/lib/admin-data'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface LeadStatusHistoryEntry {
  id: string
  lead_id: string
  previous_status: string | null
  new_status: string
  changed_by: string | null
  changed_at: string
}

interface LeadDetailData extends Lead {
  enquiries: Enquiry[]
  quotations: Quotation[]
  status_history: LeadStatusHistoryEntry[]
}

const LEAD_STATUSES = [
  'New',
  'In Review',
  'Qualified',
  'Nurturing',
  'Converted',
  'Lost',
] as const

type LeadStatus = (typeof LEAD_STATUSES)[number]

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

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

function StatusBadge({ status }: { status: string }) {
  const colorMap: Record<string, string> = {
    New: '#3b82f6',
    'In Review': '#f59e0b',
    Qualified: '#8b5cf6',
    Nurturing: '#06b6d4',
    Converted: '#22c55e',
    Lost: '#ef4444',
    // Enquiry statuses
    Linked: '#22c55e',
    Archived: '#8b95a4',
    // Quotation statuses
    Draft: '#8b95a4',
    'Pending Approval': '#f59e0b',
    Approved: '#3b82f6',
    Sent: '#8b5cf6',
    Accepted: '#22c55e',
    Expired: '#ef4444',
    Cancelled: '#ef4444',
  }
  const color = colorMap[status] ?? '#8b95a4'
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
        padding: '2px 6px',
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

// ---------------------------------------------------------------------------
// Create Quotation button — calls POST /api/quotations for this lead,
// automatically pulling device lines from the lead's most recent enquiry.
// ---------------------------------------------------------------------------

function CreateQuotationButton({ leadId, onCreated }: { leadId: string; onCreated: () => void }) {
  const [loading, setLoading] = useState(false)

  async function handleCreate() {
    setLoading(true)
    try {
      const res = await fetch('/api/quotations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lead_id: leadId }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error ?? 'Failed to create quotation')
      toast.success(`Quotation ${data.reference} created as Draft`)
      onCreated()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to create quotation')
    } finally {
      setLoading(false)
    }
  }

  return (
    <button
      type="button"
      onClick={handleCreate}
      disabled={loading}
      style={{
        display: 'inline-flex', alignItems: 'center', gap: 5,
        padding: '4px 10px', borderRadius: 4,
        background: '#eaf2fc', color: '#1a6dd7',
        border: '1px solid #c5d4e8',
        fontSize: 9, fontWeight: 600,
        cursor: loading ? 'not-allowed' : 'pointer',
        opacity: loading ? 0.6 : 1,
      }}
    >
      <Plus size={10} />
      {loading ? 'Creating…' : 'Create quotation'}
    </button>
  )
}

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

interface Props {
  leadId: string
  onClose: () => void
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function LeadDetail({ leadId, onClose }: Props) {
  const [lead, setLead] = useState<LeadDetailData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [changingStatus, setChangingStatus] = useState(false)
  const [selectedStatus, setSelectedStatus] = useState<LeadStatus | ''>('')

  // ---------------------------------------------------------------------------
  // Fetch lead data
  // ---------------------------------------------------------------------------

  const fetchLeadData = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      // Fetch lead details, enquiries, quotations, and status history in parallel
      const [leadRes, enquiriesRes, quotationsRes, historyRes] = await Promise.all([
        fetch(`/api/leads/${leadId}`),
        fetch(`/api/enquiries?lead_id=${leadId}&limit=50`),
        fetch(`/api/quotations?lead_id=${leadId}`).catch(() => null),
        fetch(`/api/leads/${leadId}/history`).catch(() => null),
      ])

      if (!leadRes.ok) {
        throw new Error('Lead not found')
      }

      const leadData: Lead = await leadRes.json()

      // Enquiries linked to this lead
      let enquiries: Enquiry[] = []
      if (enquiriesRes.ok) {
        const enqData = await enquiriesRes.json()
        enquiries = enqData.enquiries ?? []
      }

      // Quotations linked to this lead
      let quotations: Quotation[] = []
      if (quotationsRes?.ok) {
        const rawQuotations = await quotationsRes.json()
        quotations = Array.isArray(rawQuotations) ? rawQuotations : (rawQuotations.quotations ?? [])
      }

      // Status history
      let status_history: LeadStatusHistoryEntry[] = []
      if (historyRes?.ok) {
        status_history = await historyRes.json()
      }

      setLead({ ...leadData, enquiries, quotations, status_history })
      setSelectedStatus(leadData.status)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load lead')
    } finally {
      setLoading(false)
    }
  }, [leadId])

  useEffect(() => {
    fetchLeadData()
  }, [fetchLeadData])

  // ---------------------------------------------------------------------------
  // Status change handler
  // ---------------------------------------------------------------------------

  async function handleStatusChange() {
    if (!lead || !selectedStatus || selectedStatus === lead.status) return

    setChangingStatus(true)
    try {
      const res = await fetch(`/api/leads/${leadId}/status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ new_status: selectedStatus }),
      })

      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        throw new Error(data.error ?? 'Failed to update status')
      }

      toast.success(`Lead status updated to "${selectedStatus}"`)
      // Refresh lead data to show updated history
      await fetchLeadData()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to update status')
    } finally {
      setChangingStatus(false)
    }
  }

  // ---------------------------------------------------------------------------
  // Loading / error states
  // ---------------------------------------------------------------------------

  if (loading) {
    return (
      <div className="inventory-panel" style={{ minHeight: 300 }}>
        <div style={{ padding: '48px 16px', textAlign: 'center', color: '#8994a2', fontSize: 9 }}>
          Loading lead details…
        </div>
      </div>
    )
  }

  if (error || !lead) {
    return (
      <div className="inventory-panel" style={{ minHeight: 300 }}>
        <div style={{ padding: '24px 16px' }}>
          <button
            type="button"
            onClick={onClose}
            style={{ display: 'flex', alignItems: 'center', gap: 4, background: 'none', border: 'none', cursor: 'pointer', fontSize: 9, color: '#5b6e82', marginBottom: 16 }}
          >
            <ArrowLeft size={12} /> Back to leads
          </button>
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
            {error ?? 'Lead not found'}
          </div>
        </div>
      </div>
    )
  }

  // ---------------------------------------------------------------------------
  // Render detail
  // ---------------------------------------------------------------------------

  return (
    <div className="inventory-panel">
      {/* Header */}
      <div
        style={{
          padding: '12px 16px',
          borderBottom: '1px solid #e4e8ed',
          display: 'flex',
          alignItems: 'flex-start',
          gap: 12,
        }}
      >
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

        <div style={{ flex: 1 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 2 }}>
            <h2 style={{ fontSize: 13, fontWeight: 700, margin: 0 }}>{lead.full_name}</h2>
            <StatusBadge status={lead.status} />
            {lead.score !== null && (
              <span
                style={{
                  fontSize: 9,
                  fontWeight: 700,
                  color: lead.score >= 70 ? '#22c55e' : lead.score >= 40 ? '#f59e0b' : '#ef4444',
                }}
              >
                Score: {lead.score}
              </span>
            )}
          </div>
          <div style={{ fontSize: 9, color: '#8994a2' }}>
            {lead.business_name} · {lead.email}
            {lead.phone ? ` · ${lead.phone}` : ''}
            {lead.country ? ` · ${lead.country}` : ''}
          </div>
        </div>

        {/* Status change control */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
          <label
            htmlFor="lead-status-select"
            style={{ fontSize: 8, color: '#8994a2', textTransform: 'uppercase', letterSpacing: '0.05em' }}
          >
            Change status
          </label>
          <select
            id="lead-status-select"
            value={selectedStatus}
            onChange={(e) => setSelectedStatus(e.target.value as LeadStatus)}
            style={{
              fontSize: 9,
              padding: '3px 6px',
              border: '1px solid #c5d4e8',
              borderRadius: 4,
              background: '#fff',
              color: '#1a2332',
            }}
          >
            {LEAD_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={changingStatus || selectedStatus === lead.status}
            onClick={handleStatusChange}
            style={{
              fontSize: 9,
              padding: '3px 10px',
              background: '#eaf2fc',
              color: '#1a6dd7',
              border: '1px solid #c5d4e8',
              borderRadius: 4,
              cursor: changingStatus || selectedStatus === lead.status ? 'not-allowed' : 'pointer',
              opacity: changingStatus || selectedStatus === lead.status ? 0.5 : 1,
            }}
          >
            {changingStatus ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>

      {/* Body — 2-column layout */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: '1fr 1fr',
          gap: 0,
          minHeight: 400,
        }}
      >
        {/* Left column: Status timeline */}
        <div
          style={{
            borderRight: '1px solid #e4e8ed',
            padding: '16px',
          }}
        >
          <h3
            style={{
              fontSize: 10,
              fontWeight: 700,
              color: '#5b6e82',
              textTransform: 'uppercase',
              letterSpacing: '0.08em',
              margin: '0 0 12px',
            }}
          >
            Status History
          </h3>

          {lead.status_history.length === 0 ? (
            <div style={{ fontSize: 9, color: '#c0c8d2', textAlign: 'center', paddingTop: 16 }}>
              No status changes recorded yet.
            </div>
          ) : (
            <div style={{ position: 'relative' }}>
              {/* Timeline line */}
              <div
                style={{
                  position: 'absolute',
                  left: 7,
                  top: 8,
                  bottom: 0,
                  width: 1,
                  background: '#e4e8ed',
                }}
              />
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {lead.status_history
                  .slice()
                  .sort(
                    (a, b) =>
                      new Date(b.changed_at).getTime() - new Date(a.changed_at).getTime()
                  )
                  .map((entry) => (
                    <div
                      key={entry.id}
                      style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}
                    >
                      {/* Timeline dot */}
                      <div
                        style={{
                          width: 15,
                          height: 15,
                          borderRadius: '50%',
                          background: '#eaf2fc',
                          border: '2px solid #c5d4e8',
                          flexShrink: 0,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          position: 'relative',
                          zIndex: 1,
                        }}
                      >
                        <CheckCircle size={8} color="#3b82f6" />
                      </div>
                      <div style={{ flex: 1 }}>
                        <div
                          style={{
                            fontSize: 9,
                            fontWeight: 600,
                            color: '#1a2332',
                            marginBottom: 1,
                          }}
                        >
                          {entry.previous_status ? (
                            <>
                              <span style={{ color: '#8994a2' }}>{entry.previous_status}</span>
                              {' → '}
                              <span style={{ color: '#1a6dd7' }}>{entry.new_status}</span>
                            </>
                          ) : (
                            <span style={{ color: '#1a6dd7' }}>Set to {entry.new_status}</span>
                          )}
                        </div>
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 4,
                            fontSize: 8,
                            color: '#8994a2',
                          }}
                        >
                          <Clock size={9} />
                          {formatDateTime(entry.changed_at)}
                        </div>
                      </div>
                    </div>
                  ))}
              </div>
            </div>
          )}
        </div>

        {/* Right column: Enquiries + Quotations */}
        <div style={{ padding: '16px' }}>
          {/* Linked Enquiries */}
          <div style={{ marginBottom: 24 }}>
            <h3
              style={{
                fontSize: 10,
                fontWeight: 700,
                color: '#5b6e82',
                textTransform: 'uppercase',
                letterSpacing: '0.08em',
                margin: '0 0 10px',
              }}
            >
              Enquiries ({lead.enquiry_count})
            </h3>

            {lead.enquiries.length === 0 ? (
              <div style={{ fontSize: 9, color: '#c0c8d2' }}>No enquiries linked.</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {lead.enquiries.map((enq) => (
                  <div
                    key={enq.id}
                    style={{
                      padding: '8px 10px',
                      border: '1px solid #e4e8ed',
                      borderRadius: 6,
                      background: '#fafbfc',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        marginBottom: 2,
                      }}
                    >
                      <span
                        style={{
                          fontFamily: 'monospace',
                          fontSize: 9,
                          fontWeight: 700,
                          color: '#1a2332',
                        }}
                      >
                        {enq.reference}
                      </span>
                      <StatusBadge status={enq.status} />
                    </div>
                    <div style={{ fontSize: 8, color: '#8994a2' }}>
                      {enq.device_lines.length} device line{enq.device_lines.length !== 1 ? 's' : ''} ·{' '}
                      {enq.country} · {formatDate(enq.submitted_at)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Linked Quotations */}
          <div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
              <h3
                style={{
                  fontSize: 10,
                  fontWeight: 700,
                  color: '#5b6e82',
                  textTransform: 'uppercase',
                  letterSpacing: '0.08em',
                  margin: 0,
                }}
              >
                Quotations ({lead.quotations.length})
              </h3>
              <CreateQuotationButton leadId={lead.id} onCreated={fetchLeadData} />
            </div>

            {lead.quotations.length === 0 ? (
              <div style={{ fontSize: 9, color: '#c0c8d2' }}>No quotations yet.</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {lead.quotations.map((quot) => (
                  <div
                    key={quot.id}
                    style={{
                      padding: '8px 10px',
                      border: '1px solid #e4e8ed',
                      borderRadius: 6,
                      background: '#fafbfc',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        marginBottom: 2,
                      }}
                    >
                      <span
                        style={{
                          fontFamily: 'monospace',
                          fontSize: 9,
                          fontWeight: 700,
                          color: '#1a2332',
                        }}
                      >
                        {quot.reference}
                      </span>
                      <StatusBadge status={quot.status} />
                    </div>
                    <div style={{ fontSize: 8, color: '#8994a2' }}>
                      v{quot.version} · ₦{(quot.total_ngn).toLocaleString('en-NG')} ·{' '}
                      {formatDate(quot.created_at)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
