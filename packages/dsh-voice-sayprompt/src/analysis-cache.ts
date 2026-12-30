/**
 * Browser-local memory for glossary analysis.
 *
 * It stores content fingerprints and the resulting glossary suggestions (plus
 * a short summary) so unchanged conversations and voice samples are not sent
 * to the model again. Raw conversation text and raw sample text are never
 * stored here. Like the other local records, the cache lives only in this
 * browser profile's localStorage and never leaves the device.
 */

import {
  MAX_CACHED_SAMPLE_ENTRIES,
  MAX_CACHED_SESSION_ENTRIES,
  MAX_CACHED_SESSIONS,
} from './contexts.js'
import type { GlossarySessionCacheRecord, GlossarySuggestion } from './contexts.js'

export const SESSION_GLOSSARY_CACHE_KEY = 'voice-prompt-optimizer:session-glossary-cache:v1'
export const SAMPLE_GLOSSARY_CACHE_KEY = 'voice-prompt-optimizer:sample-glossary-cache:v1'
export const MAX_CACHED_SESSION_CACHE_CHARS = 200_000
export const MAX_CACHED_SAMPLE_RECORDS = 300
const MAX_TERM_CHARS = 200
const MAX_SUMMARY_CHARS = 1200

export interface CachedSessionGlossary extends GlossarySessionCacheRecord {
  analyzedAt: string
}

export interface SampleAnalysisRecord {
  fingerprint: string
  analyzedAt: string
}

export interface SampleGlossaryMemory {
  analyzed: Record<string, SampleAnalysisRecord>
  summary: string
  entries: GlossarySuggestion[]
  updatedAt: string
}

