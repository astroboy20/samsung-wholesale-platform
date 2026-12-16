import 'server-only'

import { createServerClient } from '@/lib/supabase/server'
import { readInventorySheet, writeBackSyncColumns, appendInventoryRows } from '@/lib/google/sheets'

/**
 * Sheet ↔ database inventory reconciliation.
 *
 * Direction rules:
 *   - Human-edited sheet columns win for quantity and price changes on
 *     existing SKUs. Every applied change writes a stock_movements row
 *     (movement_type = 'adjustment') and an audit_logs row, so the sheet
 *     path is fully auditable exactly like the admin PATCH endpoint.
 *   - System-owned fields (quantity_reserved, status) always flow
 *     database → sheet. Status is recomputed from quantity vs the
 *     low_stock_threshold setting, mirroring the stock-sync job.
 *   - A sheet row with a model/storage/grade combination that matches no
 *     device creates a new SKU. A combination that matches more than one
 *     device is flagged as a conflict and never applied.
 *   - Catalogue devices with no sheet row are appended to the sheet so the
 *     sheet remains a complete mirror of the inventory.
 */

const GRADES = ['A', 'B', 'C', 'Refurbished'] as const
type Grade = (typeof GRADES)[number]

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

interface DeviceRow {
  id: string
  model: string
  storage_capacity: string
  series: string
  grade: string
  quantity_available: number
  quantity_reserved: number
  price_ngn: number
  status: string
  image_urls: string[]
  video_url: string | null
}

export interface SheetSyncSummary {
  rows_read: number
  devices_updated: number
  devices_created: number
  rows_appended: number
  conflicts: Array<{ row: number; model: string; reason: string }>
  errors: Array<{ row: number; reason: string }>
}

interface ReconcileContext {
  supabase: ReturnType<typeof createServerClient>
  threshold: number
  nowIso: string
  adminId: string | null
}

function toInt(value: string | undefined): number | null {
  const trimmed = (value ?? '').trim()
  if (trimmed === '') return null
  const parsed = Number.parseInt(trimmed, 10)
  return Number.isNaN(parsed) ? null : parsed
}

function normaliseGrade(value: string | undefined): Grade | null {
  const raw = (value ?? '').trim()
  if (raw === '') return null
  const match = GRADES.find((g) => g.toLowerCase() === raw.toLowerCase())
  return match ?? null
}

/**
 * Parses the comma-separated image URL cell (column L). Returns:
 *   null  — cell blank (no change requested)
 *   array — validated, de-duplicated list of image URLs
 * Throws on any entry that is not a valid http(s) URL.
 */
function parseImageUrls(cell: string | undefined): string[] | null {
  const raw = (cell ?? '').trim()
  if (raw === '') return null

  const urls: string[] = []
  for (const entry of raw.split(',').map((s) => s.trim()).filter((s) => s !== '')) {
    let parsed: URL
    try {
      parsed = new URL(entry)
    } catch {
      throw new Error(`invalid image URL: ${entry}`)
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error(`invalid image URL (must be http/https): ${entry}`)
    }
    if (!urls.includes(entry)) urls.push(entry)
  }
  return urls
}

/**
 * Parses the video URL cell (column M). Returns null when blank (no change
 * requested) and throws on an invalid URL.
 */
function parseVideoUrl(cell: string | undefined): string | null {
  const raw = (cell ?? '').trim()
  if (raw === '') return null

  let parsed: URL
  try {
    parsed = new URL(raw)
  } catch {
    throw new Error(`invalid video URL: ${raw}`)
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('invalid video URL (must be http/https)')
  }
  return raw
}

function computeStatus(quantityAvailable: number, threshold: number): string {
  if (quantityAvailable === 0) return 'Out of Stock'
  if (quantityAvailable <= threshold) return 'Low Stock'
  return 'Active'
}

