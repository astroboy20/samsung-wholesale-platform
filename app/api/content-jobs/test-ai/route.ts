import { NextRequest, NextResponse } from 'next/server'

/**
 * GET /api/content-jobs/test-ai
 * Quick connectivity test — checks if the server can reach Gemini and OpenAI.
 * Remove this after debugging.
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const geminiKey = process.env.GEMINI_API_KEY
  const openaiKey = process.env.OPENAI_API_KEY

  const results: Record<string, unknown> = {
    geminiKeyPresent: !!geminiKey,
    geminiKeyPrefix: geminiKey?.slice(0, 8) ?? 'none',
    openaiKeyPresent: !!openaiKey,
  }

  // Test Gemini
  if (geminiKey) {
    try {
      const r = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${geminiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: 'Say OK' }] }],
            generationConfig: { maxOutputTokens: 5 },
          }),
          signal: AbortSignal.timeout(15000),
        }
      )
      const data = await r.json() as Record<string, unknown>
      results.geminiStatus = r.status
      results.geminiResponse = JSON.stringify(data).slice(0, 300)
    } catch (err) {
      results.geminiError = err instanceof Error ? err.message : String(err)
    }
  }

  // Test OpenAI
  if (openaiKey) {
    try {
      const r = await fetch('https://api.openai.com/v1/models', {
        headers: { Authorization: `Bearer ${openaiKey}` },
        signal: AbortSignal.timeout(10000),
      })
      results.openaiStatus = r.status
    } catch (err) {
      results.openaiError = err instanceof Error ? err.message : String(err)
    }
  }

  return NextResponse.json(results)
}
