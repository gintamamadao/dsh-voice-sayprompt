/**
 * Browser-side bridge for the "recording finished -> confirm and send" flow.
 *
 * DSH's official Voice input renders the microphone toolbar and inserts the
 * final transcript into the composer draft. It has no public hook for an
 * in-progress popup, so this bridge wraps the mounted `remote:speech`
 * service's `transcribe` method (the official UI looks the method up on every
 * call). While the Host recognizes/optimizes, the controller publishes
 * `transcribing`; after the official UI inserts the result into the draft,
 * `ready` enables one-click confirmation. Confirmation goes through the
 * official per-session input facade (`submit()`), so the normal composer
 * queueing, error handling and draft clearing semantics stay intact.
 */

import { SAMPLE_FIELD, readSamplePayload } from './samples.js'
import { COMPLETION_FIELD, readCompletionPayload } from './completion.js'
import { DEBUG_FIELD, newTraceId, readDebugPayload } from './debug-trace.js'
import type { DebugPayload, DebugRecorder, DebugStage } from './debug-trace.js'
import { hasStructuredDraft, resolveStructuredSpan } from './draft-edit.js'
import type { EditPlan } from './draft-edit.js'
import type {
  InputTokenSpanLike,
  PublishController,
  PublishError,
  PublishPhase,
  PublishState,
  SessionInputLike,
  SessionInputStateLike,
  SpeechRemoteLike,
  SpeechTranscribeResult,
} from './publish-contract.js'
import type { SampleFinalSource, SampleOptimization } from './samples.js'

export type {
  InputOccurrenceLike,
  InputTokenSpanLike,
  PublishController,
  PublishError,
  PublishPhase,
  PublishState,
  SessionInputActionsLike,
  SessionInputLike,
  SessionInputStateLike,
  SpeechRemoteLike,
  SpeechTranscribeResult,
} from './publish-contract.js'

export interface SampleRecorder {
  record(input: {
    sessionId?: string
    raw: string
    optimized: string
    optimization: SampleOptimization
  }): string | undefined
  markFinal(sessionId: string | undefined, text: string, source: SampleFinalSource): void
}

export interface PublishBridgeOptions {
  speech: SpeechRemoteLike
  sessions: { scope(sessionId: string): unknown }
  conversation: { input: { for(sessionScope: unknown): SessionInputLike } }
  currentSessionId: () => string | undefined
  /** Decide whether this transcription should own the SayPrompt popup. */
  shouldTrack?: (request: unknown) => boolean | Promise<boolean>
  /** Optional local-only sample recorder (disabled by config unless the user opts in). */
  sampleRecorder?: SampleRecorder
  /** Optional local-only debug recorder (disabled by config unless the user opts in). */
  debugRecorder?: DebugRecorder
  /** Whether local debug recording is currently enabled (used for runs without Host payloads). */
  debugEnabled?: () => boolean
  /** Push the current session's outline/terms/prompt before one transcription. */
  beforeTranscribe?: (sessionId: string | undefined) => void | Promise<void>
  /**
   * Observe user messages actually sent in a session. The bridge subscribes
   * only after a sample is recorded, and stops after the first matched message.
   */
  subscribeUserMessages?: (sessionId: string, listener: (text: string) => void) => () => void
  schedule?: (callback: () => void, delayMs: number) => unknown
  cancelSchedule?: (handle: unknown) => void
}

export interface PublishBridge {
  readonly controller: PublishController
  dispose(): void
}

function withoutInternalFields(result: SpeechTranscribeResult): SpeechTranscribeResult {
  if (!result.ok || result.value === null || typeof result.value !== 'object') return result
  if (!(SAMPLE_FIELD in result.value) && !(COMPLETION_FIELD in result.value) && !(DEBUG_FIELD in result.value)) return result
  const { [SAMPLE_FIELD]: _sample, [COMPLETION_FIELD]: _completion, [DEBUG_FIELD]: _debug, ...value } = result.value
  return { ...result, value }
}

/**
 * Install the popup state controller and wrap the speech Remote's transcribe.
 * `dispose()` restores the original method property and cancels pending UI
 * transitions; it is safe to call more than once.
 */
