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
import type { DebugStage } from './debug-trace.js'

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
  /** Present only when config.debugLog is on: safe pipeline metadata for the local debug log. */
  debug?: DebugStage[]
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
  const debugEnabled = config.debugLog === true
  const debugStages: DebugStage[] = []
  const debugResult = (): { debug?: DebugStage[] } => (debugEnabled ? { debug: debugStages } : {})
  const finishStage = (
    name: string,
    startedAt: number,
    ok: boolean,
    code: string | undefined,
    detail?: string,
  ): void => {
    if (!debugEnabled) return
    debugStages.push({
      name,
      ok,
      ms: Math.max(0, Date.now() - startedAt),
      ...(code === undefined ? {} : { code }),
      ...(detail === undefined ? {} : { detail }),
    })
  }
  let activeStage: { name: string; startedAt: number } | undefined

  if (!config.enabled) {
    if (debugEnabled) {
      debugStages.push({ name: 'optimize', ok: false, code: 'disabled', ms: 0, detail: 'optimization disabled' })
    }
    return { text: raw, optimized: false, code: 'disabled', ...debugResult() }
  }
  // Glossary replacements and optional local filler cleanup are deterministic.
  let source = applyGlossary(raw, config.glossary)
  if (config.cleanFillers) source = cleanFillerWords(source)
  const trimmed = source.trim()
  const minChars = options.bypassMinChars === true ? 0 : config.minChars
  if (trimmed === '' || trimmed.length < minChars) {
    if (debugEnabled) {
      debugStages.push({
        name: 'optimize',
        ok: false,
        code: 'short',
        ms: 0,
        detail: `chars=${trimmed.length}, minChars=${minChars}`,
      })
    }
    return { text: source, optimized: false, code: 'short', ...debugResult() }
  }

  const route = resolveModelRoute(ctx, config)
  if (route === undefined) {
    console.warn(`${LOG_PREFIX} prompt optimization skipped: no model route is configured`)
    if (debugEnabled) {
      debugStages.push({ name: 'optimize', ok: false, code: 'no-route', ms: 0, detail: `style=${config.style}` })
    }
    return { text: source, optimized: false, code: 'no-route', ...debugResult() }
  }

  if (signal.aborted) throw signal.reason ?? new Error('Speech transcription aborted')

  const timeout = new AbortController()
  const timer = setTimeout(() => timeout.abort(new Error('Prompt optimization timed out')), config.timeoutMs)
  const callSignal = AbortSignal.any([signal, timeout.signal])
  const sessionContext = options.sessionPrompt
  const routeLabel = `${route.provider}/${route.model}`
  const system = buildSystemPrompt(
    config.style,
    config.extraInstructions,
    glossaryHint(config.glossary),
    config.globalPrompt,
    sessionContext?.prompt ?? '',
  )

  const runModel = async (userContent: string): Promise<{ text: string; ms: number }> => {
    const startedAt = Date.now()
    const prepared = await ctx.llm.prepareCall(route, callSignal)
    const stream = prepared.stream({
      ...prepared.config,
      messages: [{ role: 'user', content: [{ type: 'text', text: userContent }] }],
      system,
      signal: callSignal,
    })
    const candidate = await collectModelText(stream)
    return {
      text: applyGlossary(cleanModelOutput(candidate), config.glossary),
      ms: Math.max(0, Date.now() - startedAt),
    }
  }
  const fallback = (code: OptimizeFailureCode, missing?: number): OptimizeResult => ({
    text: source,
    optimized: false,
    code,
    ...(missing === undefined ? {} : { missing }),
    ...debugResult(),
  })

  try {
    const initialStartedAt = Date.now()
    activeStage = { name: 'optimize', startedAt: initialStartedAt }
    let candidate = (await runModel(buildUserContent(trimmed, sessionContext))).text
    if (candidate === '') {
      finishStage('optimize', initialStartedAt, false, 'empty-output', `style=${config.style}, route=${routeLabel}, chars=${trimmed.length}->0`)
      activeStage = undefined
      console.warn(`${LOG_PREFIX} prompt optimization skipped: the model returned no usable text`)
      return fallback('empty-output')
    }
    finishStage('optimize', initialStartedAt, true, undefined, `style=${config.style}, route=${routeLabel}, chars=${trimmed.length}->${candidate.length}`)
    activeStage = undefined

    const missingFrom = (value: string): string[] => config.fidelityCheck === false
      ? []
      : missingProtectedTokens(source, value)

    let repaired: number | undefined
    const initiallyMissing = missingFrom(candidate)
    if (initiallyMissing.length > 0) {
      const repairStartedAt = Date.now()
      activeStage = { name: 'fidelity-repair', startedAt: repairStartedAt }
      candidate = (await runModel(buildRevisionContent(
        source,
        candidate,
        buildFidelityRepairInstruction(initiallyMissing),
        sessionContext,
      ))).text
      if (candidate === '') {
        finishStage('fidelity-repair', repairStartedAt, false, 'empty-output', `missing=${initiallyMissing.length}, stillMissing=${initiallyMissing.length}`)
        activeStage = undefined
        console.warn(`${LOG_PREFIX} prompt optimization skipped: the repair answer had no usable text`)
        return fallback('empty-output')
      }
      const stillMissing = missingFrom(candidate)
      finishStage('fidelity-repair', repairStartedAt, stillMissing.length === 0, stillMissing.length === 0 ? undefined : 'fidelity', `missing=${initiallyMissing.length}, stillMissing=${stillMissing.length}`)
      activeStage = undefined
      if (stillMissing.length > 0) {
        console.warn(`${LOG_PREFIX} prompt optimization skipped: ${stillMissing.length} protected token(s) missing after repair`)
        return fallback('fidelity', stillMissing.length)
      }
      repaired = initiallyMissing.length
    }

    const maxChars = rewriteCharLimit(source.length, config.maxOutputChars)
    if (candidate.length > maxChars) {
      const lengthStartedAt = Date.now()
      activeStage = { name: 'length-repair', startedAt: lengthStartedAt }
      candidate = (await runModel(buildRevisionContent(
        source,
        candidate,
        buildLengthRepairInstruction(maxChars),
        sessionContext,
      ))).text
      if (candidate === '') {
        finishStage('length-repair', lengthStartedAt, false, 'empty-output', `maxChars=${maxChars}`)
        activeStage = undefined
        console.warn(`${LOG_PREFIX} prompt optimization skipped: the length repair answer had no usable text`)
        return fallback('empty-output')
      }
      const missingAfterLength = missingFrom(candidate)
      const withinLimit = candidate.length <= maxChars
      finishStage(
        'length-repair',
        lengthStartedAt,
        withinLimit && missingAfterLength.length === 0,
        missingAfterLength.length > 0 ? 'fidelity' : (withinLimit ? undefined : 'too-long'),
        `maxChars=${maxChars}, chars=${candidate.length}, missing=${missingAfterLength.length}`,
      )
      activeStage = undefined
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
      ...debugResult(),
    }
  } catch (error) {
    if (signal.aborted) throw signal.reason ?? error
    if (debugEnabled && activeStage !== undefined) {
      finishStage(activeStage.name, activeStage.startedAt, false, timeout.signal.aborted ? 'timeout' : 'model-error', 'model call failed')
      activeStage = undefined
    }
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
