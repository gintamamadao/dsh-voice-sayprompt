/** Capture one LLM stream, validate its text, and degrade gracefully to the ASR result. */

import {
  buildFidelityRepairInstruction,
  buildLengthRepairInstruction,
  buildRevisionContent,
  buildSystemPrompt,
  buildUserContent,
} from './prompts.js'
import { missingProtectedTokens } from './fidelity.js'
import { applyGlossary, glossaryHint } from './glossary.js'
import { cleanFillerWords } from './fillers.js'
import { rewriteCharLimit } from './rewrite-policy.js'
import type { VoiceConfig } from './config.js'
import type { SessionPromptContext } from './contexts.js'

const LOG_PREFIX = '[voice-prompt-optimizer]'

export interface VoiceModelRoute {
  provider: string
  model: string
  reasoningEffort?: string
}

export interface ModelStreamChunk {
  type?: string
  text?: unknown
  block?: { type?: unknown; text?: unknown } | null
  reason?: { kind?: unknown } | null
  [key: string]: unknown
}

export interface PreparedModelCall {
  config: Record<string, unknown>
  stream(options: Record<string, unknown>): AsyncIterable<ModelStreamChunk>
}

export interface VoiceOptimizerContext {
  get(name: string): unknown
  llm: {
    prepareCall(route: VoiceModelRoute, signal: AbortSignal): Promise<PreparedModelCall>
  }
}

export interface OptimizeOptions {
  /** Session-scoped prompt, outline and terms for this pass only. */
  sessionPrompt?: SessionPromptContext
  /** Explicit re-optimization should run even for short text. */
  bypassMinChars?: boolean
}

export type OptimizeFailureCode =
  | 'disabled'
  | 'short'
  | 'no-route'
  | 'empty-output'
  | 'too-long'
  | 'fidelity'
  | 'timeout'
  | 'model-error'

export interface OptimizeResult {
  text: string
  optimized: boolean
  code?: OptimizeFailureCode
  /** Text before the model rewrite, when it differs from the final result. */
  before?: string
  /** Number of protected tokens restored by one repair pass. */
  repaired?: number
  /** Number of protected tokens still missing when optimization fell back. */
  missing?: number
}

/**
 * Pick the model route: explicit provider+model from config, otherwise the
 * current default Agent model. No API key is read or stored by this plugin.
 */
export function resolveModelRoute(
  ctx: Pick<VoiceOptimizerContext, 'get'>,
  config: VoiceConfig,
): VoiceModelRoute | undefined {
  if (config.provider !== '' && config.model !== '') {
    return withEffort({ provider: config.provider, model: config.model }, config)
  }
  try {
    const service = ctx.get('agentDefaultModel')
    if (service === null || typeof service !== 'object') return undefined
    const currentSelection = (service as { currentSelection?: unknown }).currentSelection
    if (typeof currentSelection !== 'function') return undefined
    const selection = (currentSelection as () => unknown).call(service)
    if (selection === null || typeof selection !== 'object') return undefined
    const { provider, model } = selection as { provider?: unknown; model?: unknown }
    if (typeof provider !== 'string' || typeof model !== 'string') return undefined
    if (provider.trim() === '' || model.trim() === '') return undefined
    return withEffort({ provider, model }, config)
  } catch {
    return undefined
  }
}

function withEffort(route: VoiceModelRoute, config: VoiceConfig): VoiceModelRoute {
  return config.reasoningEffort === '' ? route : { ...route, reasoningEffort: config.reasoningEffort }
}

/**
 * Consume only text chunks. A terminal error, cancel, or truncated answer must
 * never be mistaken for a polished prompt.
 */
export async function collectModelText(stream: AsyncIterable<ModelStreamChunk>): Promise<string> {
  let text = ''
  let sawTextDelta = false
  for await (const chunk of stream) {
    if (chunk?.type === 'text-delta') {
      if (typeof chunk.text === 'string') {
        text += chunk.text
        sawTextDelta = true
      }
      continue
    }
    if (chunk?.type === 'block-end' && chunk.block?.type === 'text' && !sawTextDelta) {
      text += typeof chunk.block.text === 'string' ? chunk.block.text : String(chunk.block.text ?? '')
      continue
    }
    if (chunk?.type === 'finish') {
      const kind = chunk.reason?.kind
      if (kind === 'error' || kind === 'aborted') throw new Error('The model call did not finish successfully')
      if (kind === 'max-tokens') throw new Error('The model answer was cut off at the token limit')
    }
  }
  return text.trim()
}

/** Remove wrapping the model was told not to add, without touching the content itself. */
export function cleanModelOutput(value: unknown): string {
  if (typeof value !== 'string') return ''
  let text = value.replace(/\r\n?/g, '\n').trim()

  const fenced = text.match(/^```[^\n]*\n([\s\S]*?)\n```\s*$/)
  if (fenced !== null) text = fenced[1].trim()

  text = text.replace(
    /^(?:优化后的(?:提示词|文本|内容|结果)|优化结果|优化后|Polished(?: text)?|Optimized(?: prompt| text)?)\s*[:：]\s*/i,
    '',
  ).trim()

  if (text.length >= 2) {
    const first = text[0]
    const last = text[text.length - 1]
    if ((first === '"' && last === '"') || (first === "'" && last === "'")
      || (first === '“' && last === '”') || (first === '「' && last === '」')) {
      text = text.slice(1, -1).trim()
    }
  }
  return text.trim()
}

