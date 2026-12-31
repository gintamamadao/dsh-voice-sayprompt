/**
 * Browser-local debug records for the SayPrompt pipeline.
 *
 * Records live only in this browser profile's localStorage. They contain stage
 * names, success flags, timings, outcome codes, character counts and fixture
 * ids — never transcript text, optimized text, audio, conversation content or
 * configuration values. Recording is opt-in through the `debugLog` setting.
 */

import {
  newTraceId,
  readDebugPayload,
  readDebugStage,
} from './debug-trace.js'
import type { DebugPayload, DebugStage } from './debug-trace.js'
import { MAX_DEBUG_LOG_STORAGE_CHARS } from './local-quotas.js'

export const DEBUG_LOG_STORAGE_KEY = 'voice-prompt-optimizer:debug-log:v1'
export const DEBUG_LOG_FORMAT = 'sayprompt-debug-log/v1'
export const MAX_STORED_DEBUG_RECORDS = 100
const MAX_DEBUG_STAGES_PER_RECORD = 40

const listeners = new Set<() => void>()

export interface DebugRecord extends DebugPayload {
  sessionId?: string
}

function storage(): Storage | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage
  } catch {
    return undefined
  }
}

function notify(): void {
  for (const listener of [...listeners]) {
    try { listener() } catch { /* a broken UI subscriber must not break recording */ }
  }
}

function readStoredRecord(value: unknown): DebugRecord | undefined {
  const payload = readDebugPayload(value)
  if (payload === undefined || value === null || typeof value !== 'object') return undefined
  const sessionId = (value as { sessionId?: unknown }).sessionId
  return {
    ...payload,
    ...(typeof sessionId === 'string' && sessionId !== '' ? { sessionId: sessionId.slice(0, 200) } : {}),
  }
}

/** Read all valid local records (oldest first). */
export function loadDebugLog(): DebugRecord[] {
  const store = storage()
  if (store === undefined) return []
  try {
    const raw = store.getItem(DEBUG_LOG_STORAGE_KEY)
    if (raw === null || raw === '') return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    const records: DebugRecord[] = []
    for (const item of parsed) {
      const record = readStoredRecord(item)
      if (record !== undefined) records.push(record)
    }
    return records
  } catch {
    return []
  }
}

/** Stable primitive snapshot for React's useSyncExternalStore. */
export function countDebugLog(): number {
  return loadDebugLog().length
}

export function subscribeDebugLog(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

function compact(records: DebugRecord[]): DebugRecord[] {
  let next = [...records]
  while (next.length > MAX_STORED_DEBUG_RECORDS) next = next.slice(1)
  while (next.length > 0 && JSON.stringify(next).length > MAX_DEBUG_LOG_STORAGE_CHARS) next = next.slice(1)
  return next
}

function save(records: DebugRecord[]): boolean {
  const store = storage()
  if (store === undefined) return false
  const clean = compact(records)
  try {
    store.setItem(DEBUG_LOG_STORAGE_KEY, JSON.stringify(clean))
    notify()
    return true
  } catch {
    return false
  }
}

/**
 * Store one Host pipeline payload. Returns its trace id when written, or
 * undefined when storage is unavailable. Duplicate trace ids are ignored.
 */
export function recordDebugPayload(payload: DebugPayload, sessionId?: string): string | undefined {
  const clean = readDebugPayload(payload)
  if (clean === undefined) return undefined
  const records = loadDebugLog()
  if (records.some(record => record.traceId === clean.traceId)) return clean.traceId
  records.push({
    ...clean,
    ...(typeof sessionId === 'string' && sessionId !== '' ? { sessionId: sessionId.slice(0, 200) } : {}),
  })
  return save(records) ? clean.traceId : undefined
}

/** Store a client-observed failure that has no Host payload (for example an ASR error). */
export function recordDebugFailure(stage: DebugStage, sessionId?: string): string | undefined {
  const clean = readDebugStage(stage)
  if (clean === undefined) return undefined
  const payload: DebugPayload = {
    traceId: newTraceId(),
    at: new Date().toISOString(),
    stages: [clean],
  }
  return recordDebugPayload(payload, sessionId)
}

/** Append a later pipeline stage (panel, confirm, dismiss, re-optimize) to one trace. */
export function appendDebugStage(traceId: string, stage: DebugStage): boolean {
  if (typeof traceId !== 'string' || traceId === '') return false
  const clean = readDebugStage(stage)
  if (clean === undefined) return false
  const records = loadDebugLog()
  const record = records.find(entry => entry.traceId === traceId)
  if (record === undefined || record.stages.length >= MAX_DEBUG_STAGES_PER_RECORD) return false
  record.stages = [...record.stages, clean]
  return save(records)
}

export function clearDebugLog(): boolean {
  const store = storage()
  if (store === undefined) return false
  try {
    store.removeItem(DEBUG_LOG_STORAGE_KEY)
    notify()
    return true
  } catch {
    return false
  }
}

/** Re-apply count and character caps to the already stored debug records. */
export function compactDebugLog(): boolean {
  const store = storage()
  if (store === undefined) return false
  try {
    const raw = store.getItem(DEBUG_LOG_STORAGE_KEY)
    if (raw === null || raw === '') return true
    const clean = compact(loadDebugLog())
    const serialized = JSON.stringify(clean)
    if (serialized !== raw) store.setItem(DEBUG_LOG_STORAGE_KEY, serialized)
    return true
  } catch {
    return false
  }
}

/** Pretty JSON export suitable for later offline inspection. */
export function exportDebugLog(exportedAt: Date = new Date()): string {
  const records = loadDebugLog()
  return JSON.stringify({
    format: DEBUG_LOG_FORMAT,
    exportedAt: exportedAt.toISOString(),
    count: records.length,
    records,
  }, null, 2) + '\n'
}