/** Loads the low_stock_threshold setting (mirrors the stock-sync job). */
async function loadThreshold(supabase: ReturnType<typeof createServerClient>): Promise<number> {
  const { data } = await supabase
    .from('settings')
    .select('value_int')
    .eq('key', 'low_stock_threshold')
    .single()
  return data?.value_int ?? 10
}

/** Best-effort audit log row; never throws. */
async function writeAudit(
  ctx: ReconcileContext,
  params: {
    actionType: 'update' | 'create'
    resourceId: string
    before: unknown
    after: unknown
  }
): Promise<void> {
  try {
    await ctx.supabase.from('audit_logs').insert({
      admin_id: ctx.adminId,
      action_type: params.actionType,
      resource_type: 'device',
      resource_id: params.resourceId,
      before_value: params.before,
      after_value: params.after,
      ip_address: null,
    })
  } catch {
    // Non-blocking
  }
}

/**
 * Applies a quantity/price change for one device with the same guards as
 * PATCH /api/inventory/[id]: non-negative quantity and a stock_movements row
 * for every quantity delta.
 */
async function applyDeviceUpdate(
  ctx: ReconcileContext,
  device: DeviceRow,
  quantity: number | null,
  price: number | null,
  images: string[] | null,
  videoUrl: string | null
): Promise<void> {
  const quantityChanged = quantity !== null && quantity !== device.quantity_available
  const priceChanged = price !== null && price !== device.price_ngn
  const imagesChanged = images !== null && !arraysEqual(images, device.image_urls ?? [])
  // A blank video cell means "no change"; a non-empty URL replaces the value
  const videoChanged = videoUrl !== null && videoUrl !== (device.video_url ?? '')

  if (!quantityChanged && !priceChanged && !imagesChanged && !videoChanged) return

  if (quantity !== null && quantity < 0) {
    throw new Error('quantity cannot be negative')
  }

  const newQuantity = quantityChanged ? (quantity as number) : device.quantity_available
  const newPrice = priceChanged ? (price as number) : device.price_ngn
  const newImages = imagesChanged ? (images as string[]) : device.image_urls ?? []
  const newVideoUrl = videoChanged ? videoUrl : device.video_url ?? null
  const newStatus = computeStatus(newQuantity, ctx.threshold)

  const { error: updateError } = await ctx.supabase
    .from('devices')
    .update({
      quantity_available: newQuantity,
      price_ngn: newPrice,
      image_urls: newImages,
      video_url: newVideoUrl,
      status: newStatus,
      updated_at: ctx.nowIso,
    })
    .eq('id', device.id)

  if (updateError) throw new Error(updateError.message)

  if (quantityChanged) {
    const { error: movementError } = await ctx.supabase.from('stock_movements').insert({
      device_id: device.id,
      movement_type: 'adjustment',
      quantity_delta: newQuantity - device.quantity_available,
      reason: 'Google Sheet inventory sync',
      reference_type: 'sheet_sync',
    })
    if (movementError) {
      // Non-fatal: the inventory itself was updated
      console.error('[sheet-sync] stock_movements insert failed:', movementError.message)
    }
  }

  await writeAudit(ctx, {
    actionType: 'update',
    resourceId: device.id,
    before: {
      quantity_available: device.quantity_available,
      price_ngn: device.price_ngn,
      image_urls: device.image_urls,
      video_url: device.video_url,
      status: device.status,
    },
    after: {
      quantity_available: newQuantity,
      price_ngn: newPrice,
      image_urls: newImages,
      video_url: newVideoUrl,
      status: newStatus,
    },
  })
}

function arraysEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false
  }
  return true
}

