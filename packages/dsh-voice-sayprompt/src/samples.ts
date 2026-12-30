/**
 * Local-only voice sample records used to analyze personal speech habits.
 *
 * Nothing in this module performs I/O. The Host attaches only the raw
 * transcript and optimization outcome to a transcription result when local
 * recording is explicitly enabled; the Client owns persistence and export.
 */

import { MAX_SAMPLE_STORAGE_CHARS } from './local-quotas.js'

/** Field added to the Host transcription result and stripped by the Client bridge. */
export const SAMPLE_FIELD = 'saypromptSample'

export const SAMPLE_FORMAT = 'sayprompt-voice-samples/v1'
export const SAMPLE_STORAGE_KEY = 'voice-prompt-optimizer:samples:v1'
export const MAX_STORED_SAMPLES = 300
export const MAX_STORED_SERIALIZED_CHARS = MAX_SAMPLE_STORAGE_CHARS
export const SAMPLE_FINAL_WINDOW_MS = 2 * 60 * 60 * 1000

export interface SampleOptimization {
  /** True when the model answer passed validation and replaced the raw transcript. */
  optimized: boolean
  /** Fallback/skip reason from the optimizer, when optimization did not replace the text. */
  code?: string
}

export interface SamplePayload extends SampleOptimization {
  /** Official recognizer output before glossary/model optimization. */
  raw: string
}

export type SampleFinalSource = 'panel' | 'message'

export interface VoiceSample {
  id: string
  createdAt: string
  sessionId?: string
  /** Official recognizer output before SayPrompt optimization. */
  raw: string
  /** Initial SayPrompt result inserted into the composer. */
  optimized: string
  optimization: SampleOptimization
  /** The user message actually sent after this recording, when matched. */
  finalText?: string
  finalAt?: string
  finalSource?: SampleFinalSource
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** Validate the Host metadata before using it for local recording. */
export function readSamplePayload(value: unknown): SamplePayload | undefined {
  if (!isRecord(value)) return undefined
  if (typeof value.raw !== 'string' || typeof value.optimized !== 'boolean') return undefined
  if (value.code !== undefined && typeof value.code !== 'string') return undefined
  return {
    raw: value.raw,
    optimized: value.optimized,
    ...(value.code === undefined ? {} : { code: value.code }),
  }
}

function readOptimization(value: unknown): SampleOptimization | undefined {
  if (!isRecord(value) || typeof value.optimized !== 'boolean') return undefined
  if (value.code !== undefined && typeof value.code !== 'string') return undefined
  return {
    optimized: value.optimized,
    ...(value.code === undefined ? {} : { code: value.code }),
  }
}

function readStoredSample(value: unknown): VoiceSample | undefined {
  if (!isRecord(value)) return undefined
  if (typeof value.id !== 'string' || value.id === '') return undefined
  if (typeof value.createdAt !== 'string' || Number.isNaN(Date.parse(value.createdAt))) return undefined
  if (typeof value.raw !== 'string' || typeof value.optimized !== 'string') return undefined
  const optimization = readOptimization(value.optimization)
  if (optimization === undefined) return undefined
  if (value.sessionId !== undefined && typeof value.sessionId !== 'string') return undefined
  if (value.finalText !== undefined && typeof value.finalText !== 'string') return undefined
  if (value.finalAt !== undefined && typeof value.finalAt !== 'string') return undefined
  if (value.finalSource !== undefined && value.finalSource !== 'panel' && value.finalSource !== 'message') {
    return undefined
  }
  return {
    id: value.id,
    createdAt: value.createdAt,
    ...(value.sessionId === undefined ? {} : { sessionId: value.sessionId }),
    raw: value.raw,
    optimized: value.optimized,
    optimization,
    ...(value.finalText === undefined ? {} : { finalText: value.finalText }),
    ...(value.finalAt === undefined ? {} : { finalAt: value.finalAt }),
    ...(value.finalSource === undefined ? {} : { finalSource: value.finalSource }),
  }
}

/** Parse the serialized localStorage array, dropping malformed records. */
export function parseStoredSamples(raw: string | null): VoiceSample[] {
  if (raw === null || raw === '') return []
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    const samples: VoiceSample[] = []
    for (const item of parsed) {
      const sample = readStoredSample(item)
      if (sample !== undefined) samples.push(sample)
    }
    return samples
  } catch {
    return []
  }
}

/** Pretty JSON export suitable for later offline analysis. */
export function serializeVoiceSamples(samples: readonly VoiceSample[], exportedAt: Date = new Date()): string {
  return JSON.stringify({
    format: SAMPLE_FORMAT,
    exportedAt: exportedAt.toISOString(),
    count: samples.length,
    samples,
  }, null, 2) + '\n'
}
