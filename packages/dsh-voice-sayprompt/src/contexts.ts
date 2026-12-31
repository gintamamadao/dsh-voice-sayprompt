/**
 * Shared contracts for the completion panel's session and glossary analysis.
 */

export const MAX_REOPTIMIZE_TEXT_CHARS = 30000

export const REOPTIMIZE_ROUTE = '/api/voice-prompt-optimizer/reoptimize'
export const STATUS_ROUTE = '/api/voice-prompt-optimizer/status'
export const LEARN_ROUTE = '/api/voice-prompt-optimizer/learn'
export const GLOSSARY_SESSIONS_ROUTE = '/api/voice-prompt-optimizer/glossary-from-sessions'
export const SESSION_PROMPT_ROUTE = '/api/voice-prompt-optimizer/session-prompt'
export const SESSION_CONTEXT_ROUTE = '/api/voice-prompt-optimizer/session-context'

export const MAX_LEARN_SAMPLES = 30
export const MAX_LEARN_FIELD_CHARS = 4000
export const MAX_LEARN_TOTAL_CHARS = 120_000
export const MAX_GLOSSARY_SUGGESTIONS = 30
export const MAX_CACHED_SESSIONS = 100
export const MAX_CACHED_SESSION_ENTRIES = 200
export const MAX_CACHED_SAMPLE_ENTRIES = 200
export const MAX_SESSION_MESSAGES = 200
export const MAX_SESSION_MESSAGE_CHARS = 20000
export const MAX_SESSION_TOTAL_CHARS = 120000
export const MAX_SESSION_OUTLINE_CHARS = 8000
export const MAX_SESSION_TERMS = 50
export const MAX_SESSION_TERM_CHARS = 300
export const MAX_SESSION_PROMPT_CHARS = 4000

export type ConversationRole = 'user' | 'assistant'

export interface ConversationMessage {
  id: string
  seq: number
  role: ConversationRole
  text: string
  time?: number
}

export interface ReoptimizeRequest {
  text: string
  /** Optional session-scoped outline, terms and prompt. */
  sessionPrompt?: SessionPromptContext
}

export type ReoptimizeErrorCode =
  | 'invalid'
  | 'disabled'
  | 'no-route'
  | 'timeout'
  | 'model-error'
  | 'empty-output'
  | 'too-long'
  | 'fidelity'
  | 'short'
  | 'network'

export type ReoptimizeResponse =
  | { ok: true; text: string }
  | { ok: false; code: ReoptimizeErrorCode }

export interface VoiceStatusResponse {
  enabled: boolean
  providerId: string
  /** Present only when local pipeline debug recording is enabled. */
  debugLog?: boolean
}

export type LearnMode = 'glossary'

export interface LearnSample {
  raw: string
  optimized: string
  finalText?: string
  createdAt?: string
}

export interface LearnRequest {
  mode: LearnMode
  samples: LearnSample[]
  /** Glossary suggestions already cached locally from earlier samples; avoid duplicates. */
  existingEntries?: GlossarySuggestion[]
}

export interface GlossarySuggestion {
  from: string
  to: string
}

/** One conversation's cached glossary analysis, keyed by its content fingerprint. */
export interface GlossarySessionCacheRecord {
  sessionId: string
  fingerprint: string
  summary: string
  entries: GlossarySuggestion[]
}

export interface GlossarySessionsRequest {
  cache?: GlossarySessionCacheRecord[]
}

export interface SessionPromptContext {
  prompt: string
  outline: string
  terms: string[]
}

export interface SessionPromptProfile extends SessionPromptContext {
  sessionId: string
  summary?: string
  updatedAt: string
}

export interface SessionPromptRequest {
  sessionId: string
}

export type SessionPromptResponse =
  | ({ ok: true; summary: string } & SessionPromptContext)
  | { ok: false; code: LearnErrorCode }

export interface SessionContextRequest {
  sessionId: string
  context: SessionPromptContext | null
}

export type SessionContextResponse = { ok: true } | { ok: false; code: LearnErrorCode }

/** One queued session context set by the Client right before a SayPrompt transcription. */
export interface SessionContextQueueEntry {
  sessionId: string
  context: SessionPromptContext | null
  at: number
}

/**
 * In-memory FIFO queue of session contexts. The Client awaits one sync right
 * before starting each transcription, so pairing stays in order even when two
 * quick recordings deliver both syncs before the first transcribe arrives.
 */
export interface SessionContextRegistry {
  entries: SessionContextQueueEntry[]
}

export const MAX_SESSION_CONTEXT_QUEUE = 16
export const SESSION_CONTEXT_TTL_MS = 60_000

/**
 * Queue the context for one upcoming transcription. An empty context is
 * queued too: it consumes its own slot instead of clearing an earlier one.
 */
export function enqueueSessionContext(
  registry: SessionContextRegistry,
  sessionId: string,
  context: SessionPromptContext | null,
  now: number = Date.now(),
): void {
  registry.entries.push({ sessionId, context, at: now })
  while (registry.entries.length > MAX_SESSION_CONTEXT_QUEUE) registry.entries.shift()
}

/**
 * Consume the context for the next transcription. Stale entries (for example
 * a sync whose transcription never reached the provider) are dropped first.
 */
export function takeSessionContext(
  registry: SessionContextRegistry,
  now: number = Date.now(),
): SessionContextQueueEntry | undefined {
  while (registry.entries.length > 0) {
    const entry = registry.entries.shift()
    if (entry === undefined) break
    if (now - entry.at <= SESSION_CONTEXT_TTL_MS) return entry
  }
  return undefined
}

export type LearnSuggestion =
  | ({ mode: 'session'; summary: string } & SessionPromptContext)
  | { mode: 'glossary'; summary: string; entries: GlossarySuggestion[] }

