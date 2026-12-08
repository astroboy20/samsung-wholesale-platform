import 'server-only'

import { google } from 'googleapis'
import { getGoogleAuthClient } from './auth'

/** Shape returned for each Google Doc file found in Drive */
export interface DriveFile {
  id: string
  name: string
  modifiedTime: string
}

/**
 * The six standard content source subfolders under the root Drive folder.
 * When searching for documents the content engine looks for these exact names.
 */
const SOURCE_SUBFOLDERS = [
  '01 - Product Knowledge',
  '02 - Wholesale Business',
  '03 - Customer Questions',
  '04 - Research Sources',
  '05 - Editorial Briefs',
  '06 - Published References',
] as const

/**
 * Lists all Google Docs files directly inside `folderId`.
 * Returns an empty array if the folder is empty or inaccessible.
 */
export async function listSourceDocuments(folderId: string): Promise<DriveFile[]> {
  const auth = getGoogleAuthClient()
  const drive = google.drive({ version: 'v3', auth })

  const response = await drive.files.list({
    q: `'${folderId}' in parents and mimeType = 'application/vnd.google-apps.document' and trashed = false`,
    fields: 'files(id, name, modifiedTime)',
    orderBy: 'modifiedTime desc',
    pageSize: 100,
  })

  const files = response.data.files ?? []

  return files
    .filter((f): f is typeof f & { id: string; name: string; modifiedTime: string } =>
      typeof f.id === 'string' && typeof f.name === 'string' && typeof f.modifiedTime === 'string'
    )
    .map((f) => ({ id: f.id, name: f.name, modifiedTime: f.modifiedTime }))
}

/**
 * Finds the folder ID of a named subfolder inside a parent folder.
 * Returns null if the subfolder does not exist.
 */
async function findSubfolderId(
  parentFolderId: string,
  subfolderName: string
): Promise<string | null> {
  const auth = getGoogleAuthClient()
  const drive = google.drive({ version: 'v3', auth })

  const response = await drive.files.list({
    q: `'${parentFolderId}' in parents and mimeType = 'application/vnd.google-apps.folder' and name = '${subfolderName}' and trashed = false`,
    fields: 'files(id, name)',
    pageSize: 1,
  })

  return response.data.files?.[0]?.id ?? null
}

/**
 * Recursively lists all Google Docs across the six standard content subfolders
 * inside `parentFolderId`. Subfolders that do not exist are silently skipped.
 *
 * Uses `GOOGLE_SOURCE_FOLDER_ID` as the root when called without arguments.
 */
export async function listSubfolderDocuments(
  parentFolderId: string = process.env.GOOGLE_SOURCE_FOLDER_ID ?? ''
): Promise<DriveFile[]> {
  if (!parentFolderId) {
    throw new Error(
      'Missing environment variable: GOOGLE_SOURCE_FOLDER_ID is required.'
    )
  }

  const results = await Promise.allSettled(
    SOURCE_SUBFOLDERS.map(async (subfolderName) => {
      const subId = await findSubfolderId(parentFolderId, subfolderName)
      if (!subId) return []
      return listSourceDocuments(subId)
    })
  )

  const allFiles: DriveFile[] = []
  for (const result of results) {
    if (result.status === 'fulfilled') {
      allFiles.push(...result.value)
    }
    // Silently skip rejected subfolders (permissions, missing, etc.)
  }

  return allFiles
}
