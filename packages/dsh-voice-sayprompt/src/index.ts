/**
 * Official speech input, plus one prompt-optimization pass after transcription.
 *
 * The plugin registers an additional SpeechProvider. Recording, microphone UI,
 * audio formats, recognizer preparation and cancellation stay with the official
 * Voice input bundle. This provider delegates recognition to the official
 * recognizer chosen by the speech service's own autoOrder, then returns an
 * optimized transcript to the same official microphone flow.
 */

import { Config, DEFAULT_PROVIDER_NAME, normalizeConfig } from './config.js'
export { Config }
import { optimizeTranscriptResult } from './optimizer.js'
import type { ModelStreamChunk, PreparedModelCall, VoiceModelRoute } from './optimizer.js'
import { COMPLETION_FIELD } from './completion.js'
import type { CompletionPayload } from './completion.js'
import { DEBUG_FIELD, newTraceId } from './debug-trace.js'
import type { DebugPayload, DebugStage } from './debug-trace.js'
import { SAMPLE_FIELD } from './samples.js'
import type { SamplePayload } from './samples.js'
import type { SessionContextRegistry } from './contexts.js'
import { takeSessionContext } from './contexts.js'
import { createVoiceContextRoutes } from './routes.js'
import type { VoiceContextRoute } from './routes.js'
import {
  availableLanguages,
  effectivePreparation,
  preparationKey,
  resolveBase,
} from './selection.js'
import type { SpeechPreparation, SpeechProviderView } from './selection.js'

export const name = 'voice-prompt-optimizer'
export const inject = ['speechToText', 'llm']

const FALLBACK_AUTO_ORDER = ['deepseek-asr', 'sensevoice-local']
const LOG_PREFIX = '[voice-prompt-optimizer]'

export interface SpeechTranscript {
  text: string
  [key: string]: unknown
}

export interface SpeechRecognitionInput {
  audio: unknown
  language?: unknown
}

export interface VoiceSpeechProvider {
  info: {
    id: string
    name: string
    readonly location: string
    readonly languages: string[]
    readonly setupEstimate?: unknown
    readonly downloadSources?: unknown
  }
  preparation: {
    snapshot(): SpeechPreparation
    subscribe(listener: () => void): () => void
    prepare(options?: unknown): void
    cancel(): Promise<void>
  }
  transcribe(input: SpeechRecognitionInput, signal: AbortSignal): Promise<SpeechTranscript>
}

interface SpeechToTextService {
  readonly config?: { autoOrder?: unknown }
  snapshot(): { providers: SpeechProviderView[]; selection?: unknown }
  follow(signal: AbortSignal): AsyncIterable<{ providers: SpeechProviderView[] }>
  register(provider: VoiceSpeechProvider): () => void | Promise<void>
  resolve(request: { audio: unknown; providerId: string; language?: unknown }): unknown
  transcribe(spec: unknown, signal: AbortSignal): Promise<SpeechTranscript>
  prepare(id: string, options?: unknown): void | Promise<void>
  cancelPreparation(id: string): void | Promise<void>
}

export interface VoiceHostContext {
  speechToText: SpeechToTextService
  llm: {
    prepareCall(route: VoiceModelRoute, signal: AbortSignal): Promise<PreparedModelCall>
  }
  get(name: string): unknown
  inject?(
    deps: string[],
    callback: (scope: VoiceHostScope) => unknown,
  ): unknown
  effect(
    callback: () => void | (() => void | Promise<void>),
    label?: string,
  ): unknown
}

export interface VoiceHostScope {
  connection?: {
    fetch: {
      register(route: VoiceContextRoute): () => void | Promise<void>
    }
  }
  effect(
    callback: () => void | (() => void | Promise<void>),
    label?: string,
  ): unknown
}

/**
 * Read the running speech service's current autoOrder (the same list the
 * official "Automatic" choice uses). It is a guarded read: the service is
 * experimental, so a missing field falls back to the order shipped by the
 * official voice-input bundle.
 */
function autoOrder(ctx: VoiceHostContext): readonly unknown[] {
  try {
    const order = ctx.speechToText?.config?.autoOrder
    if (Array.isArray(order) && order.length > 0) return order
  } catch {
    // Fall through to the shipped default below.
  }
  return FALLBACK_AUTO_ORDER
}

