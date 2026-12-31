/** Defaults, validation, and the schemastery schema that drives settings. */

import z from '@deepseek-ai/schemastery'

export type OptimizationStyle = 'prompt' | 'polish'

export interface VoiceConfig {
  enabled: boolean
  providerId: string
  baseProvider: string
  style: OptimizationStyle
  provider: string
  model: string
  reasoningEffort: string
  timeoutMs: number
  minChars: number
  maxOutputChars: number
  extraInstructions: string
  globalPrompt: string
  glossary: string
  fidelityCheck: boolean
  cleanFillers: boolean
  recordSamples: boolean
  debugLog: boolean
}

export const DEFAULT_PROVIDER_ID = 'voice-prompt-optimizer'
export const DEFAULT_PROVIDER_NAME = 'SayPrompt'

export const DEFAULT_CONFIG: Readonly<VoiceConfig> = Object.freeze({
  enabled: true,
  providerId: DEFAULT_PROVIDER_ID,
  baseProvider: 'auto',
  style: 'prompt',
  provider: '',
  model: '',
  reasoningEffort: '',
  timeoutMs: 20000,
  minChars: 4,
  maxOutputChars: 8000,
  extraInstructions: '',
  globalPrompt: '',
  glossary: '',
  fidelityCheck: true,
  cleanFillers: false,
  recordSamples: false,
  debugLog: false,
})

const STYLES: ReadonlySet<string> = new Set<OptimizationStyle>(['prompt', 'polish'])

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

/** Cordis hands volatile fields to apply() as references; read one snapshot. */
function unwrap(value: unknown): unknown {
  if (value !== null && typeof value === 'object') {
    const getter = (value as { get?: unknown }).get
    if (typeof getter === 'function') {
      try {
        return (getter as () => unknown).call(value)
      } catch {
        return undefined
      }
    }
  }
  return value
}

function boundedInteger(value: unknown, fallback: number, minimum: number, maximum: number): number {
  const number = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(number)) return fallback
  return Math.min(maximum, Math.max(minimum, Math.round(number)))
}

/**
 * All user-editable fields are volatile so the settings page can change them
 * live without remounting the speech provider. providerId stays ordinary: it
 * is part of the registered provider identity and an autoOrder entry.
 */
export const Config = z.object({
  enabled: z.boolean().default(true).volatile(),
  providerId: z.string().min(1).default(DEFAULT_PROVIDER_ID),
  baseProvider: z.string().min(1).default('auto').volatile(),
  style: z.union(['prompt', 'polish']).default('prompt').volatile(),
  provider: z.string().default('').volatile(),
  model: z.string().default('').volatile(),
  reasoningEffort: z.string().default('').volatile(),
  timeoutMs: z.natural().min(1000).max(180000).default(20000).volatile(),
  minChars: z.natural().max(200).default(4).volatile(),
  maxOutputChars: z.natural().min(50).max(30000).default(8000).volatile(),
  extraInstructions: z.string().default('').volatile(),
  globalPrompt: z.string().default('').volatile(),
  glossary: z.string().default('').volatile(),
  fidelityCheck: z.boolean().default(true).volatile(),
  cleanFillers: z.boolean().default(false).volatile(),
  recordSamples: z.boolean().default(false).volatile(),
  debugLog: z.boolean().default(false).volatile(),
})

/**
 * Turn the raw YAML row config (or a volatile-config snapshot) into a complete,
 * bounded plain object. Unknown keys are ignored and unsafe values fall back to
 * the documented defaults.
 */
export function normalizeConfig(raw: unknown): VoiceConfig {
  const source: Record<string, unknown> = raw !== null && typeof raw === 'object'
    ? raw as Record<string, unknown>
    : {}
  const value = (key: string): unknown => unwrap(source[key])

  const providerId = text(value('providerId')) || DEFAULT_PROVIDER_ID
  if (providerId === 'auto') throw new Error('providerId "auto" is reserved by the speech service')

  const requestedStyle = text(value('style')).toLowerCase()
  const extraInstructions = value('extraInstructions')
  const globalPrompt = value('globalPrompt')

  return {
    enabled: value('enabled') === undefined ? DEFAULT_CONFIG.enabled : value('enabled') !== false,
    providerId,
    baseProvider: text(value('baseProvider')) || DEFAULT_CONFIG.baseProvider,
    style: STYLES.has(requestedStyle) ? requestedStyle as OptimizationStyle : DEFAULT_CONFIG.style,
    provider: text(value('provider')),
    model: text(value('model')),
    reasoningEffort: text(value('reasoningEffort')),
    timeoutMs: boundedInteger(value('timeoutMs'), DEFAULT_CONFIG.timeoutMs, 1000, 180000),
    minChars: boundedInteger(value('minChars'), DEFAULT_CONFIG.minChars, 0, 200),
    maxOutputChars: boundedInteger(value('maxOutputChars'), DEFAULT_CONFIG.maxOutputChars, 50, 30000),
    extraInstructions: typeof extraInstructions === 'string'
      ? extraInstructions.slice(0, 4000)
      : '',
    globalPrompt: typeof globalPrompt === 'string'
      ? globalPrompt.slice(0, 4000)
      : '',
    glossary: text(value('glossary')).slice(0, 4000),
    fidelityCheck: value('fidelityCheck') !== false,
    cleanFillers: value('cleanFillers') === true,
    recordSamples: value('recordSamples') === true,
    debugLog: value('debugLog') === true,
  }
}
