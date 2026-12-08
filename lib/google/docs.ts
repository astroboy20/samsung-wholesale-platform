import 'server-only'

import { google } from 'googleapis'
import { getGoogleAuthClient } from './auth'
import type { docs_v1 } from 'googleapis'

/** Result shape returned by readMultipleDocuments */
export interface DocumentContent {
  id: string
  name: string
  content: string
}

/**
 * Extracts plain text from a Google Docs API document body.
 * Walks the structural element tree and joins all text runs,
 * stripping all formatting markup.
 */
function extractPlainText(document: docs_v1.Schema$Document): string {
  const body = document.body
  if (!body?.content) return ''

  const lines: string[] = []

  for (const element of body.content) {
    if (element.paragraph) {
      const paraText = (element.paragraph.elements ?? [])
        .map((el) => el.textRun?.content ?? '')
        .join('')
      lines.push(paraText)
    } else if (element.table) {
      for (const row of element.table.tableRows ?? []) {
        for (const cell of row.tableCells ?? []) {
          for (const cellElement of cell.content ?? []) {
            if (cellElement.paragraph) {
              const cellText = (cellElement.paragraph.elements ?? [])
                .map((el) => el.textRun?.content ?? '')
                .join('')
              lines.push(cellText)
            }
          }
        }
      }
    }
  }

  return lines
    .join('')
    .replace(/\r\n/g, '\n')   // normalise line endings
    .replace(/\n{3,}/g, '\n\n') // collapse excess blank lines
    .trim()
}

/**
 * Fetches the full text content of a single Google Doc.
 *
 * @param docId - The Google Doc file ID (from the URL or Drive API)
 * @returns Plain text string with formatting stripped
 */
export async function readDocument(docId: string): Promise<string> {
  const auth = getGoogleAuthClient()
  const docs = google.docs({ version: 'v1', auth })

  const response = await docs.documents.get({ documentId: docId })

  return extractPlainText(response.data)
}

/**
 * Reads up to 10 Google Docs in parallel.
 * Documents that fail to load (permissions, deleted, etc.) are silently skipped.
 *
 * @param docIds - Array of Google Doc file IDs to fetch (max 10 are processed)
 * @returns Array of { id, name, content } for each successfully loaded doc
 */
export async function readMultipleDocuments(
  docIds: string[]
): Promise<DocumentContent[]> {
  const auth = getGoogleAuthClient()
  const docs = google.docs({ version: 'v1', auth })

  const limited = docIds.slice(0, 10)

  const results = await Promise.allSettled(
    limited.map(async (docId): Promise<DocumentContent> => {
      const response = await docs.documents.get({ documentId: docId })
      const doc = response.data
      return {
        id: docId,
        name: doc.title ?? docId,
        content: extractPlainText(doc),
      }
    })
  )

  const documents: DocumentContent[] = []
  for (const result of results) {
    if (result.status === 'fulfilled') {
      documents.push(result.value)
    }
    // Silently skip failed documents (access denied, not found, etc.)
  }

  return documents
}
