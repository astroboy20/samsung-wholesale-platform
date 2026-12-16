# Inventory Sheet Template — Google Sheets sync

This folder contains the upload template for the sheet-driven inventory sync
(`sheet-stock-sync` workflow, `POST /api/inventory/sheet-sync`).

## Files

- `inventory-template.csv` — the template. One header row plus example SKU rows.

## How to create the live sheet

1. Go to <https://sheets.new> to create a blank spreadsheet.
2. **File → Import → Upload** and select `inventory-template.csv`.
3. For import location choose **Replace spreadsheet** (a fresh sheet) or
   **Insert new sheet(s)**, then **select the imported tab and rename it to
   exactly `Inventory`** (right-click the tab → Rename). The sync reads the
   `Inventory!A2:K` range and will fail or read nothing if the tab has another
   name.
4. Delete or edit the four example rows so they match real stock, or remove
   them entirely. Fully filled rows (model, storage, series, grade, quantity,
   price) that match no existing SKU will be created as new devices on the
   first sync, so don't leave dummy rows in place unless you want them.
5. Share the spreadsheet with the Google account whose OAuth refresh token
   the platform uses (`GOOGLE_REFRESH_TOKEN`), or keep it owned by that
   account. The Sheets API call authenticates as that service identity, so it
   must have edit access to the spreadsheet.
6. Copy the spreadsheet ID from the URL:
   `https://docs.google.com/spreadsheets/d/<SPREADSHEET_ID>/edit`
   Set it as `GOOGLE_INVENTORY_SHEET_ID` in `.env`.

## Column contract

| Column | Field | Owner | Notes |
|---|---|---|---|
| A | model | human | required for new-SKU rows |
| B | storage | human | e.g. `128GB`, `256GB`; required for new-SKU rows |
| C | series | human | e.g. `S Series`, `A Series`, `Z Series`; required for new-SKU rows |
| D | grade | human | one of `A`, `B`, `C`, `Refurbished` |
| E | quantity | human | integer ≥ 0; edits apply to the matched SKU |
| F | price_ngn | human | integer > 0 (Naira) |
| G | device_id | system | stamped by sync; paste a UUID to force-match a specific SKU |
| H | reserved | system | `devices.quantity_reserved`, database wins |
| I | status | system | recomputed from quantity vs `low_stock_threshold` |
| J | sync_status | system | `synced`, or `conflict: …` / `error: …` per row |
| K | last_synced_at | system | timestamp of the last pass |
| L | images | human | one or more comma-separated image URLs; stored as the device's `image_urls` array. Multiple URLs in one cell must be comma-separated — keep the whole list inside the single cell |
| M | video_url | human | a single video URL, or blank for none |

Editing rules:

- Quantity, price, image list, and video URL edits on rows that match an
  existing SKU are applied to the database on the next sync pass, each with
  a `stock_movements` row (quantity changes only) and an `audit_logs` entry.
- Image URLs must be valid http(s) URLs; separate multiple images with
  commas inside the single `images` cell. Rows with malformed URLs are
  flagged `error:` in the sync_status column and skipped — the rest of the
  run continues.
- A row matching multiple devices by model + storage + grade is flagged as a
  conflict and skipped; populate column G with the device UUID to disambiguate.
- Devices that exist in the catalogue but have no sheet row are appended
  automatically, so the sheet stays a complete mirror of the inventory.
- Never edit columns G–K by hand; the sync rewrites them every run. Columns
  L and M are yours to edit; the sync also rewrites them on appended mirror
  rows so newly appended devices carry their current media URLs.

## After upload

1. Ensure the Google OAuth refresh token includes the Sheets scope
   (`https://www.googleapis.com/auth/spreadsheets`); re-consent and regenerate
   `GOOGLE_REFRESH_TOKEN` if it currently only covers Drive/Docs.
2. Set `GOOGLE_INVENTORY_SHEET_ID` and `SHEET_SYNC_SECRET` in `.env`
   (see `.env.local.example`).
3. Apply `supabase/migrations/019_register_sheet_stock_sync_workflow.sql`.
4. Trigger a first pass either via the cron endpoint
   (`POST /api/inventory/sheet-sync` with the `x-sheet-sync-secret` header)
   or via the admin MCP tool `sync_inventory_from_sheet`, then check the
   `sync_status` column for per-row outcomes.