export type LearnErrorCode =
  | 'invalid'
  | 'no-route'
  | 'timeout'
  | 'model-error'
  | 'empty-output'
  | 'bad-output'
  | 'too-long'
  | 'config-unavailable'
  | 'save-failed'
  | 'no-conversation'
  | 'network'

export type LearnResponse =
  | {
    ok: true
    mode: 'glossary'
    summary: string
    entries: GlossarySuggestion[]
    partial?: boolean
    /** Sessions reused from the local cache (no model call). */
    reused?: number
    /** Sessions analyzed and completed in this run. */
    analyzed?: number
    /** Updated cache records for the handled sessions. */
    sessions?: GlossarySessionCacheRecord[]
  }
  | { ok: false; code: LearnErrorCode }

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function truncate(value: string, max: number): string {
  if (value.length <= max) return value
  if (max <= 1) return value.slice(0, Math.max(0, max))
  return `${value.slice(0, max - 1)}…`
}

function extractText(content: unknown): string {
  if (!Array.isArray(content)) return ''
  const parts: string[] = []
  for (const block of content) {
    if (!isRecord(block) || block.type !== 'text' || typeof block.text !== 'string') continue
    const text = block.text.trim()
    if (text !== '') parts.push(text)
  }
  return parts.join('\n').trim()
}

function messageOf(event: Record<string, unknown>): { role: ConversationRole; text: string } | undefined {
  const data = event.data
  if (!isRecord(data)) return undefined
  if (event.type === 'user/message') {
    const source = data.source
    // Only direct human prompts; skip injected context, skill content, notices, etc.
    if (!isRecord(source) || source.kind !== 'user') return undefined
    const text = extractText(data.content)
    return text === '' ? undefined : { role: 'user', text }
  }
  if (event.type === 'assistant/message') {
    const message = data.message
    if (!isRecord(message)) return undefined
    const text = extractText(message.content)
    return text === '' ? undefined : { role: 'assistant', text }
  }
  return undefined
}

/** Full text of direct human messages in a batch of appended session entries. */
export function extractSentUserMessages(entries: unknown): Array<{ seq: number; text: string }> {
  if (!Array.isArray(entries)) return []
  const messages: Array<{ seq: number; text: string }> = []
  for (const entry of entries) {
    if (!isRecord(entry) || entry.type !== 'event') continue
    const event = entry.event
    if (!isRecord(event) || event.type !== 'user/message') continue
    const seq = event.seq
    if (typeof seq !== 'number' || !Number.isFinite(seq)) continue
    const parsed = messageOf(event)
    if (parsed === undefined || parsed.role !== 'user') continue
    messages.push({ seq, text: parsed.text })
  }
  return messages
}

function collectConversationMessages(
  entries: unknown,
  limits: { maxMessages: number; maxMessageChars: number; maxTotalChars: number },
): ConversationMessage[] {
  if (!Array.isArray(entries)) return []
  const active = new Map<number, ConversationMessage>()
  for (const entry of entries) {
    if (!isRecord(entry) || entry.type !== 'event') continue
    const event = entry.event
    if (!isRecord(event) || typeof event.type !== 'string') continue
    const seq = event.seq
    if (typeof seq !== 'number' || !Number.isFinite(seq)) continue

    const surfaceOp = event.surfaceOp
    if (isRecord(surfaceOp) && surfaceOp.op === 'replace'
      && typeof surfaceOp.startSeq === 'number' && typeof surfaceOp.endSeq === 'number') {
      for (const activeSeq of [...active.keys()]) {
        if (activeSeq >= surfaceOp.startSeq && activeSeq <= surfaceOp.endSeq) active.delete(activeSeq)
      }
    }

    const parsed = messageOf(event)
    if (parsed === undefined) continue
    active.set(seq, {
      id: `msg-${seq}`,
      seq,
      role: parsed.role,
      text: truncate(parsed.text, limits.maxMessageChars),
      ...(typeof event.time === 'number' ? { time: event.time } : {}),
    })
  }

  const ordered = [...active.values()].sort((left, right) => left.seq - right.seq)
  const selected: ConversationMessage[] = []
  let total = 0
  for (let index = ordered.length - 1; index >= 0 && selected.length < limits.maxMessages; index -= 1) {
    const message = ordered[index]
    const remaining = limits.maxTotalChars - total
    if (remaining <= 0) break
    const text = truncate(message.text, remaining)
    if (text.trim() === '') continue
    selected.push({ ...message, text })
    total += text.length
  }
  return selected.reverse()
}

/**
 * Extract valid user/assistant turns for whole-session analysis. Transient
 * chunks, tool activity, reasoning, images and injected context are excluded.
 * Surface replacement removes superseded messages before newer ones are added.
 */
export function extractFullSessionMessages(entries: unknown): ConversationMessage[] {
  return collectConversationMessages(entries, {
    maxMessages: MAX_SESSION_MESSAGES,
    maxMessageChars: MAX_SESSION_MESSAGE_CHARS,
    maxTotalChars: MAX_SESSION_TOTAL_CHARS,
  })
}

/**
 * Extract every valid user/assistant text turn without truncating long
 * conversations. Used only by batched on-demand glossary analysis, which
 * splits the result into bounded batches instead of dropping earlier turns.
 */
export function extractAllSessionMessages(entries: unknown): ConversationMessage[] {
  return collectConversationMessages(entries, {
    maxMessages: Number.MAX_SAFE_INTEGER,
    maxMessageChars: Number.MAX_SAFE_INTEGER,
    maxTotalChars: Number.MAX_SAFE_INTEGER,
  })
}
