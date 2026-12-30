/**
 * Browser-local voice sample storage.
 *
 * Records live only in this DSH browser profile's localStorage; nothing is
 * uploaded or written to logs. The user must explicitly enable recording in
 * SayPrompt settings, and can export or clear the records from that page.
 */

import {
  MAX_STORED_SAMPLES,
  MAX_STORED_SERIALIZED_CHARS,
  SAMPLE_FINAL_WINDOW_MS,
  SAMPLE_STORAGE_KEY,
  parseStoredSamples,
  serializeVoiceSamples,
} from './samples.js'
import type { SampleFinalSource, SampleOptimization, VoiceSample } from './samples.js'

const listeners = new Set<() => void>()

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

function newId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  } catch {
    // Fall through to the timestamp-based id below.
  }
  return `sample-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

/** Read all valid local records (oldest first). */
export function loadVoiceSamples(): VoiceSample[] {
  const store = storage()
  if (store === undefined) return []
  try {
    return parseStoredSamples(store.getItem(SAMPLE_STORAGE_KEY))
  } catch {
    return []
  }
}

/** Stable primitive snapshot for React's useSyncExternalStore. */
export function countVoiceSamples(): number {
  return loadVoiceSamples().length
}

export function subscribeVoiceSamples(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

function trimSamples(samples: VoiceSample[]): VoiceSample[] {
  let next = samples.slice(-MAX_STORED_SAMPLES)
  while (next.length > 1 && JSON.stringify(next).length > MAX_STORED_SERIALIZED_CHARS) {
    next = next.slice(1)
  }
  return next
}

function persist(samples: VoiceSample[]): VoiceSample[] | undefined {
  const store = storage()
  if (store === undefined) return undefined
  let next = trimSamples(samples)
  const write = (candidate: VoiceSample[]): boolean => {
    try {
      store.setItem(SAMPLE_STORAGE_KEY, JSON.stringify(candidate))
      return true
    } catch {
      return false
    }
  }
  if (!write(next)) {
    // Storage may be full; drop oldest records until the write fits.
    while (next.length > 1) {
      next = next.slice(1)
      if (write(next)) return next
    }
    return undefined
  }
  return next
}

export interface AddVoiceSampleInput {
  sessionId?: string
  raw: string
  optimized: string
  optimization: SampleOptimization
}

/** Append one transcription record; returns the saved record or undefined if storage failed. */
export function addVoiceSample(input: AddVoiceSampleInput): VoiceSample | undefined {
  const store = storage()
  if (store === undefined) return undefined
  const record: VoiceSample = {
    id: newId(),
    createdAt: new Date().toISOString(),
    ...(input.sessionId === undefined ? {} : { sessionId: input.sessionId }),
    raw: input.raw,
    optimized: input.optimized,
    optimization: {
      optimized: input.optimization.optimized,
      ...(input.optimization.code === undefined ? {} : { code: input.optimization.code }),
    },
  }
  const saved = persist([...loadVoiceSamples(), record])
  if (saved === undefined) return undefined
  notify()
  return saved.some(sample => sample.id === record.id) ? record : undefined
}

/**
 * Re-apply the current count/character limits to already stored samples.
 * Used once when the plugin loads so legacy oversized data is trimmed.
 */
export function compactVoiceSamples(): boolean {
  const store = storage()
  if (store === undefined) return false
  try {
    const raw = store.getItem(SAMPLE_STORAGE_KEY)
    if (raw === null || raw === '') return true
    const samples = parseStoredSamples(raw)
    if (samples.length <= MAX_STORED_SAMPLES && raw.length <= MAX_STORED_SERIALIZED_CHARS) return true
    return persist(samples) !== undefined
  } catch {
    return false
  }
}

/**
 * Attach the actually sent user message to recent matching recordings for the
 * session that have not been finalized yet.
 * @returns true when at least one record was updated.
 */
export function markVoiceSamplesFinal(
  sessionId: string | undefined,
  text: string,
  source: SampleFinalSource,
): boolean {
  if (sessionId === undefined || sessionId === '' || text === '') return false
  const now = Date.now()
  const nowIso = new Date(now).toISOString()
  let changed = false
  const samples = loadVoiceSamples().map((sample) => {
    if (sample.sessionId !== sessionId || sample.finalText !== undefined) return sample
    const createdAt = Date.parse(sample.createdAt)
    if (Number.isNaN(createdAt)) return sample
    if (now - createdAt > SAMPLE_FINAL_WINDOW_MS || createdAt - now > 5 * 60 * 1000) return sample
    changed = true
    return { ...sample, finalText: text, finalAt: nowIso, finalSource: source }
  })
  if (!changed) return false
  if (persist(samples) === undefined) return false
  notify()
  return true
}

/** Remove all locally stored samples. */
export function clearVoiceSamples(): boolean {
  const store = storage()
  if (store === undefined) return false
  try {
    store.removeItem(SAMPLE_STORAGE_KEY)
    notify()
    return true
  } catch {
    return false
  }
}

/** Serialize the current local records for download. */
export function exportVoiceSamples(): string {
  return serializeVoiceSamples(loadVoiceSamples())
}