/**
 * Optimize one non-empty transcript and report whether the model answer was
 * accepted. Returns the fallback text whenever the model is unavailable,
 * times out, or produces an unusable answer. Caller cancellation is
 * propagated so the official voice UI can end cleanly.
 */
export async function optimizeTranscriptResult(
  ctx: VoiceOptimizerContext,
  config: VoiceConfig,
  rawText: unknown,
  signal: AbortSignal,
  options: OptimizeOptions = {},
): Promise<OptimizeResult> {
  const raw = String(rawText)
  if (!config.enabled) return { text: raw, optimized: false, code: 'disabled' }
  // Glossary replacements and optional local filler cleanup are deterministic.
  let source = applyGlossary(raw, config.glossary)
  if (config.cleanFillers) source = cleanFillerWords(source)
  const trimmed = source.trim()
  const minChars = options.bypassMinChars === true ? 0 : config.minChars
  if (trimmed === '' || trimmed.length < minChars) return { text: source, optimized: false, code: 'short' }

  const route = resolveModelRoute(ctx, config)
  if (route === undefined) {
    console.warn(`${LOG_PREFIX} prompt optimization skipped: no model route is configured`)
    return { text: source, optimized: false, code: 'no-route' }
  }

  if (signal.aborted) throw signal.reason ?? new Error('Speech transcription aborted')

  const timeout = new AbortController()
  const timer = setTimeout(() => timeout.abort(new Error('Prompt optimization timed out')), config.timeoutMs)
  const callSignal = AbortSignal.any([signal, timeout.signal])
  const sessionContext = options.sessionPrompt
  const system = buildSystemPrompt(
    config.style,
    config.extraInstructions,
    glossaryHint(config.glossary),
    config.globalPrompt,
    sessionContext?.prompt ?? '',
  )

  const runModel = async (userContent: string): Promise<string> => {
    const prepared = await ctx.llm.prepareCall(route, callSignal)
    const stream = prepared.stream({
      ...prepared.config,
      messages: [{ role: 'user', content: [{ type: 'text', text: userContent }] }],
      system,
      signal: callSignal,
    })
    const candidate = await collectModelText(stream)
    return applyGlossary(cleanModelOutput(candidate), config.glossary)
  }
  const fallback = (code: OptimizeFailureCode, missing?: number): OptimizeResult => ({
    text: source,
    optimized: false,
    code,
    ...(missing === undefined ? {} : { missing }),
  })

  try {
    let candidate = await runModel(buildUserContent(trimmed, sessionContext))
    if (candidate === '') {
      console.warn(`${LOG_PREFIX} prompt optimization skipped: the model returned no usable text`)
      return fallback('empty-output')
    }

    const missingFrom = (value: string): string[] => config.fidelityCheck === false
      ? []
      : missingProtectedTokens(source, value)

    let repaired: number | undefined
    const initiallyMissing = missingFrom(candidate)
    if (initiallyMissing.length > 0) {
      candidate = await runModel(buildRevisionContent(
        source,
        candidate,
        buildFidelityRepairInstruction(initiallyMissing),
        sessionContext,
      ))
      if (candidate === '') {
        console.warn(`${LOG_PREFIX} prompt optimization skipped: the repair answer had no usable text`)
        return fallback('empty-output')
      }
      const stillMissing = missingFrom(candidate)
      if (stillMissing.length > 0) {
        console.warn(`${LOG_PREFIX} prompt optimization skipped: ${stillMissing.length} protected token(s) missing after repair`)
        return fallback('fidelity', stillMissing.length)
      }
      repaired = initiallyMissing.length
    }

    const maxChars = rewriteCharLimit(source.length, config.maxOutputChars)
    if (candidate.length > maxChars) {
      candidate = await runModel(buildRevisionContent(
        source,
        candidate,
        buildLengthRepairInstruction(maxChars),
        sessionContext,
      ))
      if (candidate === '') {
        console.warn(`${LOG_PREFIX} prompt optimization skipped: the length repair answer had no usable text`)
        return fallback('empty-output')
      }
      const missingAfterLength = missingFrom(candidate)
      if (missingAfterLength.length > 0) {
        console.warn(`${LOG_PREFIX} prompt optimization skipped: ${missingAfterLength.length} protected token(s) missing after length repair`)
        return fallback('fidelity', missingAfterLength.length)
      }
      if (candidate.length > maxChars) {
        console.warn(`${LOG_PREFIX} prompt optimization skipped: answer exceeded the length limit`)
        return fallback('too-long')
      }
    }

    return {
      text: candidate,
      optimized: true,
      ...(candidate !== source ? { before: source } : {}),
      ...(repaired === undefined ? {} : { repaired }),
    }
  } catch (error) {
    if (signal.aborted) throw signal.reason ?? error
    const reason = timeout.signal.aborted ? 'timeout' : (error instanceof Error ? error.message : String(error))
    console.warn(`${LOG_PREFIX} prompt optimization skipped: ${reason}`)
    return fallback(timeout.signal.aborted ? 'timeout' : 'model-error')
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Optimize one non-empty transcript. Returns the original text whenever the
 * model is unavailable, times out, or produces an unusable answer. Caller
 * cancellation is propagated so the official voice UI can end cleanly.
 */
export async function optimizeTranscript(
  ctx: VoiceOptimizerContext,
  config: VoiceConfig,
  rawText: unknown,
  signal: AbortSignal,
  options: OptimizeOptions = {},
): Promise<string> {
  return (await optimizeTranscriptResult(ctx, config, rawText, signal, options)).text
}