function storage(): Storage | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage
  } catch {
    return undefined
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function readEntries(value: unknown, max: number): GlossarySuggestion[] {
  if (!Array.isArray(value)) return []
  const entries: GlossarySuggestion[] = []
  const seen = new Set<string>()
  for (const item of value) {
    if (entries.length >= max) break
    if (!isRecord(item)) continue
    if (typeof item.from !== 'string' || typeof item.to !== 'string') continue
    const from = item.from.trim()
    const to = item.to.trim()
    if (from === '' || to === '' || from === to) continue
    if (from.length > MAX_TERM_CHARS || to.length > MAX_TERM_CHARS) continue
    if (seen.has(from)) continue
    seen.add(from)
    entries.push({ from, to })
  }
  return entries
}

function readSummary(value: unknown): string {
  return typeof value === 'string' ? value.trim().slice(0, MAX_SUMMARY_CHARS) : ''
}

function readIsoDate(value: unknown, fallback: string): string {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? value : fallback
}

/** Merge incoming suggestions into a cached pool, keeping the newest entries. */
export function mergeGlossarySuggestions(
  existing: readonly GlossarySuggestion[],
  incoming: readonly GlossarySuggestion[],
  max: number = MAX_CACHED_SAMPLE_ENTRIES,
): GlossarySuggestion[] {
  const incomingFrom = new Set(incoming.map(entry => entry.from))
  const merged = existing.filter(entry => !incomingFrom.has(entry.from)).concat(incoming)
  return readEntries(merged.slice(-max), max)
}

function readSessionRecord(value: unknown): CachedSessionGlossary | undefined {
  if (!isRecord(value)) return undefined
  if (typeof value.sessionId !== 'string' || value.sessionId === '') return undefined
  if (typeof value.fingerprint !== 'string' || value.fingerprint === '') return undefined
  if (typeof value.summary !== 'string') return undefined
  return {
    sessionId: value.sessionId,
    fingerprint: value.fingerprint,
    summary: readSummary(value.summary),
    entries: readEntries(value.entries, MAX_CACHED_SESSION_ENTRIES),
    analyzedAt: readIsoDate(value.analyzedAt, new Date(0).toISOString()),
  }
}

/** Read the cached per-conversation glossary results, newest first. */
export function loadSessionGlossaryCache(): CachedSessionGlossary[] {
  const store = storage()
  if (store === undefined) return []
  try {
    const raw = store.getItem(SESSION_GLOSSARY_CACHE_KEY)
    if (raw === null || raw === '') return []
    const parsed: unknown = JSON.parse(raw)
    const list = Array.isArray(parsed) ? parsed : (isRecord(parsed) && Array.isArray(parsed.sessions) ? parsed.sessions : [])
    const sessions: CachedSessionGlossary[] = []
    const seen = new Set<string>()
    for (const item of list) {
      const record = readSessionRecord(item)
      if (record === undefined || seen.has(record.sessionId)) continue
      seen.add(record.sessionId)
      sessions.push(record)
    }
    return sessions
      .sort((left, right) => Date.parse(right.analyzedAt) - Date.parse(left.analyzedAt))
      .slice(0, MAX_CACHED_SESSIONS)
  } catch {
    return []
  }
}

function persistSessionCache(records: CachedSessionGlossary[]): CachedSessionGlossary[] {
  const store = storage()
  if (store === undefined) return records
  let next = records
    .slice()
    .sort((left, right) => Date.parse(right.analyzedAt) - Date.parse(left.analyzedAt))
    .slice(0, MAX_CACHED_SESSIONS)
  const write = (candidate: CachedSessionGlossary[]): boolean => {
    try {
      store.setItem(SESSION_GLOSSARY_CACHE_KEY, JSON.stringify(candidate))
      return true
    } catch {
      return false
    }
  }
  while (next.length > 1 && JSON.stringify(next).length > MAX_CACHED_SESSION_CACHE_CHARS) {
    next = next.slice(0, -1)
  }
  if (!write(next)) {
    while (next.length > 1) {
      next = next.slice(0, -1)
      if (write(next)) return next
    }
    // A single oversized record: keep its identifiers and summary, drop entries.
    next = next.map(record => ({ ...record, entries: [] }))
    write(next)
  }
  return next
}

/**
 * Store the Host-returned cache records for handled sessions.
 * Existing records for other sessions are kept; matching session ids are replaced.
 */
export function mergeSessionGlossaryCache(
  records: readonly GlossarySessionCacheRecord[],
  now: Date = new Date(),
): CachedSessionGlossary[] {
  const existing = loadSessionGlossaryCache()
  const byId = new Map(existing.map(record => [record.sessionId, record]))
  const analyzedAt = now.toISOString()
  for (const record of records) {
    const read = readSessionRecord({ ...record, analyzedAt })
    if (read === undefined) continue
    byId.set(read.sessionId, read)
  }
  return persistSessionCache([...byId.values()])
}

/** Cache records in the request shape expected by the Host route. */
export function toSessionCacheRecords(
  records: readonly CachedSessionGlossary[],
): GlossarySessionCacheRecord[] {
  return records.map(({ sessionId, fingerprint, summary, entries }) => ({
    sessionId, fingerprint, summary, entries,
  }))
}

export function emptySampleGlossaryMemory(): SampleGlossaryMemory {
  return { analyzed: {}, summary: '', entries: [], updatedAt: new Date(0).toISOString() }
}

/** Read the per-sample cache and accumulated suggestions. */
export function loadSampleGlossaryMemory(): SampleGlossaryMemory {
  const store = storage()
  if (store === undefined) return emptySampleGlossaryMemory()
  try {
    const raw = store.getItem(SAMPLE_GLOSSARY_CACHE_KEY)
    if (raw === null || raw === '') return emptySampleGlossaryMemory()
    const parsed: unknown = JSON.parse(raw)
    if (!isRecord(parsed)) return emptySampleGlossaryMemory()
    const analyzed: Record<string, SampleAnalysisRecord> = {}
    if (isRecord(parsed.analyzed)) {
      for (const [id, value] of Object.entries(parsed.analyzed)) {
        if (id === '' || !isRecord(value)) continue
        if (typeof value.fingerprint !== 'string' || value.fingerprint === '') continue
        analyzed[id] = {
          fingerprint: value.fingerprint,
          analyzedAt: readIsoDate(value.analyzedAt, new Date(0).toISOString()),
        }
      }
    }
    return {
      analyzed,
      summary: readSummary(parsed.summary),
      entries: readEntries(parsed.entries, MAX_CACHED_SAMPLE_ENTRIES),
      updatedAt: readIsoDate(parsed.updatedAt, new Date(0).toISOString()),
    }
  } catch {
    return emptySampleGlossaryMemory()
  }
}

export function saveSampleGlossaryMemory(memory: SampleGlossaryMemory): boolean {
  const store = storage()
  if (store === undefined) return false
  const analyzedEntries = Object.entries(memory.analyzed)
    .filter(([id, record]) => id !== '' && record.fingerprint !== '')
    .sort(([, left], [, right]) => Date.parse(right.analyzedAt) - Date.parse(left.analyzedAt))
    .slice(0, MAX_CACHED_SAMPLE_RECORDS)
  const clean: SampleGlossaryMemory = {
    analyzed: Object.fromEntries(analyzedEntries),
    summary: readSummary(memory.summary),
    entries: readEntries(memory.entries, MAX_CACHED_SAMPLE_ENTRIES),
    updatedAt: readIsoDate(memory.updatedAt, new Date().toISOString()),
  }
  try {
    store.setItem(SAMPLE_GLOSSARY_CACHE_KEY, JSON.stringify(clean))
    return true
  } catch {
    return false
  }
}

export function clearSampleGlossaryMemory(): void {
  const store = storage()
  if (store === undefined) return
  try {
    store.removeItem(SAMPLE_GLOSSARY_CACHE_KEY)
  } catch {
    // Clearing the cache is best-effort.
  }
}