/** Creates a new device SKU from a sheet row that matched no existing device. */
async function createDeviceFromSheet(
  ctx: ReconcileContext,
  input: {
    model: string
    storage: string
    series: string
    grade: Grade
    quantity: number
    price: number
    images: string[]
    videoUrl: string | null
  }
): Promise<DeviceRow> {
  const { data: inserted, error } = await ctx.supabase
    .from('devices')
    .insert({
      model: input.model,
      storage_capacity: input.storage,
      series: input.series,
      grade: input.grade,
      batch_id: null,
      quantity_available: input.quantity,
      quantity_reserved: 0,
      price_ngn: input.price,
      image_urls: input.images,
      video_url: input.videoUrl,
      status: computeStatus(input.quantity, ctx.threshold),
    })
    .select(
      'id, model, storage_capacity, series, grade, quantity_available, quantity_reserved, price_ngn, status, image_urls, video_url'
    )
    .single()

  if (error || !inserted) throw new Error(error?.message ?? 'insert returned no row')

  const device = inserted as DeviceRow

  if (input.quantity > 0) {
    await ctx.supabase.from('stock_movements').insert({
      device_id: device.id,
      movement_type: 'intake',
      quantity_delta: input.quantity,
      reason: 'SKU created via Google Sheet inventory sync',
      reference_type: 'sheet_sync',
    })
  }

  await writeAudit(ctx, {
    actionType: 'create',
    resourceId: device.id,
    before: null,
    after: device,
  })

  return device
}

/**
 * Runs one full reconciliation pass between the Google Sheet and the
 * devices table, then writes the system-owned columns back to the sheet.
 *
 * `adminId` is optional; the scheduled run passes null (system identity),
 * the MCP tool passes the invoking admin's id for attribution.
 */
