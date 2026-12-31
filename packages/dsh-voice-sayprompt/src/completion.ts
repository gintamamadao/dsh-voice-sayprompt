/**
 * Transient metadata attached to a transcription result for the completion
 * panel. The browser bridge strips it before the official Voice input sees the
 * result; it is never persisted, logged or sent anywhere else.
 */

/** Field added to the Host transcription result and stripped by the Client bridge. */
export const COMPLETION_FIELD = 'saypromptCompletion'

export interface CompletionPayload {
  /** Text before the model rewrite, when it differs from the final result. */
  before?: string
  /** Number of protected tokens restored by one repair pass. */
  repaired?: number
  /** Number of protected tokens still missing when the optimizer fell back. */
  missing?: number
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function readCompletionPayload(value: unknown): CompletionPayload | undefined {
  if (!isRecord(value)) return undefined
  const payload: CompletionPayload = {}
  if (typeof value.before === 'string' && value.before !== '') payload.before = value.before
  if (typeof value.repaired === 'number' && Number.isInteger(value.repaired) && value.repaired > 0) {
    payload.repaired = value.repaired
  }
  if (typeof value.missing === 'number' && Number.isInteger(value.missing) && value.missing > 0) {
    payload.missing = value.missing
  }
  return Object.keys(payload).length === 0 ? undefined : payload
}
