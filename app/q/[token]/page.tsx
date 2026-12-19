import { notFound } from 'next/navigation'
import { createServerClient } from '@/lib/supabase/server'

/**
 * Public quotation view — /q/[token]
 *
 * Renders a printable quotation page. No authentication required —
 * the accept_token in the URL acts as the shared secret.
 */

type Props = { params: Promise<{ token: string }> }

function formatNgn(n: number) {
  return `₦${n.toLocaleString('en-NG')}`
}

function formatDate(iso: string | null) {
  if (!iso) return '—'
  return new Date(iso).toLocaleDateString('en-GB', {
    day: '2-digit', month: 'long', year: 'numeric',
  })
}

export async function generateMetadata({ params }: Props) {
  const { token } = await params
  return { title: `Quotation · Boadel Mobile Wholesale`, robots: 'noindex' }
}

export default async function QuotationViewPage({ params }: Props) {
  const { token } = await params

  if (!token || token.length < 10) notFound()

  const supabase = createServerClient()

  const { data: quotation, error } = await supabase
    .from('quotations')
    .select(`
      *,
      lines:quotation_lines(
        *,
        device:devices(id, model, storage_capacity, series, grade)
      ),
      lead:leads(id, full_name, business_name, email, phone, country)
    `)
    .eq('accept_token', token)
    .single()

  if (error || !quotation) notFound()

  type Line = {
    device_id: string
    quantity: number
    unit_price_ngn: number
    applied_discount_pct: number
    line_total_ngn: number
    device: { model: string; storage_capacity: string; grade: string } | null
  }

  const lead = quotation.lead as {
    full_name: string; business_name: string; email: string;
    phone: string | null; country: string | null
  } | null

  const lines = (quotation.lines ?? []) as Line[]

  const isExpired =
    quotation.validity_expires_at &&
    new Date(quotation.validity_expires_at) < new Date()

  return (
    <html lang="en">
      <head>
        <meta charSet="UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{`Quotation ${quotation.reference} · Boadel Mobile`}</title>
        <style>{`
          *{box-sizing:border-box;margin:0;padding:0}
          body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;
            font-size:13px;color:#273a5a;background:#f4f7fb;min-height:100vh;padding:32px 16px}
          .page{max-width:760px;margin:0 auto;background:#fff;border-radius:10px;
            box-shadow:0 4px 24px rgba(7,27,70,.1);overflow:hidden}
          .header{background:#021759;padding:28px 32px;display:flex;justify-content:space-between;align-items:flex-start}
          .logo{color:#fff;font-size:20px;font-weight:700;letter-spacing:-0.04em}
          .logo span{color:#5b9af5}
          .ref{text-align:right;color:#fff}
          .ref h2{font-size:22px;font-weight:700;letter-spacing:-0.03em;margin-bottom:4px}
          .ref p{font-size:11px;color:rgba(255,255,255,.6)}
          .ref .validity{margin-top:6px;font-size:11px;
            background:rgba(255,255,255,.12);display:inline-block;
            padding:3px 10px;border-radius:4px}
          .body{padding:28px 32px}
          .meta{display:grid;grid-template-columns:1fr 1fr;gap:24px;margin-bottom:28px}
          .meta-box h3{font-size:9px;font-weight:700;letter-spacing:.1em;
            color:#8994a2;text-transform:uppercase;margin-bottom:8px}
          .meta-box p{font-size:12px;color:#273a5a;line-height:1.75}
          .meta-box strong{font-weight:600;color:#1a2332}
          table{width:100%;border-collapse:collapse;font-size:12px}
          thead th{padding:9px 14px;font-size:9px;font-weight:700;letter-spacing:.07em;
            color:#8994a2;text-transform:uppercase;background:#f8f9fb;
            border-bottom:1px solid #e4e8ed;text-align:left}
          thead th.r{text-align:right}
          thead th.c{text-align:center}
          tbody tr:last-child td{border-bottom:none}
          tbody td{padding:12px 14px;border-bottom:1px solid #f1f5f9;color:#374151}
          tbody td.r{text-align:right}
          tbody td.c{text-align:center}
          .device-name{font-weight:600;color:#1a2332}
          .device-sub{font-size:10px;color:#8994a2;margin-top:1px}
          .grade-badge{display:inline-flex;align-items:center;justify-content:center;
            width:22px;height:22px;border-radius:50%;border:1px solid #c8d8ea;
            font-family:Georgia,serif;font-size:11px;color:#0244B1;font-weight:400}
          .discount{display:block;font-size:9px;color:#22c55e;margin-top:2px}
          .total-row td{padding:14px;font-weight:700;font-size:14px;
            color:#021759;border-top:2px solid #021759}
          .footer{padding:20px 32px;border-top:1px solid #eef1f5;
            font-size:10px;color:#8994a2;line-height:1.75;background:#fafbfc}
          .expired-banner{background:#fef2f2;border-bottom:1px solid #fecaca;
            padding:10px 32px;font-size:11px;color:#c04040;font-weight:600}
          .print-btn{display:block;margin:20px auto 0;padding:10px 24px;
            background:#0244B1;color:#fff;border:none;border-radius:6px;
            font-size:13px;font-weight:600;cursor:pointer;letter-spacing:-.01em}
          @media print{
            body{background:#fff;padding:0}
            .page{box-shadow:none;border-radius:0}
            .print-btn{display:none}
          }
          @media(max-width:600px){
            .meta{grid-template-columns:1fr}
            .header{flex-direction:column;gap:14px}
            .ref{text-align:left}
            .body{padding:20px 16px}
            .footer{padding:16px}
          }
        `}</style>
      </head>
      <body>
        <div className="page">
          {isExpired && (
            <div className="expired-banner">
              This quotation expired on {formatDate(quotation.validity_expires_at)} and is no longer valid.
            </div>
          )}

          {/* Header */}
          <div className="header">
            <div className="logo">Boadel <span>Mobile</span></div>
            <div className="ref">
              <h2>{quotation.reference}</h2>
              <p>Quotation · Version {quotation.version}</p>
              {!isExpired && (
                <p className="validity">Valid until {formatDate(quotation.validity_expires_at)}</p>
              )}
            </div>
          </div>

          <div className="body">
            {/* Meta */}
            <div className="meta">
              <div className="meta-box">
                <h3>Prepared for</h3>
                <p>
                  <strong>{lead?.full_name ?? '—'}</strong><br />
                  {lead?.business_name}<br />
                  {lead?.email}<br />
                  {lead?.phone && <>{lead.phone}<br /></>}
                  {lead?.country}
                </p>
              </div>
              <div className="meta-box">
                <h3>From</h3>
                <p>
                  <strong>Boadel Mobile Wholesale</strong><br />
                  wholesale@boadelmobile.com<br />
                  boadelmobile.com
                </p>
              </div>
            </div>

            {/* Line items */}
            <table>
              <thead>
                <tr>
                  <th>Device</th>
                  <th className="c">Grade</th>
                  <th className="r">Unit price</th>
                  <th className="c">Qty</th>
                  <th className="r">Line total</th>
                </tr>
              </thead>
              <tbody>
                {lines.map((line, i) => (
                  <tr key={i}>
                    <td>
                      <div className="device-name">{line.device?.model ?? 'Unknown device'}</div>
                      <div className="device-sub">{line.device?.storage_capacity}</div>
                    </td>
                    <td className="c">
                      <span className="grade-badge">{line.device?.grade ?? '—'}</span>
                    </td>
                    <td className="r">
                      {formatNgn(line.unit_price_ngn)}
                      {line.applied_discount_pct > 0 && (
                        <span className="discount">-{line.applied_discount_pct}% discount</span>
                      )}
                    </td>
                    <td className="c">{line.quantity}</td>
                    <td className="r"><strong>{formatNgn(line.line_total_ngn)}</strong></td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="total-row">
                  <td colSpan={4} style={{ textAlign: 'right', fontSize: 11, color: '#8994a2', fontWeight: 600 }}>
                    Grand total
                  </td>
                  <td className="r">{formatNgn(quotation.total_ngn)}</td>
                </tr>
              </tfoot>
            </table>
          </div>

          {/* Footer */}
          <div className="footer">
            <p>
              This quotation is subject to stock availability at the time of order confirmation.
              Prices are quoted in Nigerian Naira (NGN) and are valid until {formatDate(quotation.validity_expires_at)}.
            </p>
            <p style={{ marginTop: 8 }}>
              Boadel Mobile Wholesale &nbsp;·&nbsp; wholesale@boadelmobile.com &nbsp;·&nbsp; boadelmobile.com
            </p>
          </div>
        </div>

        <button className="print-btn" onClick="window.print()">
          Print / Save as PDF
        </button>

        <script dangerouslySetInnerHTML={{ __html: `
          document.querySelector('.print-btn').addEventListener('click', function(){ window.print() })
        `}} />
      </body>
    </html>
  )
}
