/**
 * pdf-generator — Supabase Edge Function
 *
 * Invoked on demand from the API layer (POST /api/quotations/[id]/pdf) to
 * generate a PDF document for an approved quotation and persist it in
 * Supabase Storage.
 *
 * Steps:
 *  1. Parse and validate `quotation_id` from the request body.
 *  2. Fetch the quotation, its line items (with device details), and the
 *     associated lead from the database.
 *  3. Build a valid minimal PDF as raw bytes (hand-crafted PDF string encoded
 *     via TextEncoder — no external PDF library required in Deno).
 *  4. Upload the PDF bytes to the `quotation-pdfs` Supabase Storage bucket.
 *  5. Update `quotations.pdf_url` with the public URL of the uploaded file.
 *  6. Return `{ ok: true, pdf_url }` so the calling API route can surface the
 *     URL to the client.
 *
 * Requirements: 7.5
 */

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface DeviceInfo {
  model: string
  storage_capacity: string
  grade: string
}

interface QuotationLine {
  id: string
  quantity: number
  unit_price_ngn: number
  applied_discount_pct: number
  line_total_ngn: number
  devices: DeviceInfo
}

interface LeadInfo {
  full_name: string
  business_name: string
  email: string
}

interface QuotationData {
  id: string
  reference: string
  version: number
  total_ngn: number
  validity_expires_at: string | null
  created_at: string
  leads: LeadInfo
  quotation_lines: QuotationLine[]
}

interface PdfContent {
  quotation: QuotationData
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Escape special characters for PDF string literals (parentheses and backslash)
 * and strip non-ASCII characters which cannot be represented in a Type1 font
 * stream without encoding tricks.
 */
function escapePdfString(str: string): string {
  return str
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)')
    .replace(/[^\x20-\x7E]/g, '')
}

/** Format a number as NGN with thousands separators. */
function formatNgn(amount: number): string {
  return amount.toLocaleString('en-NG')
}

/** Format an ISO date string as "DD MMM YYYY". */
function formatDate(iso: string | null | undefined): string {
  if (!iso) return 'N/A'
  const d = new Date(iso)
  if (isNaN(d.getTime())) return 'N/A'
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
}

// ---------------------------------------------------------------------------
// PDF builder
// ---------------------------------------------------------------------------

/**
 * Build a valid minimal PDF as a Uint8Array using raw PDF syntax.
 *
 * The document uses a single page (A4: 595 × 842 pt), Helvetica as the only
 * font, and PDF text operators (BT/ET, Tf, Td, Tj) to render all content.
 */
