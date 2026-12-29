/** Browser-side conversation message reader and re-optimization route call. */

import {
  REOPTIMIZE_ROUTE,
  STATUS_ROUTE,
  extractConversationMessages,
} from './contexts.js'
import type {
  ConversationContextMessage,
  ReoptimizeErrorCode,
  ReoptimizeRequest,
  ReoptimizeResponse,
  VoiceStatusResponse,
} from './contexts.js'

export interface ConversationEventSourceLike {
  getSnapshot(): { entries?: unknown } | undefined
}

export interface ConversationBindingLike {
  readonly eventSource?: ConversationEventSourceLike
}

export interface ConversationSessionsLike {
  binding?(sessionId: string): ConversationBindingLike | undefined
}

export interface VoiceContextsApi {
  list(
    sessionId?: string,
    signal?: AbortSignal,
  ): Promise<
    | { ok: true; messages: ConversationContextMessage[] }
    | { ok: false; code: 'no-session' | 'unavailable' }
  >
  reoptimize(request: ReoptimizeRequest, signal?: AbortSignal): Promise<ReoptimizeResponse>
  status(signal?: AbortSignal): Promise<VoiceStatusResponse | undefined>
}

export interface VoiceContextsApiOptions {
  fetcher?: Fetcher
  sessions?: ConversationSessionsLike
  currentSessionId?: () => string | undefined
}

type Fetcher = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>

const ERROR_CODES: ReadonlySet<string> = new Set<ReoptimizeErrorCode>([
  'invalid', 'disabled', 'no-route', 'timeout', 'model-error', 'empty-output',
  'too-long', 'fidelity', 'short', 'network',
])

function readResponse(value: unknown): ReoptimizeResponse | undefined {
  if (value === null || typeof value !== 'object') return undefined
  const record = value as { ok?: unknown; text?: unknown; code?: unknown }
  if (record.ok === true && typeof record.text === 'string') return { ok: true, text: record.text }
  if (record.ok === false && typeof record.code === 'string' && ERROR_CODES.has(record.code)) {
    return { ok: false, code: record.code as ReoptimizeErrorCode }
  }
  return undefined
}

/** Create the popup's conversation reader and HTTP client; tests can inject fakes. */
export function createVoiceContextsApi(options: VoiceContextsApiOptions = {}): VoiceContextsApi {
  const resolveFetcher = (): Fetcher | undefined =>
    options.fetcher ?? (typeof fetch === 'function' ? fetch.bind(globalThis) : undefined)

  return {
    async list(sessionId?: string, signal?: AbortSignal) {
      if (signal?.aborted) return { ok: false as const, code: 'unavailable' as const }
      const target = sessionId ?? options.currentSessionId?.()
      if (typeof target !== 'string' || target === '' || typeof options.sessions?.binding !== 'function') {
        return { ok: false as const, code: 'no-session' as const }
      }
      try {
        const binding = options.sessions.binding(target)
        if (binding === undefined) return { ok: false as const, code: 'no-session' as const }
        const entries = binding.eventSource?.getSnapshot()?.entries
        if (!Array.isArray(entries)) return { ok: false as const, code: 'unavailable' as const }
        return { ok: true as const, messages: extractConversationMessages(entries) }
      } catch {
        return { ok: false as const, code: 'unavailable' as const }
      }
    },
    async reoptimize(request: ReoptimizeRequest, signal?: AbortSignal) {
      const send = resolveFetcher()
      if (send === undefined) return { ok: false, code: 'network' }
      try {
        const response = await send(REOPTIMIZE_ROUTE, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { accept: 'application/json', 'content-type': 'application/json' },
          body: JSON.stringify(request),
          signal,
        })
        const parsed = readResponse(await response.json())
        if (parsed !== undefined) return parsed
        return { ok: false, code: response.status === 400 ? 'invalid' : 'network' }
      } catch {
        return { ok: false, code: 'network' }
      }
    },
    async status(signal?: AbortSignal) {
      const send = resolveFetcher()
      if (send === undefined) return undefined
      try {
        const response = await send(STATUS_ROUTE, {
          method: 'GET',
          credentials: 'same-origin',
          headers: { accept: 'application/json' },
          signal,
        })
        if (!response.ok) return undefined
        const body = await response.json() as Partial<VoiceStatusResponse> | null
        if (body === null || typeof body !== 'object'
          || typeof body.enabled !== 'boolean'
          || typeof body.providerId !== 'string') {
          return undefined
        }
        return { enabled: body.enabled, providerId: body.providerId }
      } catch {
        return undefined
      }
    },
  }
}

export const defaultVoiceContextsApi = createVoiceContextsApi()