export function createPublishBridge(options: PublishBridgeOptions): PublishBridge {
  const { speech, sessions, conversation, currentSessionId } = options
  const schedule = options.schedule ?? ((callback: () => void, delayMs: number) => setTimeout(callback, delayMs))
  const cancelSchedule = options.cancelSchedule ?? ((handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>))

  let state: PublishState = { phase: 'idle', hidden: false }
  const listeners = new Set<() => void>()
  let generation = 0
  let scheduled: unknown
  let hasScheduled = false
  let disposed = false
  /** How the current ready panel may write back to the official draft. Reset on every new run. */
  let editPlan: EditPlan = { mode: 'plain' }
  /** Debug trace for the current run, when local debug recording is enabled. */
  let activeTraceId: string | undefined
  const messageWatchers = new Map<string, () => void>()

  const publish = (next: PublishState): void => {
    state = next
    for (const listener of [...listeners]) {
      try { listener() } catch { /* a broken subscriber must not break transcription */ }
    }
  }

  const appendDebug = (traceId: string | undefined, stage: DebugStage): void => {
    if (traceId === undefined || options.debugRecorder === undefined) return
    try { options.debugRecorder.append(traceId, stage) } catch { /* debug recording is best-effort */ }
  }

  const cancelScheduled = (): void => {
    if (!hasScheduled) return
    hasScheduled = false
    const handle = scheduled
    scheduled = undefined
    cancelSchedule(handle)
  }

  const readInput = (sessionId: string | undefined): SessionInputLike | undefined => {
    if (sessionId === undefined) return undefined
    try {
      const sessionScope = sessions.scope(sessionId)
      if (sessionScope === undefined) return undefined
      return conversation.input.for(sessionScope)
    } catch {
      return undefined
    }
  }

  const readSnapshot = (sessionId: string | undefined): SessionInputStateLike | undefined => {
    try {
      return readInput(sessionId)?.state.getSnapshot()
    } catch {
      return undefined
    }
  }

  const readDraft = (sessionId: string | undefined): string | undefined => readSnapshot(sessionId)?.draft

  const captureDraft = (sessionId: string | undefined): {
    snapshot?: SessionInputStateLike
    insertion?: InputTokenSpanLike
  } => {
    const input = readInput(sessionId)
    if (input === undefined) return {}
    let snapshot: SessionInputStateLike | undefined
    try { snapshot = input.state.getSnapshot() } catch { snapshot = undefined }
    let insertion: InputTokenSpanLike | undefined
    try {
      if (typeof input.actions?.captureInsertion === 'function') insertion = input.actions.captureInsertion()
    } catch {
      insertion = undefined
    }
    return {
      ...(snapshot === undefined ? {} : { snapshot }),
      ...(insertion === undefined ? {} : { insertion }),
    }
  }

  const currentInput = (): SessionInputLike | undefined => {
    if (state.phase !== 'ready' || state.hidden) return undefined
    const current = currentSessionId()
    const sessionId = state.sessionId ?? current
    if (sessionId === undefined || current === undefined || current !== sessionId) return undefined
    return readInput(sessionId)
  }

  const stopWatcher = (sessionId: string): void => {
    const stop = messageWatchers.get(sessionId)
    if (stop === undefined) return
    messageWatchers.delete(sessionId)
    try { stop() } catch { /* watcher teardown is best-effort */ }
  }

  const watchSession = (sessionId: string): void => {
    if (messageWatchers.has(sessionId)
      || options.sampleRecorder === undefined
      || options.subscribeUserMessages === undefined) return
    try {
      const stop = options.subscribeUserMessages(sessionId, (text) => {
        stopWatcher(sessionId)
        try { options.sampleRecorder?.markFinal(sessionId, text, 'message') } catch { /* sample recording is best-effort */ }
      })
      if (typeof stop === 'function') messageWatchers.set(sessionId, stop)
    } catch {
      // Sample recording must never interfere with the official speech flow.
    }
  }

  const originalMethod = speech.transcribe
  const originalDescriptor = Object.getOwnPropertyDescriptor(speech, 'transcribe')
  const originalTranscribe = originalMethod.bind(speech)

  const wrappedTranscribe: SpeechRemoteLike['transcribe'] = async (request, signal) => {
    if (disposed) return withoutInternalFields(await originalTranscribe(request, signal))
    const run = ++generation
    cancelScheduled()
    const passThrough = async (): Promise<SpeechTranscribeResult> => {
      if (run === generation && signal.aborted) publish({ phase: 'idle', hidden: false })
      return withoutInternalFields(await originalTranscribe(request, signal))
    }
    if (signal.aborted) return passThrough()
    if (options.shouldTrack !== undefined) {
      let track = true
      try {
        track = await options.shouldTrack(request)
      } catch {
        track = true
      }
      if (disposed) return withoutInternalFields(await originalTranscribe(request, signal))
      if (run !== generation) return withoutInternalFields(await originalTranscribe(request, signal))
      if (signal.aborted) return passThrough()
      if (!track) {
        publish({ phase: 'idle', hidden: false })
        return withoutInternalFields(await originalTranscribe(request, signal))
      }
    }
    const sessionId = currentSessionId()
    if (options.beforeTranscribe !== undefined) {
      try { await options.beforeTranscribe(sessionId) } catch { /* session context is best-effort */ }
      if (disposed || run !== generation) return withoutInternalFields(await originalTranscribe(request, signal))
      if (signal.aborted) return passThrough()
    }
    const captured = captureDraft(sessionId)
    editPlan = { mode: 'plain' }
    activeTraceId = undefined
    publish({ phase: 'transcribing', hidden: false, sessionId })
    try {
      const result = await originalTranscribe(request, signal)
      if (run === generation && !disposed) {
        const text = result.ok && typeof result.value?.text === 'string' ? result.value.text : ''
        const debugPayload: DebugPayload | undefined = result.ok && result.value !== null && typeof result.value === 'object'
          ? readDebugPayload(result.value[DEBUG_FIELD])
          : undefined
        if (debugPayload !== undefined && options.debugRecorder !== undefined) {
          try { options.debugRecorder.record(debugPayload, sessionId) } catch { /* debug recording is best-effort */ }
          activeTraceId = debugPayload.traceId
        } else if (debugPayload === undefined && options.debugEnabled?.() === true && options.debugRecorder !== undefined) {
          const missingText = !result.ok || text.trim() === ''
          try {
            activeTraceId = options.debugRecorder.record({
              traceId: newTraceId(),
              at: new Date().toISOString(),
              stages: [{
                name: 'transcribe',
                ok: !missingText,
                code: missingText ? (result.ok ? 'empty-result' : 'remote-failure') : undefined,
              }],
            }, sessionId)
          } catch {
            activeTraceId = undefined
          }
        }
        if (result.ok && result.value !== null && typeof result.value === 'object') {
          const payload = readSamplePayload(result.value[SAMPLE_FIELD])
          if (payload !== undefined && options.sampleRecorder !== undefined && text.trim() !== '') {
            let recordId: string | undefined
            try {
              recordId = options.sampleRecorder.record({
                sessionId,
                raw: payload.raw,
                optimized: text,
                optimization: {
                  optimized: payload.optimized,
                  ...(payload.code === undefined ? {} : { code: payload.code }),
                },
              })
            } catch {
              recordId = undefined
            }
            if (recordId !== undefined && sessionId !== undefined) watchSession(sessionId)
          }
        }
        if (result.ok && text.trim() !== '') {
          // Let the official UI's insertion into the draft run first. The dialog
          // then appears with the final text; if it was hidden while waiting,
          // the hidden flag wins so it does not pop back up unexpectedly.
          scheduled = schedule(() => {
            hasScheduled = false
            scheduled = undefined
            if (run !== generation || disposed) return
            const readySessionId = sessionId ?? currentSessionId()
            const after = readSnapshot(readySessionId)
            const draft = after?.draft ?? readDraft(readySessionId)
            const sanitized = text.replace(/[\uE100-\uE11D\uFFFC]/gu, '')
            const insertedText = sanitized !== '' ? sanitized : text
            const completion = readCompletionPayload(result.value?.[COMPLETION_FIELD])
            const base: PublishState = {
              phase: 'ready',
              hidden: state.hidden,
              sessionId: readySessionId,
              ...(activeTraceId === undefined ? {} : { traceId: activeTraceId }),
              ...(completion?.repaired === undefined ? {} : { repaired: completion.repaired }),
              ...(completion?.missing === undefined ? {} : { missing: completion.missing }),
            }
            if (hasStructuredDraft(after)) {
              const span = resolveStructuredSpan(captured.snapshot, captured.insertion, after, insertedText)
              const editablePhase = after?.phase === undefined || after.phase === 'plain' || after.phase === 'claimed'
              const actions = readInput(readySessionId)?.actions
              if (span !== undefined && editablePhase && typeof actions?.insertText === 'function') {
                editPlan = { mode: 'replace-span', span }
                const before = completion?.before
                appendDebug(activeTraceId, {
                  name: 'panel', ok: true,
                  detail: `mode=replace-span, chars=${insertedText.length}`,
                })
                publish({
                  ...base,
                  text: insertedText,
                  fullDraft: false,
                  structured: true,
                  ...(before === undefined || before === insertedText ? {} : { beforeText: before }),
                })
              } else {
                editPlan = { mode: 'read-only' }
                appendDebug(activeTraceId, {
                  name: 'panel', ok: true,
                  detail: `mode=read-only, chars=${insertedText.length}`,
                })
                publish({
                  ...base,
                  text: insertedText,
                  fullDraft: false,
                  structured: true,
                  readOnly: true,
                })
              }
            } else {
              editPlan = { mode: 'plain' }
              const showsFullDraft = draft !== undefined
                && (draft.includes(text) || (sanitized !== '' && draft.includes(sanitized)))
              const displayText = showsFullDraft ? draft : text
              let beforeText: string | undefined
              const before = completion?.before
              if (before !== undefined && before !== displayText && before !== text) {
                if (showsFullDraft && draft !== undefined) {
                  const needle = draft.includes(text) ? text : sanitized
                  const at = needle === '' ? -1 : draft.indexOf(needle)
                  if (at >= 0) beforeText = draft.slice(0, at) + before + draft.slice(at + needle.length)
                } else {
                  beforeText = before
                }
              }
              appendDebug(activeTraceId, {
                name: 'panel', ok: true,
                detail: `mode=plain, fullDraft=${showsFullDraft ? 'true' : 'false'}, chars=${displayText.length}`,
              })
              publish({
                ...base,
                text: displayText,
                ...(showsFullDraft ? { fullDraft: true } : {}),
                ...(beforeText === undefined ? {} : { beforeText }),
              })
            }
          }, 0)
          hasScheduled = true
        } else {
          publish({ phase: 'idle', hidden: false })
        }
      }
      return withoutInternalFields(result)
    } catch (error) {
      if (run === generation && !disposed && activeTraceId === undefined
        && options.debugEnabled?.() === true && options.debugRecorder !== undefined) {
        try {
          options.debugRecorder.record({
            traceId: newTraceId(),
            at: new Date().toISOString(),
            stages: [{ name: 'transcribe', ok: false, code: 'transcribe-error' }],
          }, sessionId)
        } catch { /* debug recording is best-effort */ }
      } else if (run === generation && !disposed) {
        appendDebug(activeTraceId, { name: 'transcribe', ok: false, code: 'transcribe-error' })
      }
      if (run === generation && !disposed) publish({ phase: 'idle', hidden: false })
      throw error
    }
  }

  Object.defineProperty(speech, 'transcribe', {
    configurable: true,
    enumerable: true,
    writable: true,
    value: wrappedTranscribe,
  })

  const applyStructuredEdit = (input: SessionInputLike, editedText: string): boolean => {
    if (editPlan.mode !== 'replace-span') return false
    if (editedText === state.text) return true
    const actions = input.actions
    if (typeof actions?.insertText !== 'function') return false
    try {
      return actions.insertText(editedText, editPlan.span)
    } catch {
      return false
    }
  }

  const controller: PublishController = {
    subscribe(listener: () => void): () => void {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    getSnapshot(): PublishState {
      return state
    },
    confirm(editedText?: string): void {
      if (state.phase !== 'ready' || state.hidden || typeof state.text !== 'string' || state.text === '') return
      const target = typeof editedText === 'string' ? editedText : state.text
      if (target.trim() === '') return
      const current = currentSessionId()
      const sessionId = state.sessionId ?? current
      if (sessionId === undefined || current === undefined) {
        appendDebug(state.traceId, { name: 'confirm', ok: false, code: 'no-session' })
        publish({ ...state, error: 'no-session' })
        return
      }
      if (current !== sessionId) {
        appendDebug(state.traceId, { name: 'confirm', ok: false, code: 'session-changed' })
        publish({ ...state, error: 'session-changed' })
        return
      }
      let sessionScope: unknown
      try {
        sessionScope = sessions.scope(sessionId)
      } catch {
        sessionScope = undefined
      }
      if (sessionScope === undefined) {
        appendDebug(state.traceId, { name: 'confirm', ok: false, code: 'no-session' })
        publish({ ...state, error: 'no-session' })
        return
      }
      try {
        const input = conversation.input.for(sessionScope)
        const draft = input.state.getSnapshot().draft
        let nextDraft = draft
        if (state.readOnly === true) {
          // The official composer holds structured content and we cannot safely
          // rewrite its transcript range. Submit the official draft unchanged.
        } else if (editPlan.mode === 'replace-span') {
          if (target !== state.text && !applyStructuredEdit(input, target)) {
            appendDebug(state.traceId, { name: 'confirm', ok: false, code: 'draft-changed' })
            publish({ ...state, error: 'draft-changed' })
            return
          }
          nextDraft = readDraft(sessionId) ?? draft
        } else {
          if (state.fullDraft === true) {
            // The dialog showed the complete draft (pre-existing text plus the
            // voice transcript), so the edited text is the complete draft.
            nextDraft = target
          } else {
            // Fallback when the draft could not be read or insertion already
            // changed it: replace exactly the inserted transcript occurrence,
            // or use the edited text as the whole draft when it is absent.
            const at = draft.indexOf(state.text)
            nextDraft = at >= 0
              ? draft.slice(0, at) + target + draft.slice(at + state.text.length)
              : target
          }
          if (nextDraft !== draft) input.setDraft(nextDraft)
        }
        input.submit()
        appendDebug(state.traceId, {
          name: 'confirm', ok: true,
          detail: `edited=${typeof editedText === 'string' && editedText !== state.text ? 'true' : 'false'}`,
        })
        try {
          options.sampleRecorder?.markFinal(sessionId, nextDraft, 'panel')
        } catch {
          // Sample recording is best-effort and must not affect sending.
        }
        stopWatcher(sessionId)
        publish({ phase: 'idle', hidden: false })
      } catch {
        appendDebug(state.traceId, { name: 'confirm', ok: false, code: 'send-failed' })
        publish({ ...state, error: 'send-failed' })
      }
    },
    dismiss(editedText?: string): void {
      if (state.phase === 'idle') return
      appendDebug(state.traceId, {
        name: 'dismiss', ok: true,
        detail: `phase=${state.phase}, edited=${typeof editedText === 'string' && state.phase === 'ready' && typeof state.text === 'string' && editedText !== state.text ? 'true' : 'false'}`,
      })
      if (state.phase === 'ready'
        && typeof editedText === 'string'
        && typeof state.text === 'string'
        && state.text !== ''
        && editedText.trim() !== ''
        && editedText !== state.text) {
        const current = currentSessionId()
        const sessionId = state.sessionId ?? current
        if (sessionId !== undefined && current === sessionId) {
          try {
            const input = state.readOnly === true ? undefined : readInput(sessionId)
            if (input !== undefined) {
              const draft = input.state.getSnapshot().draft
              if (editPlan.mode === 'replace-span') {
                applyStructuredEdit(input, editedText)
              } else {
                let nextDraft: string
                if (state.fullDraft === true) {
                  nextDraft = editedText
                } else {
                  const at = draft.indexOf(state.text)
                  nextDraft = at >= 0
                    ? draft.slice(0, at) + editedText + draft.slice(at + state.text.length)
                    : editedText
                }
                if (nextDraft !== draft) input.setDraft(nextDraft)
              }
            }
          } catch {
            // Keeping the edit is best-effort here; dismissing must still close the dialog.
          }
        }
      }
      publish({ ...state, hidden: true, error: undefined })
    },
    syncDraft(editedText: string): void {
      if (state.phase !== 'ready' || typeof state.text !== 'string' || state.text === '') return
      if (state.readOnly === true || editPlan.mode === 'replace-span') return
      const input = currentInput()
      if (input === undefined) return
      try {
        const draft = input.state.getSnapshot().draft
        let nextDraft: string
        if (state.fullDraft === true) {
          nextDraft = editedText
        } else {
          if (editedText === state.text) return
          const at = draft.indexOf(state.text)
          if (at < 0) return
          nextDraft = draft.slice(0, at) + editedText + draft.slice(at + state.text.length)
        }
        if (nextDraft !== draft) input.setDraft(nextDraft)
      } catch {
        // Draft sync is best-effort; confirm/dismiss remain authoritative.
      }
    },
    subscribeDraft(listener: (draft: string | undefined) => void): () => void {
      const input = currentInput()
      if (input === undefined) return () => {}
      const stateStore = input.state
      if (typeof stateStore.subscribe !== 'function') return () => {}
      try {
        return stateStore.subscribe(() => {
          try {
            listener(stateStore.getSnapshot().draft)
          } catch {
            // A listener failure must not break composer updates.
          }
        })
      } catch {
        return () => {}
      }
    },
  }

  return {
    controller,
    dispose(): void {
      if (disposed) return
      disposed = true
      generation += 1
      activeTraceId = undefined
      cancelScheduled()
      for (const stop of [...messageWatchers.values()]) {
        try { stop() } catch { /* watcher teardown is best-effort */ }
      }
      messageWatchers.clear()
      if (Object.getOwnPropertyDescriptor(speech, 'transcribe')?.value === wrappedTranscribe) {
        if (originalDescriptor !== undefined) Object.defineProperty(speech, 'transcribe', originalDescriptor)
        else delete (speech as Partial<SpeechRemoteLike>).transcribe
      }
      listeners.clear()
    },
  }
}