function buildPdfBytes(content: PdfContent): Uint8Array {
  const { quotation } = content
  const lead = quotation.leads
  const lines = quotation.quotation_lines ?? []

  // -------------------------------------------------------------------------
  // Build the page content stream (PDF drawing commands)
  // -------------------------------------------------------------------------
  const streamLines: string[] = []

  const addText = (text: string, x: number, y: number, size: number) => {
    streamLines.push('BT')
    streamLines.push(`/F1 ${size} Tf`)
    streamLines.push(`${x} ${y} Td`)
    streamLines.push(`(${escapePdfString(text)}) Tj`)
    streamLines.push('ET')
  }

  let y = 800

  // Header
  addText('Boadel Mobile Wholesale', 50, y, 18)
  y -= 20
  addText('boadel.com', 50, y, 10)
  y -= 24

  // Divider hint (a thin line drawn via path operators)
  streamLines.push(`0.7 0.7 0.7 RG`)
  streamLines.push(`50 ${y} m 545 ${y} l S`)
  y -= 16

  // Quotation details
  addText('QUOTATION', 50, y, 14)
  y -= 18
  addText(`Reference: ${escapePdfString(quotation.reference)}`, 50, y, 10)
  y -= 14
  addText(`Version: ${quotation.version}`, 50, y, 10)
  y -= 14
  addText(`Date: ${formatDate(quotation.created_at)}`, 50, y, 10)
  y -= 14
  addText(
    `Validity Expires: ${formatDate(quotation.validity_expires_at)}`,
    50,
    y,
    10,
  )
  y -= 22

  // Buyer details
  addText('BUYER DETAILS', 50, y, 12)
  y -= 16
  addText(`Name: ${escapePdfString(lead.full_name)}`, 50, y, 10)
  y -= 14
  addText(`Business: ${escapePdfString(lead.business_name)}`, 50, y, 10)
  y -= 14
  addText(`Email: ${escapePdfString(lead.email)}`, 50, y, 10)
  y -= 22

  // Table header
  streamLines.push(`0.7 0.7 0.7 RG`)
  streamLines.push(`50 ${y} m 545 ${y} l S`)
  y -= 14
  addText('Model', 50, y, 9)
  addText('Storage', 170, y, 9)
  addText('Grade', 230, y, 9)
  addText('Qty', 285, y, 9)
  addText('Unit Price', 320, y, 9)
  addText('Disc %', 400, y, 9)
  addText('Line Total', 460, y, 9)
  y -= 4
  streamLines.push(`50 ${y} m 545 ${y} l S`)
  y -= 14

  // Device lines
  for (const line of lines) {
    const device = line.devices ?? { model: '', storage_capacity: '', grade: '' }
    addText(escapePdfString(device.model), 50, y, 9)
    addText(escapePdfString(device.storage_capacity), 170, y, 9)
    addText(escapePdfString(device.grade), 230, y, 9)
    addText(String(line.quantity), 285, y, 9)
    addText(`NGN ${formatNgn(line.unit_price_ngn)}`, 320, y, 9)
    addText(
      `${Number(line.applied_discount_pct).toFixed(1)}%`,
      400,
      y,
      9,
    )
    addText(`NGN ${formatNgn(line.line_total_ngn)}`, 460, y, 9)
    y -= 14

    // Prevent overflow — stop adding lines if we're near the bottom margin
    if (y < 100) break
  }

  y -= 10
  streamLines.push(`50 ${y} m 545 ${y} l S`)
  y -= 18

  // Grand total
  addText(`GRAND TOTAL: NGN ${formatNgn(quotation.total_ngn)}`, 50, y, 13)
  y -= 28

  // Payment terms
  addText('PAYMENT TERMS', 50, y, 11)
  y -= 15
  addText(
    'Payment due within 7 days of acceptance. Bank transfer to Boadel Mobile Wholesale.',
    50,
    y,
    9,
  )
  y -= 30

  // Footer
  streamLines.push(`0.7 0.7 0.7 RG`)
  streamLines.push(`50 ${y} m 545 ${y} l S`)
  y -= 14
  addText(
    `This quotation is valid until ${formatDate(quotation.validity_expires_at)}. Generated by Boadel Wholesale Platform.`,
    50,
    y,
    8,
  )

  const streamContent = streamLines.join('\n')

  // -------------------------------------------------------------------------
  // Build PDF objects
  // -------------------------------------------------------------------------
  const encoder = new TextEncoder()
  const streamBytes = encoder.encode(streamContent)

  const obj1 = '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n'
  const obj2 = '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n'
  const obj3 =
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n'
  const obj4 = `4 0 obj\n<< /Length ${streamBytes.length} >>\nstream\n${streamContent}\nendstream\nendobj\n`
  const obj5 =
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n'

  const header = '%PDF-1.4\n'
  const body = obj1 + obj2 + obj3 + obj4 + obj5

  // -------------------------------------------------------------------------
  // Build xref table
  // -------------------------------------------------------------------------
  const offsets: number[] = []
  let offset = header.length
  offsets.push(offset) // obj1
  offset += obj1.length
  offsets.push(offset) // obj2
  offset += obj2.length
  offsets.push(offset) // obj3
  offset += obj3.length
  offsets.push(offset) // obj4
  offset += obj4.length
  offsets.push(offset) // obj5

  const xrefOffset = header.length + body.length

  const xref = [
    'xref',
    '0 6',
    '0000000000 65535 f ',
    ...offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n `),
    'trailer',
    '<< /Size 6 /Root 1 0 R >>',
    'startxref',
    String(xrefOffset),
    '%%EOF',
  ].join('\n')

  const full = header + body + xref
  return encoder.encode(full)
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

Deno.serve(async (req: Request): Promise<Response> => {
  // -------------------------------------------------------------------------
  // 1. Parse and validate request body
  // -------------------------------------------------------------------------
  let quotation_id: string | undefined

  try {
    const body = await req.json()
    quotation_id = body?.quotation_id
  } catch {
    return new Response(
      JSON.stringify({ ok: false, error: 'Invalid JSON body' }),
      { status: 400, headers: { 'Content-Type': 'application/json' } },
    )
  }

  if (!quotation_id) {
    return new Response(
      JSON.stringify({ ok: false, error: 'quotation_id is required' }),
      { status: 400, headers: { 'Content-Type': 'application/json' } },
    )
  }

  // -------------------------------------------------------------------------
  // Supabase client setup
  // -------------------------------------------------------------------------
  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')

  if (!supabaseUrl || !serviceRoleKey) {
    return new Response(
      JSON.stringify({ ok: false, error: 'Missing Supabase environment variables' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } },
    )
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })

  try {
    // -----------------------------------------------------------------------
    // 2. Fetch quotation with lines, devices, and lead
    // -----------------------------------------------------------------------
    const { data: quotation, error: fetchError } = await supabase
      .from('quotations')
      .select(`
        id, reference, version, total_ngn, validity_expires_at, created_at,
        leads!inner(full_name, business_name, email),
        quotation_lines(
          id, quantity, unit_price_ngn, applied_discount_pct, line_total_ngn,
          devices!inner(model, storage_capacity, grade)
        )
      `)
      .eq('id', quotation_id)
      .single() as { data: QuotationData | null; error: unknown }

    if (fetchError || !quotation) {
      const msg =
        fetchError && typeof fetchError === 'object' && 'message' in fetchError
          ? (fetchError as { message: string }).message
          : 'Quotation not found'
      return new Response(
        JSON.stringify({ ok: false, error: msg }),
        { status: 404, headers: { 'Content-Type': 'application/json' } },
      )
    }

    // -----------------------------------------------------------------------
    // 3. Build PDF bytes
    // -----------------------------------------------------------------------
    const pdfBytes = buildPdfBytes({ quotation })

    // -----------------------------------------------------------------------
    // 4. Upload to quotation-pdfs bucket
    // -----------------------------------------------------------------------
    const fileName = `${quotation.reference}-v${quotation.version}.pdf`

    const { error: uploadError } = await supabase.storage
      .from('quotation-pdfs')
      .upload(fileName, pdfBytes, {
        contentType: 'application/pdf',
        upsert: true,
      })

    if (uploadError) {
      throw new Error(`Storage upload failed: ${uploadError.message}`)
    }

    // -----------------------------------------------------------------------
    // 5. Retrieve public URL
    // -----------------------------------------------------------------------
    const { data: urlData } = supabase.storage
      .from('quotation-pdfs')
      .getPublicUrl(fileName)

    const pdf_url = urlData.publicUrl

    // -----------------------------------------------------------------------
    // 6. Update quotations.pdf_url
    // -----------------------------------------------------------------------
    const { error: updateError } = await supabase
      .from('quotations')
      .update({ pdf_url, updated_at: new Date().toISOString() })
      .eq('id', quotation_id)

    if (updateError) {
      throw new Error(`Failed to update quotation pdf_url: ${updateError.message}`)
    }

    // -----------------------------------------------------------------------
    // 7. Return success
    // -----------------------------------------------------------------------
    return new Response(
      JSON.stringify({ ok: true, pdf_url }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    )
  } catch (err: unknown) {
    const errorMessage = err instanceof Error ? err.message : String(err)
    console.error('[pdf-generator]', errorMessage)

    return new Response(
      JSON.stringify({ ok: false, error: errorMessage }),
      { status: 500, headers: { 'Content-Type': 'application/json' } },
    )
  }
})
