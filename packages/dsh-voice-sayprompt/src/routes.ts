/** Authenticated Host routes used by the completion popup. */

import type { VoiceConfig } from './config.js'
import {
  GLOSSARY_SESSIONS_ROUTE,
  LEARN_ROUTE,
  SESSION_CONTEXT_ROUTE,
  SESSION_PROMPT_ROUTE,
  MAX_REOPTIMIZE_TEXT_CHARS,
  REOPTIMIZE_ROUTE,
  STATUS_ROUTE,
} from './contexts.js'
import type {
  GlossarySessionsRequest,
  LearnResponse,
  ReoptimizeErrorCode,
  ReoptimizeRequest,
  ReoptimizeResponse,
  SessionContextRegistry,
  SessionContextResponse,
  SessionPromptResponse,
  VoiceStatusResponse,
} from './contexts.js'
import {
  analyzeSamples,
  analyzeRecentConversationsGlossary,
  generateSessionPrompt,
  readLearnRequest,
  readGlossarySessionsRequest,
  readSessionContextRequest,
  readSessionPromptContext,
  readSessionPromptRequest,
} from './learn.js'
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

function readReoptimizeRequest(value: unknown): ReoptimizeRequest | undefined {
  if (!isRecord(value)) return undefined
  const text = value.text
  if (typeof text !== 'string' || text.trim() === '' || text.length > MAX_REOPTIMIZE_TEXT_CHARS) {
    return undefined
  }
  const sessionPrompt = value.sessionPrompt === undefined
    ? undefined
    : readSessionPromptContext(value.sessionPrompt)
  if (value.sessionPrompt !== undefined && sessionPrompt === undefined) return undefined
  return { text, ...(sessionPrompt === undefined ? {} : { sessionPrompt }) }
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
  sessionContexts?: SessionContextRegistry,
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
            ...(config.debugLog ? { debugLog: true } : {}),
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
            bypassMinChars: true,
            ...(input.sessionPrompt === undefined ? {} : { sessionPrompt: input.sessionPrompt }),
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
    {
      path: LEARN_ROUTE,
      methods: ['POST'],
      requestBody: 'buffered',
      async fetch(request: Request): Promise<Response> {
        let body: unknown
        try {
          body = await request.json()
        } catch {
          return json({ ok: false, code: 'invalid' } satisfies LearnResponse, 400)
        }
        const input = readLearnRequest(body)
        if (input === undefined) return json({ ok: false, code: 'invalid' } satisfies LearnResponse, 400)
        try {
          const result = await analyzeSamples(ctx, readConfig(), input, request.signal)
          return json(result)
        } catch (error) {
          if (request.signal.aborted) return new Response(null, { status: 499 })
          const reason = error instanceof Error ? error.message : String(error)
          console.warn(`${LOG_PREFIX} sample analysis failed: ${reason}`)
          return json({ ok: false, code: 'model-error' } satisfies LearnResponse)
        }
      },
    },
    {
      path: GLOSSARY_SESSIONS_ROUTE,
      methods: ['POST'],
      requestBody: 'buffered',
      async fetch(request: Request): Promise<Response> {
        let input: GlossarySessionsRequest = {}
        try {
          const raw = await request.text()
          if (raw.trim() !== '') {
            const body: unknown = JSON.parse(raw)
            const parsed = readGlossarySessionsRequest(body)
            if (parsed === undefined) {
              return json({ ok: false, code: 'invalid' } satisfies LearnResponse, 400)
            }
            input = parsed
          }
        } catch {
          return json({ ok: false, code: 'invalid' } satisfies LearnResponse, 400)
        }
        try {
          const result = await analyzeRecentConversationsGlossary(
            ctx,
            readConfig(),
            request.signal,
            input.cache ?? [],
          )
          return json(result)
        } catch (error) {
          if (request.signal.aborted) return new Response(null, { status: 499 })
          const reason = error instanceof Error ? error.message : String(error)
          console.warn(`${LOG_PREFIX} conversation glossary analysis failed: ${reason}`)
          return json({ ok: false, code: 'model-error' } satisfies LearnResponse)
        }
      },
    },
    {
      path: SESSION_PROMPT_ROUTE,
      methods: ['POST'],
      requestBody: 'buffered',
      async fetch(request: Request): Promise<Response> {
        let body: unknown
        try {
          body = await request.json()
        } catch {
          return json({ ok: false, code: 'invalid' } satisfies SessionPromptResponse, 400)
        }
        const input = readSessionPromptRequest(body)
        if (input === undefined) return json({ ok: false, code: 'invalid' } satisfies SessionPromptResponse, 400)
        try {
          const result = await generateSessionPrompt(ctx, readConfig(), input, request.signal)
          return json(result)
        } catch (error) {
          if (request.signal.aborted) return new Response(null, { status: 499 })
          const reason = error instanceof Error ? error.message : String(error)
          console.warn(`${LOG_PREFIX} session prompt analysis failed: ${reason}`)
          return json({ ok: false, code: 'model-error' } satisfies SessionPromptResponse)
        }
      },
    },
    {
      path: SESSION_CONTEXT_ROUTE,
      methods: ['POST'],
      requestBody: 'buffered',
      async fetch(request: Request): Promise<Response> {
        let body: unknown
        try {
          body = await request.json()
        } catch {
          return json({ ok: false, code: 'invalid' } satisfies SessionContextResponse, 400)
        }
        const input = readSessionContextRequest(body)
        if (input === undefined) return json({ ok: false, code: 'invalid' } satisfies SessionContextResponse, 400)
        if (sessionContexts === undefined) {
          return json({ ok: false, code: 'config-unavailable' } satisfies SessionContextResponse)
        }
        sessionContexts.active = input.context === null
          ? undefined
          : { sessionId: input.sessionId, ...input.context }
        return json({ ok: true } satisfies SessionContextResponse)
      },
    },
  ]
}
