/**
 * Shared metadata for the optional local debug log.
 *
 * Stages carry only structural facts: which pipeline node ran, whether it
 * succeeded, how long it took, outcome codes, character counts, recognizer
 * and model ids. They never carry transcript text, optimized text, audio,
 * conversation content or configuration values. Host and Client both import
 * this module; it performs no I/O.
 */

export const DEBUG_FIELD = 'saypromptDebug'

export interface DebugStage {
  name: string
  ok: boolean
  ms?: number
  code?: string
  detail?: string
}

export interface DebugPayload {
  traceId: string
  at: string
  stages: DebugStage[]
}

export interface DebugRecorder {
  record(payload: DebugPayload, sessionId?: string): string | undefined
  append(traceId: string, stage: DebugStage): void
}

const MAX_STAGE_NAME_CHARS = 40
const MAX_CODE_CHARS = 80
const MAX_DETAIL_CHARS = 300
const MAX_TRACE_CHARS = 100
const MAX_STAGES = 40

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function cleanText(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  if (trimmed === '') return undefined
  return trimmed.length > max ? `${trimmed.slice(0, max - 1)}…` : trimmed
}

/** Validate one stage; invalid control characters in names/codes are dropped. */
export function readDebugStage(value: unknown): DebugStage | undefined {
  if (!isRecord(value)) return undefined
  if (typeof value.ok !== 'boolean') return undefined
  const name = cleanText(value.name, MAX_STAGE_NAME_CHARS)
  if (name === undefined) return undefined
  const ms = typeof value.ms === 'number' && Number.isFinite(value.ms) && value.ms >= 0
    ? Math.min(Math.round(value.ms), 600_000)
    : undefined
  const code = cleanText(value.code, MAX_CODE_CHARS)
  const detail = cleanText(value.detail, MAX_DETAIL_CHARS)
  return {
    name,
    ok: value.ok,
    ...(ms === undefined ? {} : { ms }),
    ...(code === undefined ? {} : { code }),
    ...(detail === undefined ? {} : { detail }),
  }
}

/** Validate the Host → Client debug payload before it is recorded. */
export function readDebugPayload(value: unknown): DebugPayload | undefined {
  if (!isRecord(value)) return undefined
  const traceId = cleanText(value.traceId, MAX_TRACE_CHARS)
  if (traceId === undefined) return undefined
  if (typeof value.at !== 'string' || Number.isNaN(Date.parse(value.at))) return undefined
  if (!Array.isArray(value.stages) || value.stages.length === 0 || value.stages.length > MAX_STAGES) return undefined
  const stages: DebugStage[] = []
  for (const item of value.stages) {
    const stage = readDebugStage(item)
    if (stage === undefined) return undefined
    stages.push(stage)
  }
  return { traceId, at: value.at, stages }
}

/** Unique id for a trace, safe in browsers and Node. */
export function newTraceId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  } catch {
    // Fall through to the timestamp-based id below.
  }
  return `trace-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}
