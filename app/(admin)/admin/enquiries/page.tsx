import { createServerClient } from '@/lib/supabase/server'
import type { Enquiry } from '@/lib/admin-data'

/**
 * Enquiries page — Server Component.
 * Fetches all enquiries server-side and renders a filterable table.
 * Requirements: 6.7
 */

function formatDate(iso: string): string {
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

function StatusBadge({ status }: { status: Enquiry['status'] }) {
  const colorMap: Record<Enquiry['status'], string> = {
    New: '#3b82f6',
    Linked: '#22c55e',
    Archived: '#8b95a4',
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

export default async function EnquiriesPage() {
  const supabase = createServerClient()

  const { data: enquiries, error } = await supabase
    .from('enquiries')
    .select('*')
    .order('submitted_at', { ascending: false })
    .limit(50)

  if (error) {
    console.error('[EnquiriesPage] Supabase error:', error.message)
  }

  const rows: Enquiry[] = enquiries ?? []

  return (
    <div className="inventory-panel">
      {/* Table */}
      <div className="data-table">
        <div className="data-row data-head">
          <span>REFERENCE</span>
          <span>BUYER</span>
          <span>COMPANY</span>
          <span>STATUS</span>
          <span>DEVICES</span>
          <span>COUNTRY</span>
          <span>SUBMITTED</span>
        </div>

        {rows.length === 0 ? (
          <div
            style={{
              padding: '32px 16px',
              textAlign: 'center',
              color: '#8994a2',
              fontSize: 9,
            }}
          >
            No enquiries found.
          </div>
        ) : (
          rows.map((enq) => (
            <div key={enq.id} className="data-row">
              <span className="mono" style={{ fontFamily: 'monospace', fontSize: 9 }}>
                {enq.reference}
              </span>
              <span className="device-name">
                <b>{enq.full_name}</b>
                <small>{enq.email}</small>
              </span>
              <span>{enq.business_name}</span>
              <span>
                <StatusBadge status={enq.status} />
              </span>
              <span style={{ fontSize: 9 }}>
                {enq.device_lines.length} line{enq.device_lines.length !== 1 ? 's' : ''}
              </span>
              <span style={{ fontSize: 9, color: '#8994a2' }}>{enq.country}</span>
              <span style={{ fontSize: 9, color: '#8994a2' }}>
                {formatDate(enq.submitted_at)}
              </span>
            </div>
          ))
        )}
      </div>

      {/* Footer note */}
      <div className="table-foot">
        <span>
          {rows.length === 0
            ? 'No enquiries'
            : `Showing ${rows.length} most recent enquiry${rows.length !== 1 ? 's' : ''}`}
        </span>
      </div>
    </div>
  )
}
