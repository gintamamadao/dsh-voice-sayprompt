/** Authenticated Host route used by the completion popup to re-optimize with conversation context. */

import type { VoiceConfig } from './config.js'
import {
  MAX_CONTEXT_MESSAGE_CHARS,
  MAX_CONTEXT_MESSAGES,
  MAX_CONTEXT_TOTAL_CHARS,
  MAX_REOPTIMIZE_TEXT_CHARS,
  REOPTIMIZE_ROUTE,
  STATUS_ROUTE,
} from './contexts.js'
import type {
  ReoptimizeErrorCode,
  ReoptimizeMessage,
  ReoptimizeRequest,
  ReoptimizeResponse,
  VoiceStatusResponse,
} from './contexts.js'
import { optimizeTranscriptResult } from './optimizer.js'
import type { VoiceOptimizerContext } from './optimizer.js'

export interface VoiceContextRoute {
  readonly path: string
  readonly methods: readonly ('GET' | 'HEAD' | 'POST')[]
  readonly requestBody: 'buffered' | 'streaming'
  readonly fetch: (request: Request) => Promise<Response>
}

const LOG_PREFIX = '[voice-prompt-optimizer]'

function json(value: unknown, status = 200): Response {
  return Response.json(value, {
    status,
    headers: { 'cache-control': 'no-store' },
  })
}

function failure(code: ReoptimizeErrorCode, status = 200): Response {
  return json({ ok: false, code } satisfies ReoptimizeResponse, status)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function readMessages(value: unknown): ReoptimizeMessage[] | undefined {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.length > MAX_CONTEXT_MESSAGES) return undefined
  const messages: ReoptimizeMessage[] = []
  let total = 0
  for (const item of value) {
    if (!isRecord(item)) return undefined
    const role = item.role
    const text = item.text
    if ((role !== 'user' && role !== 'assistant')
      || typeof text !== 'string'
      || text.trim() === ''
      || text.length > MAX_CONTEXT_MESSAGE_CHARS) {
      return undefined
    }
    total += text.length
    if (total > MAX_CONTEXT_TOTAL_CHARS) return undefined
    messages.push({ role, text })
  }
  return messages
}

function readReoptimizeRequest(value: unknown): ReoptimizeRequest | undefined {
  if (!isRecord(value)) return undefined
  const text = value.text
  if (typeof text !== 'string' || text.trim() === '' || text.length > MAX_REOPTIMIZE_TEXT_CHARS) {
    return undefined
  }
  const messages = readMessages(value.messages)
  if (messages === undefined) return undefined
  return { text, messages }
}

function outcomeFailureCode(code: string | undefined): ReoptimizeErrorCode {
  switch (code) {
    case 'disabled':
    case 'short':
    case 'no-route':
    case 'empty-output':
    case 'too-long':
    case 'fidelity':
    case 'timeout':
      return code
    default:
      return 'model-error'
  }
}

/**
 * Build the owner-only route. Every call reads the live volatile config, so
 * edits on the settings page affect the very next request.
 */
export function createVoiceContextRoutes(
  ctx: VoiceOptimizerContext,
  readConfig: () => VoiceConfig,
): VoiceContextRoute[] {
  return [
    {
      path: STATUS_ROUTE,
      methods: ['GET'],
      requestBody: 'buffered',
      async fetch(): Promise<Response> {
        try {
          const config = readConfig()
          return json({
            enabled: config.enabled,
            providerId: config.providerId,
          } satisfies VoiceStatusResponse)
        } catch (error) {
          const reason = error instanceof Error ? error.message : String(error)
          console.warn(`${LOG_PREFIX} failed to read status: ${reason}`)
          return failure('model-error')
        }
      },
    },
    {
      path: REOPTIMIZE_ROUTE,
      methods: ['POST'],
      requestBody: 'buffered',
      async fetch(request: Request): Promise<Response> {
        let body: unknown
        try {
          body = await request.json()
        } catch {
          return failure('invalid', 400)
        }
        const input = readReoptimizeRequest(body)
        if (input === undefined) return failure('invalid', 400)

        const config = readConfig()
        if (!config.enabled) return failure('disabled')

        try {
          const outcome = await optimizeTranscriptResult(ctx, config, input.text, request.signal, {
            messages: input.messages,
            bypassMinChars: true,
          })
          if (outcome.optimized) {
            return json({ ok: true, text: outcome.text } satisfies ReoptimizeResponse)
          }
          return failure(outcomeFailureCode(outcome.code))
        } catch (error) {
          if (request.signal.aborted) return new Response(null, { status: 499 })
          const reason = error instanceof Error ? error.message : String(error)
          console.warn(`${LOG_PREFIX} re-optimization failed: ${reason}`)
          return failure('model-error')
        }
      },
    },
  ]
}