export function apply(ctx: VoiceHostContext, rawConfig?: unknown): void {
  // Volatile fields are reference objects: re-read them at each use so the
  // settings page can change style, route, timeout, glossary etc. live.
  const readConfig = () => normalizeConfig(rawConfig)
  const selfId = readConfig().providerId
  const sessionContexts: SessionContextRegistry = { entries: [] }

  // Seeded before registration so snapshot() inside preparation.snapshot()
  // never has to call speechToText.snapshot() again (which would recurse).
  let latest: SpeechProviderView[] = ctx.speechToText.snapshot().providers.filter((provider) => provider.id !== selfId)
  const listeners = new Set<() => void>()

  const order = () => autoOrder(ctx)
  const state = (providers: SpeechProviderView[] = latest): SpeechPreparation =>
    effectivePreparation(providers, order(), selfId, readConfig().baseProvider)
  const base = (providers: SpeechProviderView[] = latest) =>
    resolveBase(providers, order(), selfId, readConfig().baseProvider)

  const preparation = {
    snapshot(): SpeechPreparation {
      return state()
    },
    subscribe(listener: () => void): () => void {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    prepare(options?: unknown): void {
      const chosen = base()
      if (chosen.provider === undefined) throw new Error(chosen.error)
      ctx.speechToText.prepare(chosen.provider.id, options)
    },
    async cancel(): Promise<void> {
      const chosen = base()
      if (chosen.provider !== undefined) await ctx.speechToText.cancelPreparation(chosen.provider.id)
    },
  }

  const provider: VoiceSpeechProvider = {
    info: {
      id: selfId,
      name: DEFAULT_PROVIDER_NAME,
      // These getters mirror the wrapped official recognizer, so the Voice
      // input settings show the same readiness, location and download hints.
      get location(): string { return base().provider?.location ?? 'host-local' },
      get languages(): string[] { return availableLanguages(latest, selfId) },
      get setupEstimate(): unknown { return base().provider?.setupEstimate },
      get downloadSources(): unknown { return base().provider?.downloadSources },
    },
    preparation,
    async transcribe(input: SpeechRecognitionInput, signal: AbortSignal): Promise<SpeechTranscript> {
      const config = readConfig()
      const chosen = base()
      if (chosen.provider === undefined) throw new Error(chosen.error)
      const activeSession = takeSessionContext(sessionContexts)?.context ?? undefined

      // Use the official speech service and recognizer as-is; never send the
      // audio to an LLM or read a second microphone stream.
      const spec = ctx.speechToText.resolve({
        audio: input.audio,
        providerId: chosen.provider.id,
        language: input.language,
      })
      const recognitionStartedAt = Date.now()
      const transcript = await ctx.speechToText.transcribe(spec, signal)
      const recognitionMs = Math.max(0, Date.now() - recognitionStartedAt)
      if (transcript.text.trim() === '') return transcript

      const outcome = await optimizeTranscriptResult(
        ctx,
        config,
        transcript.text,
        signal,
        activeSession === undefined ? {} : { sessionPrompt: activeSession },
      )
      const next: SpeechTranscript = { ...transcript, text: outcome.text }
      const completion: CompletionPayload = {
        ...(outcome.before === undefined ? {} : { before: outcome.before }),
        ...(outcome.repaired === undefined ? {} : { repaired: outcome.repaired }),
        ...(outcome.missing === undefined ? {} : { missing: outcome.missing }),
      }
      const hasCompletion = Object.keys(completion).length > 0
      if (hasCompletion) next[COMPLETION_FIELD] = completion
      const shouldRecord = config.recordSamples && config.enabled
      if (shouldRecord) {
        const sample: SamplePayload = {
          raw: transcript.text,
          optimized: outcome.optimized,
          ...(outcome.code === undefined ? {} : { code: outcome.code }),
        }
        next[SAMPLE_FIELD] = sample
      }
      if (config.debugLog) {
        const stages: DebugStage[] = [
          {
            name: 'recognize',
            ok: true,
            ms: recognitionMs,
            detail: `provider=${chosen.provider.id}, chars=${transcript.text.length}`,
          },
          ...(outcome.debug ?? []),
        ]
        const debug: DebugPayload = {
          traceId: newTraceId(),
          at: new Date().toISOString(),
          stages,
        }
        next[DEBUG_FIELD] = debug
      }
      return outcome.text === transcript.text && !shouldRecord && !hasCompletion && !config.debugLog ? transcript : next
    },
  }

  ctx.effect(() => {
    const monitor = new AbortController()
    const unregister = ctx.speechToText.register(provider)

    const watch = (async () => {
      let previous = preparationKey(state())
      try {
        for await (const snapshot of ctx.speechToText.follow(monitor.signal)) {
          const next = snapshot.providers.filter((entry) => entry.id !== selfId)
          latest = next
          const current = preparationKey(state())
          if (current === previous) continue
          previous = current
          for (const listener of [...listeners]) {
            try { listener() } catch (error) {
              console.warn(`${LOG_PREFIX} readiness listener failed:`, error instanceof Error ? error.message : error)
            }
          }
        }
      } catch (error) {
        if (!monitor.signal.aborted) {
          console.warn(`${LOG_PREFIX} readiness watcher stopped:`, error instanceof Error ? error.message : error)
        }
      }
    })()

    return async () => {
      monitor.abort()
      await Promise.allSettled([unregister(), watch])
      listeners.clear()
    }
  })

  // The completion popup uses these owner-only routes to reload configured
  // contexts and to run one extra optimization pass with the selected ones.
  // `connection` is optional so headless/tests can still load the provider.
  if (typeof ctx.inject === 'function') {
    ctx.inject(['connection'], (scope) => {
      const connection = scope.connection
      if (connection === undefined || typeof connection.fetch?.register !== 'function') return
      if (typeof scope.effect !== 'function') return
      for (const route of createVoiceContextRoutes(ctx, readConfig, sessionContexts)) {
        scope.effect(
          () => connection.fetch.register(route),
          `voice-prompt-optimizer: ${route.path}`,
        )
      }
    })
  }
}

export type { ModelStreamChunk }