export async function runSheetInventorySync(adminId: string | null = null): Promise<SheetSyncSummary> {
  const supabase = createServerClient()
  const nowIso = new Date().toISOString()

  const ctx: ReconcileContext = {
    supabase,
    threshold: await loadThreshold(supabase),
    nowIso,
    adminId,
  }

  const summary: SheetSyncSummary = {
    rows_read: 0,
    devices_updated: 0,
    devices_created: 0,
    rows_appended: 0,
    conflicts: [],
    errors: [],
  }

  // -----------------------------------------------------------------------
  // Load every non-archived device and index for matching
  // -----------------------------------------------------------------------
  const { data: deviceData, error: deviceError } = await supabase
    .from('devices')
    .select(
      'id, model, storage_capacity, series, grade, quantity_available, quantity_reserved, price_ngn, status, image_urls, video_url'
    )
    .neq('status', 'Archived')

  if (deviceError) throw new Error(`Failed to fetch devices: ${deviceError.message}`)

  const devices: DeviceRow[] = (deviceData ?? []) as DeviceRow[]

  const byId = new Map<string, DeviceRow>()
  const byKey = new Map<string, DeviceRow[]>()
  for (const device of devices) {
    byId.set(device.id, device)
    const key = `${device.model.trim().toLowerCase()}|${device.storage_capacity.trim().toLowerCase()}|${device.grade.toLowerCase()}`
    const bucket = byKey.get(key) ?? []
    bucket.push(device)
    byKey.set(key, bucket)
  }

  // -----------------------------------------------------------------------
  // Read the sheet
  // -----------------------------------------------------------------------
  const snapshot = await readInventorySheet()
  summary.rows_read = snapshot.values.length

  // System-owned write-back rows aligned with snapshot.values
  const writeBack: string[][] = []
  // Track which devices were seen in the sheet
  const seenDeviceIds = new Set<string>()

  for (let i = 0; i < snapshot.values.length; i++) {
    const row = snapshot.values[i] ?? []
    const sheetRowNumber = i + 2
    const [modelCell, storageCell, seriesCell, gradeCell, quantityCell, priceCell, deviceIdCell, , , , imagesCell, videoCell] = row

    const model = (modelCell ?? '').trim()
    const storage = (storageCell ?? '').trim()
    const series = (seriesCell ?? '').trim()
    const grade = normaliseGrade(gradeCell)
    const quantity = toInt(quantityCell)
    const price = toInt(priceCell)
    const deviceId = (deviceIdCell ?? '').trim()
    // Column L/M parsing — invalid URLs throw inside the try block below
    // and are reported as per-row errors without aborting the run.
    let images: string[] | null = null
    let videoUrl: string | null = null

    const syncStamp = nowIso.replace('T', ' ').slice(0, 19) + 'Z'

    // Blank rows: keep system columns blank
    if (model === '' && storage === '' && deviceId === '' && (imagesCell ?? '').trim() === '' && (videoCell ?? '').trim() === '') {
      writeBack.push(['', '', '', '', ''])
      continue
    }

    try {
      images = parseImageUrls(imagesCell)
      videoUrl = parseVideoUrl(videoCell)

      // 1. Match by device_id when the cell holds a valid UUID
      let device: DeviceRow | undefined
      if (deviceId && UUID_REGEX.test(deviceId)) {
        device = byId.get(deviceId)
        if (!device) {
          throw new Error(`device_id ${deviceId} not found or archived`)
        }
      } else if (model !== '' && storage !== '' && grade) {
        // 2. Match by model + storage + grade
        const key = `${model.toLowerCase()}|${storage.toLowerCase()}|${grade.toLowerCase()}`
        const candidates = byKey.get(key) ?? []
        if (candidates.length === 0) {
          // 3. No match: create a new SKU when the row is fully valid
          if (!series || quantity === null || quantity < 0 || price === null || price <= 0) {
            throw new Error('new SKU rows require series, grade, quantity >= 0 and price > 0')
          }
          device = await createDeviceFromSheet(ctx, {
            model,
            storage,
            series,
            grade,
            quantity,
            price,
            images: images ?? [],
            videoUrl,
          })
          summary.devices_created += 1
        } else if (candidates.length > 1) {
          summary.conflicts.push({
            row: sheetRowNumber,
            model,
            reason: `model/storage/grade matches ${candidates.length} devices — populate the device_id column or archive duplicates`,
          })
          writeBack.push([deviceId, '', '', 'conflict: ambiguous match', syncStamp])
          continue
        } else {
          device = candidates[0]
        }
      } else {
        throw new Error('row must carry a device_id or model + storage + grade')
      }

      // Apply sheet edits for existing devices
      await applyDeviceUpdate(ctx, device, quantity, price, images, videoUrl)
      summary.devices_updated += 1
      seenDeviceIds.add(device.id)

      // Refresh the device after possible updates for the write-back values
      const { data: refreshed } = await supabase
        .from('devices')
        .select('quantity_reserved, status')
        .eq('id', device.id)
        .single()

      writeBack.push([
        device.id,
        String(refreshed?.quantity_reserved ?? 0),
        refreshed?.status ?? device.status,
        'synced',
        syncStamp,
      ])
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err)
      summary.errors.push({ row: sheetRowNumber, reason })
      writeBack.push([deviceId, '', '', `error: ${reason}`.slice(0, 180), syncStamp])
    }
  }

  // -----------------------------------------------------------------------
  // Append mirror rows for catalogue devices missing from the sheet
  // -----------------------------------------------------------------------
  const missingRows: string[][] = []
  for (const device of devices) {
    if (seenDeviceIds.has(device.id)) continue
    missingRows.push([
      device.model,
      device.storage_capacity,
      device.series,
      device.grade,
      String(device.quantity_available),
      String(device.price_ngn),
      device.id,
      String(device.quantity_reserved),
      device.status,
      'synced',
      nowIso,
      (device.image_urls ?? []).join(', '),
      device.video_url ?? '',
    ])
  }
  if (missingRows.length > 0) {
    await appendInventoryRows(missingRows)
    summary.rows_appended = missingRows.length
  }

  // -----------------------------------------------------------------------
  // Write the system-owned columns back to the sheet
  // -----------------------------------------------------------------------
  if (writeBack.length > 0) {
    await writeBackSyncColumns(writeBack)
  }

  return summary
}
