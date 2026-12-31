/** Browser-side HTTP client for the completion panel's Host routes. */

import {
  GLOSSARY_SESSIONS_ROUTE,
  LEARN_ROUTE,
  REOPTIMIZE_ROUTE,
  SESSION_CONTEXT_ROUTE,
  SESSION_PROMPT_ROUTE,
  STATUS_ROUTE,
} from './contexts.js'
import type {
  GlossarySessionCacheRecord,
  GlossarySessionsRequest,
  GlossarySuggestion,
  LearnErrorCode,
  LearnRequest,
  LearnResponse,
  ReoptimizeErrorCode,
  ReoptimizeRequest,
  ReoptimizeResponse,
  SessionContextRequest,
  SessionContextResponse,
  SessionPromptRequest,
  SessionPromptResponse,
  VoiceStatusResponse,
} from './contexts.js'

export interface VoiceContextsApi {
  reoptimize(request: ReoptimizeRequest, signal?: AbortSignal): Promise<ReoptimizeResponse>
  learn(request: LearnRequest, signal?: AbortSignal): Promise<LearnResponse>
  glossaryFromSessions(request?: GlossarySessionsRequest, signal?: AbortSignal): Promise<LearnResponse>
  sessionPrompt(request: SessionPromptRequest, signal?: AbortSignal): Promise<SessionPromptResponse>
  syncSessionContext(request: SessionContextRequest, signal?: AbortSignal): Promise<SessionContextResponse>
  status(signal?: AbortSignal): Promise<VoiceStatusResponse | undefined>
}

export interface VoiceContextsApiOptions {
  fetcher?: Fetcher
}

type Fetcher = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>

const ERROR_CODES: ReadonlySet<string> = new Set<ReoptimizeErrorCode>([
  'invalid', 'disabled', 'no-route', 'timeout', 'model-error', 'empty-output',
  'too-long', 'fidelity', 'short', 'network',
])

