/**
 * Reference messages selected from the current conversation.
 *
 * The completion popup reads the Session event window on the Client and lets
 * the user pick recent user/assistant text messages. Only the selected message
 * text travels to the Host for the extra optimization pass.
 */

export const MAX_CONTEXT_MESSAGES = 20
export const MAX_CONTEXT_MESSAGE_CHARS = 12000
export const MAX_CONTEXT_TOTAL_CHARS = 30000
export const MAX_REOPTIMIZE_TEXT_CHARS = 30000

export const REOPTIMIZE_ROUTE = '/api/voice-prompt-optimizer/reoptimize'
export const STATUS_ROUTE = '/api/voice-prompt-optimizer/status'

export type ConversationContextRole = 'user' | 'assistant'

export interface ConversationContextMessage {
  id: string
  seq: number
  role: ConversationContextRole
  text: string
  time?: number
}

export interface ReoptimizeMessage {
  role: ConversationContextRole
  text: string
}

export interface ReoptimizeRequest {
  text: string
  messages: ReoptimizeMessage[]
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
}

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

function messageOf(event: Record<string, unknown>): { role: ConversationContextRole; text: string } | undefined {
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

/**
 * Derive recent user/assistant text messages from the Client's current
 * Session event window. Transient chunks, tool activity, reasoning, images and
 * injected context are excluded. Surface replacement removes the superseded
 * messages before newer ones are added.
 */
export function extractConversationMessages(entries: unknown): ConversationContextMessage[] {
  if (!Array.isArray(entries)) return []
  const active = new Map<number, ConversationContextMessage>()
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
      text: truncate(parsed.text, MAX_CONTEXT_MESSAGE_CHARS),
      ...(typeof event.time === 'number' ? { time: event.time } : {}),
    })
  }

  const ordered = [...active.values()].sort((left, right) => left.seq - right.seq)
  const selected: ConversationContextMessage[] = []
  let total = 0
  for (let index = ordered.length - 1; index >= 0 && selected.length < MAX_CONTEXT_MESSAGES; index -= 1) {
    const message = ordered[index]
    const remaining = MAX_CONTEXT_TOTAL_CHARS - total
    if (remaining <= 0) break
    const text = truncate(message.text, remaining)
    if (text.trim() === '') continue
    selected.push({ ...message, text })
    total += text.length
  }
  return selected.reverse()
}
