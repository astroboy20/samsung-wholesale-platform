import 'server-only'

import { google } from 'googleapis'
import type { OAuth2Client } from 'googleapis/build/src/auth/oauth2client'

/**
 * Creates and returns an authenticated Google OAuth2 client.
 *
 * Uses the long-lived refresh token flow so the client can be used in
 * server-side jobs without user interaction. The access token is refreshed
 * automatically by the googleapis library when it expires.
 *
 * Required environment variables:
 *   GOOGLE_CLIENT_ID       — OAuth 2.0 client ID from Google Cloud Console
 *   GOOGLE_CLIENT_SECRET   — OAuth 2.0 client secret
 *   GOOGLE_REFRESH_TOKEN   — Offline refresh token obtained via OAuth consent
 *
 * The `import 'server-only'` guard at the top of this file ensures these
 * credentials can never be bundled into the browser.
 */
export function getGoogleAuthClient(): OAuth2Client {
  const clientId = process.env.GOOGLE_CLIENT_ID
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET
  const refreshToken = process.env.GOOGLE_REFRESH_TOKEN

  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error(
      'Missing Google OAuth environment variables: ' +
        'GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, and GOOGLE_REFRESH_TOKEN are all required.'
    )
  }

  const auth = new google.auth.OAuth2(clientId, clientSecret)

  auth.setCredentials({ refresh_token: refreshToken })

  return auth
}