const LEARN_ERROR_CODES: ReadonlySet<string> = new Set<LearnErrorCode>([
  'invalid', 'no-route', 'timeout', 'model-error', 'empty-output', 'bad-output',
  'too-long', 'config-unavailable', 'save-failed', 'no-conversation', 'network',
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

function readGlossarySuggestions(value: unknown): GlossarySuggestion[] | undefined {
  if (!Array.isArray(value)) return undefined
  const entries: GlossarySuggestion[] = []
  for (const item of value) {
    if (item === null || typeof item !== 'object') return undefined
    const from = (item as { from?: unknown }).from
    const to = (item as { to?: unknown }).to
    if (typeof from !== 'string' || typeof to !== 'string') return undefined
    entries.push({ from, to })
  }
  return entries
}

function readSessionCacheRecords(value: unknown): GlossarySessionCacheRecord[] | undefined {
  if (!Array.isArray(value)) return undefined
  const records: GlossarySessionCacheRecord[] = []
  for (const item of value) {
    if (item === null || typeof item !== 'object') return undefined
    const record = item as Record<string, unknown>
    if (typeof record.sessionId !== 'string' || record.sessionId === ''
      || typeof record.fingerprint !== 'string' || record.fingerprint === ''
      || typeof record.summary !== 'string') {
      return undefined
    }
    const entries = readGlossarySuggestions(record.entries)
    if (entries === undefined) return undefined
    records.push({
      sessionId: record.sessionId,
      fingerprint: record.fingerprint,
      summary: record.summary,
      entries,
    })
  }
  return records
}

function readLearnResponse(value: unknown): LearnResponse | undefined {
  if (value === null || typeof value !== 'object') return undefined
  const record = value as Record<string, unknown>
  if (record.ok === false && typeof record.code === 'string' && LEARN_ERROR_CODES.has(record.code)) {
    return { ok: false, code: record.code as LearnErrorCode }
  }
  if (record.ok !== true) return undefined
  const summary = typeof record.summary === 'string' ? record.summary : ''
  if (record.mode === 'glossary') {
    const entries = readGlossarySuggestions(record.entries)
    if (entries !== undefined) {
      const reused = typeof record.reused === 'number' && Number.isInteger(record.reused) && record.reused >= 0
        ? record.reused
        : undefined
      const analyzed = typeof record.analyzed === 'number' && Number.isInteger(record.analyzed) && record.analyzed >= 0
        ? record.analyzed
        : undefined
      const sessions = record.sessions === undefined ? undefined : readSessionCacheRecords(record.sessions)
      return {
        ok: true,
        mode: 'glossary',
        summary,
        entries,
        ...(record.partial === true ? { partial: true } : {}),
        ...(reused === undefined ? {} : { reused }),
        ...(analyzed === undefined ? {} : { analyzed }),
        ...(sessions === undefined ? {} : { sessions }),
      }
    }
  }
  return undefined
}

function readSessionPromptResponse(value: unknown): SessionPromptResponse | undefined {
  if (value === null || typeof value !== 'object') return undefined
  const record = value as Record<string, unknown>
  if (record.ok === false && typeof record.code === 'string' && LEARN_ERROR_CODES.has(record.code)) {
    return { ok: false, code: record.code as LearnErrorCode }
  }
  if (record.ok !== true) return undefined
  if (typeof record.summary !== 'string'
    || typeof record.outline !== 'string'
    || typeof record.prompt !== 'string'
    || !Array.isArray(record.terms)
    || !record.terms.every(term => typeof term === 'string')) {
    return undefined
  }
  return {
    ok: true,
    summary: record.summary,
    outline: record.outline,
    terms: record.terms as string[],
    prompt: record.prompt,
  }
}

function readSessionContextResponse(value: unknown): SessionContextResponse | undefined {
  if (value === null || typeof value !== 'object') return undefined
  const record = value as Record<string, unknown>
  if (record.ok === true) return { ok: true }
  if (record.ok === false && typeof record.code === 'string' && LEARN_ERROR_CODES.has(record.code)) {
    return { ok: false, code: record.code as LearnErrorCode }
  }
  return undefined
}

/** Create the popup's HTTP client; tests can inject a fake fetcher. */
export function createVoiceContextsApi(options: VoiceContextsApiOptions = {}): VoiceContextsApi {
  const resolveFetcher = (): Fetcher | undefined =>
    options.fetcher ?? (typeof fetch === 'function' ? fetch.bind(globalThis) : undefined)

  return {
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
    async learn(request: LearnRequest, signal?: AbortSignal) {
      const send = resolveFetcher()
      if (send === undefined) return { ok: false, code: 'network' }
      try {
        const response = await send(LEARN_ROUTE, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { accept: 'application/json', 'content-type': 'application/json' },
          body: JSON.stringify(request),
          signal,
        })
        const parsed = readLearnResponse(await response.json())
        if (parsed !== undefined) return parsed
        return { ok: false, code: response.status === 400 ? 'invalid' : 'network' }
      } catch {
        return { ok: false, code: 'network' }
      }
    },
    async glossaryFromSessions(request: GlossarySessionsRequest = {}, signal?: AbortSignal) {
      const send = resolveFetcher()
      if (send === undefined) return { ok: false, code: 'network' }
      try {
        const response = await send(GLOSSARY_SESSIONS_ROUTE, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { accept: 'application/json', 'content-type': 'application/json' },
          body: JSON.stringify(request),
          signal,
        })
        const parsed = readLearnResponse(await response.json())
        if (parsed !== undefined) return parsed
        return { ok: false, code: response.status === 400 ? 'invalid' : 'network' }
      } catch {
        return { ok: false, code: 'network' }
      }
    },
    async sessionPrompt(request: SessionPromptRequest, signal?: AbortSignal) {
      const send = resolveFetcher()
      if (send === undefined) return { ok: false, code: 'network' }
      try {
        const response = await send(SESSION_PROMPT_ROUTE, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { accept: 'application/json', 'content-type': 'application/json' },
          body: JSON.stringify(request),
          signal,
        })
        const parsed = readSessionPromptResponse(await response.json())
        if (parsed !== undefined) return parsed
        return { ok: false, code: response.status === 400 ? 'invalid' : 'network' }
      } catch {
        return { ok: false, code: 'network' }
      }
    },
    async syncSessionContext(request: SessionContextRequest, signal?: AbortSignal) {
      const send = resolveFetcher()
      if (send === undefined) return { ok: false, code: 'network' }
      try {
        const response = await send(SESSION_CONTEXT_ROUTE, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { accept: 'application/json', 'content-type': 'application/json' },
          body: JSON.stringify(request),
          signal,
        })
        const parsed = readSessionContextResponse(await response.json())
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
        return {
          enabled: body.enabled,
          providerId: body.providerId,
          ...(body.debugLog === true ? { debugLog: true } : {}),
        }
      } catch {
        return undefined
      }
    },
  }
}

export const defaultVoiceContextsApi = createVoiceContextsApi()
