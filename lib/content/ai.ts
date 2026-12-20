import 'server-only'

/**
 * Shared AI provider helper for the content engine.
 *
 * Prefers Gemini (GEMINI_API_KEY) and falls back to OpenAI
 * (OPENAI_API_KEY). All content modules route through `callAI` so
 * behaviour — retries, token budgets, error reporting — stays uniform.
 *
 * Key details for the Gemini path:
 * - Uses the `gemini-flash-lite-latest` alias so it always resolves to the
 *   current stable lite model without needing code changes on each rename.
 * - JSON prompts pass `responseMimeType: 'application/json'` so the model
 *   emits parseable JSON without code fences.
 */

export interface CallAIOptions {
  maxTokens?: number
  /** Ask the provider for strict JSON output (Gemini mime type). */
  json?: boolean
  /** Tag used in log lines when this call fails. */
  label?: string
}

interface GeminiResponse {
  candidates?: Array<{
    content?: { parts?: Array<{ text?: string; thoughtSignature?: string }> }
    finishReason?: string
  }>
  promptFeedback?: { blockReason?: string }
  error?: { message?: string; code?: number }
}

// Use the stable alias so this never needs updating when Google retires a version.
// gemini-flash-lite-latest supports responseMimeType and plain text equally.
const GEMINI_MODEL = 'gemini-3.1-flash-lite'

function extractText(data: GeminiResponse): string {
  const parts = data.candidates?.[0]?.content?.parts ?? []
  const textPart = parts.find(
    (p) => typeof p.text === 'string' && p.text.length > 0
  )
  return textPart?.text ?? ''
}

export async function callAI(prompt: string, options: CallAIOptions = {}): Promise<string> {
  const { maxTokens = 2000, json = false, label = 'callAI' } = options
  const geminiKey = process.env.GEMINI_API_KEY
  const apiKey = geminiKey ?? process.env.OPENAI_API_KEY

  if (!apiKey) {
    console.warn(`[${label}] No AI API key set; skipping AI call.`)
    return ''
  }

  // ------------------------------------------------------------------
  // Gemini path
  // ------------------------------------------------------------------
  if (geminiKey) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${apiKey}`

    const tokenBudgets = [Math.max(maxTokens * 2, 8192), 32768]

    for (let attempt = 1; attempt <= 3; attempt++) {
      const budget = tokenBudgets[Math.min(attempt - 1, tokenBudgets.length - 1)]
      const generationConfig: Record<string, unknown> = {
        maxOutputTokens: budget,
        temperature: 0.7,
      }
      if (json) generationConfig.responseMimeType = 'application/json'
      const withThinkingOff =
        json && attempt === 1
          ? { ...generationConfig, thinkingConfig: { thinkingBudget: 0 } }
          : generationConfig

      let data: GeminiResponse
      try {
        const response = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: withThinkingOff,
          }),
          signal: AbortSignal.timeout(120_000),
        })
        data = (await response.json().catch(() => ({}))) as GeminiResponse

        if (!response.ok || data.error) {
          const message = data.error?.message ?? `HTTP ${response.status}`
          const code = data.error?.code ?? response.status
          const isRateLimit = code === 429 || /quota|rate/i.test(message)
          console.warn(`[${label}] Gemini error (attempt ${attempt}): ${message}`)
          if ((isRateLimit || code >= 500) && attempt < 3) {
            await new Promise((r) => setTimeout(r, attempt * 5000))
            continue
          }
          throw new Error(`Gemini call failed: ${message}`)
        }
      } catch (err) {
        if (err instanceof Error && err.message.startsWith('Gemini call failed:')) throw err
        console.warn(`[${label}] Gemini network error (attempt ${attempt}):`, err)
        if (attempt < 3) {
          await new Promise((r) => setTimeout(r, attempt * 5000))
          continue
        }
        throw new Error(`Gemini network error: ${err instanceof Error ? err.message : String(err)}`)
      }

      const text = extractText(data)
      if (text) return text

      // No visible text — surface why before deciding to retry.
      const finishReason = data.candidates?.[0]?.finishReason
      const blockReason = data.promptFeedback?.blockReason
      console.warn(
        `[${label}] Gemini returned no text (attempt ${attempt}). finishReason=${finishReason ?? 'n/a'} blockReason=${blockReason ?? 'n/a'}`
      )

      if (blockReason) {
        throw new Error(`Gemini blocked the prompt: ${blockReason}`)
      }
      if (finishReason === 'MAX_TOKENS' && attempt < 3) {
        continue // retry with the escalated budget
      }
      if (attempt < 3) continue

      throw new Error(
        `Gemini returned an empty response (finishReason=${finishReason ?? 'unknown'})`
      )
    }
    throw new Error('Gemini call exhausted retries')
  }

  // ------------------------------------------------------------------
  // OpenAI fallback path
  // ------------------------------------------------------------------
  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'gpt-4o-mini',
      messages: [
        { role: 'system', content: json ? 'Respond with valid JSON only.' : undefined },
        { role: 'user', content: prompt },
      ].filter((m) => m.content !== undefined),
      temperature: 0.7,
      max_tokens: maxTokens,
      response_format: json ? { type: 'json_object' } : undefined,
    }),
  })
  const data = (await response.json().catch(() => ({}))) as {
    choices?: Array<{ message?: { content?: string } }>
    error?: { message?: string }
  }
  if (data.error) throw new Error(`OpenAI call failed: ${data.error.message}`)
  const content = data.choices?.[0]?.message?.content ?? ''
  if (!content) throw new Error('OpenAI returned an empty response')
  return content
}
