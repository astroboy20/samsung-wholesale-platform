import 'server-only'

import { google } from 'googleapis'
import { getGoogleAuthClient } from './auth'

/**
 * Google Sheets access for the inventory sync workflow.
 *
 * The inventory sheet is organised as a single tab named "Inventory" with a
 * header row (row 1) and one SKU per data row from row 2 downwards:
 *
 *   A model | B storage | C series | D grade | E quantity | F price_ngn
 *   G device_id | H reserved | I status | J sync_status | K last_synced_at
 *   L images | M video_url
 *
 * Columns A–F and L–M are human-editable (model/storage/series/grade are only
 * used when creating a SKU that does not exist yet; quantity, price, image and
 * video URL edits are applied to existing SKUs). Column L holds one or more
 * comma-separated image URLs (stored as the device's image_urls array);
 * column M holds a single video URL or is blank. Columns G–K are system-owned
 * and rewritten by the sync job after every run so the person editing the
 * sheet sees inline outcomes.
 *
 * Requires the Google OAuth refresh token to include the Sheets scopes:
 *   https://www.googleapis.com/auth/spreadsheets
 *
 * Environment variables:
 *   GOOGLE_INVENTORY_SHEET_ID — the spreadsheet ID from its URL
 */

const TAB = 'Inventory'

/** Full data range — columns A–K, up to 10,000 rows. Header in row 1. */
const READ_RANGE = `${TAB}!A1:K10000`

/** Write-back range for the system-owned G–K columns. */
function writeBackRange(rowCount: number): string {
  return `${TAB}!G2:K${rowCount + 1}`
}

function requireSheetId(): string {
  const sheetId = process.env.GOOGLE_INVENTORY_SHEET_ID
  if (!sheetId) {
    throw new Error(
      'Missing environment variable: GOOGLE_INVENTORY_SHEET_ID is required for sheet inventory sync.'
    )
  }
  return sheetId
}

function getSheetsClient() {
  return google.sheets({ version: 'v4', auth: getGoogleAuthClient() })
}

export interface InventorySheetSnapshot {
  /** Raw row values, each row covering columns A–K. */
  values: string[][]
  /** Absolute sheet row number of the final data row (row 2 is values[0]). */
  lastRow: number
}

/**
 * Reads every data row of the Inventory tab.
 * Returns an empty snapshot when the tab has no data rows yet.
 */
export async function readInventorySheet(): Promise<InventorySheetSnapshot> {
  const sheets = getSheetsClient()

  const response = await sheets.spreadsheets.values.get({
    spreadsheetId: requireSheetId(),
    range: READ_RANGE,
  })

  const values = (response.data.values ?? []) as string[][]
  // Row 0 is the header — drop it so callers always get data rows only
  const dataRows = values.length > 0 ? values.slice(1) : []

  return { values: dataRows, lastRow: dataRows.length + 1 }
}

/**
 * Rewrites the system-owned columns (G device_id, H reserved, I status,
 * J sync_status, K last_synced_at) for every data row of the snapshot.
 *
 * `rows` must be aligned with the snapshot: rows[i] corresponds to sheet
 * row i + 2 and must contain exactly five values (G–K). Pass empty strings
 * for rows that should keep no system value (e.g. blank rows).
 */
export async function writeBackSyncColumns(rows: string[][]): Promise<void> {
  if (rows.length === 0) return

  const sheets = getSheetsClient()

  await sheets.spreadsheets.values.update({
    spreadsheetId: requireSheetId(),
    range: writeBackRange(rows.length),
    valueInputOption: 'RAW',
    requestBody: { values: rows },
  })
}

/**
 * Appends full A–K rows for devices that exist in the database but have no
 * row in the sheet yet, keeping the sheet a complete mirror of the catalogue.
 */
export async function appendInventoryRows(rows: string[][]): Promise<void> {
  if (rows.length === 0) return

  const sheets = getSheetsClient()

  await sheets.spreadsheets.values.append({
    spreadsheetId: requireSheetId(),
    range: `${TAB}!A2`,
    valueInputOption: 'RAW',
    insertDataOption: 'INSERT_ROWS',
    requestBody: { values: rows },
  })
}
