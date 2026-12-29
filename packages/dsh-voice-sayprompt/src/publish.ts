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

export type PublishPhase = 'idle' | 'transcribing' | 'ready'

export type PublishError = 'no-session' | 'session-changed' | 'send-failed'

export interface PublishState {
  phase: PublishPhase
  hidden: boolean
  /** Text shown in the dialog: the complete draft when available, otherwise just the transcript. */
  text?: string
  /** True when `text` is the complete composer draft, so edits replace the whole draft. */
  fullDraft?: boolean
  sessionId?: string
  error?: PublishError
}

export interface PublishController {
  subscribe(listener: () => void): () => void
  getSnapshot(): PublishState
  /**
   * Send the current composer draft through the official input facade.
   * @param editedText - when supplied, replace the inserted transcript in the
   * draft with this user-edited text before submitting; surrounding draft text
   * is preserved.
   */
  confirm(editedText?: string): void
  /**
   * Hide the popup for this transcription; the draft and official toolbar remain.
   * @param editedText - when supplied in the ready state, write this edit back
   * to the composer draft (without submitting) before hiding. Surrounding draft
   * text is preserved; blank text or an unchanged draft leaves it untouched.
   */
  dismiss(editedText?: string): void
  /** Write edited dialog text back to the composer draft without submitting or hiding. */
  syncDraft(editedText: string): void
  /** Observe composer draft changes for this dialog's session. */
  subscribeDraft(listener: (draft: string | undefined) => void): () => void
}

interface RemoteSuccess {
  ok: true
  value: { text?: unknown }
}

interface RemoteFailure {
  ok: false
  error?: unknown
}

export type SpeechTranscribeResult = RemoteSuccess | RemoteFailure

export interface SpeechRemoteLike {
  transcribe(request: unknown, signal: AbortSignal): Promise<SpeechTranscribeResult>
}

export interface SessionInputStateLike {
  draft: string
  subscribe?(listener: () => void): () => void
}

export interface SessionInputLike {
  readonly state: {
    getSnapshot(): SessionInputStateLike
    subscribe?(listener: () => void): () => void
  }
  setDraft(text: string): void
  submit(): void
}

export interface PublishBridgeOptions {
  speech: SpeechRemoteLike
  sessions: { scope(sessionId: string): unknown }
  conversation: { input: { for(sessionScope: unknown): SessionInputLike } }
  currentSessionId: () => string | undefined
  /** Decide whether this transcription should own the SayPrompt popup. */
  shouldTrack?: (request: unknown) => boolean | Promise<boolean>
  schedule?: (callback: () => void, delayMs: number) => unknown
  cancelSchedule?: (handle: unknown) => void
}

export interface PublishBridge {
  readonly controller: PublishController
  dispose(): void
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

  const publish = (next: PublishState): void => {
    state = next
    for (const listener of [...listeners]) {
      try { listener() } catch { /* a broken subscriber must not break transcription */ }
    }
  }

  const cancelScheduled = (): void => {
    if (!hasScheduled) return
    hasScheduled = false
    const handle = scheduled
    scheduled = undefined
    cancelSchedule(handle)
  }

  const readDraft = (sessionId: string | undefined): string | undefined => {
    if (sessionId === undefined) return undefined
    try {
      const sessionScope = sessions.scope(sessionId)
      if (sessionScope === undefined) return undefined
      return conversation.input.for(sessionScope).state.getSnapshot().draft
    } catch {
      return undefined
    }
  }

  const currentInput = (): SessionInputLike | undefined => {
    if (state.phase !== 'ready' || state.hidden) return undefined
    const current = currentSessionId()
    const sessionId = state.sessionId ?? current
    if (sessionId === undefined || current === undefined || current !== sessionId) return undefined
    try {
      const sessionScope = sessions.scope(sessionId)
      if (sessionScope === undefined) return undefined
      return conversation.input.for(sessionScope)
    } catch {
      return undefined
    }
  }

  const originalMethod = speech.transcribe
  const originalDescriptor = Object.getOwnPropertyDescriptor(speech, 'transcribe')
  const originalTranscribe = originalMethod.bind(speech)

  const wrappedTranscribe: SpeechRemoteLike['transcribe'] = async (request, signal) => {
    if (disposed) return originalTranscribe(request, signal)
    const run = ++generation
    cancelScheduled()
    const passThrough = (): Promise<SpeechTranscribeResult> => {
      if (run === generation && signal.aborted) publish({ phase: 'idle', hidden: false })
      return originalTranscribe(request, signal)
    }
    if (signal.aborted) return passThrough()
    if (options.shouldTrack !== undefined) {
      let track = true
      try {
        track = await options.shouldTrack(request)
      } catch {
        track = true
      }
      if (disposed) return originalTranscribe(request, signal)
      if (run !== generation) return originalTranscribe(request, signal)
      if (signal.aborted) return passThrough()
      if (!track) {
        publish({ phase: 'idle', hidden: false })
        return originalTranscribe(request, signal)
      }
    }
    const sessionId = currentSessionId()
    publish({ phase: 'transcribing', hidden: false, sessionId })
    try {
      const result = await originalTranscribe(request, signal)
      if (run === generation && !disposed) {
        const text = result.ok && typeof result.value?.text === 'string' ? result.value.text : ''
        if (result.ok && text.trim() !== '') {
          // Let the official UI's insertion into the draft run first. The dialog
          // then appears with the final text; if it was hidden while waiting,
          // the hidden flag wins so it does not pop back up unexpectedly.
          scheduled = schedule(() => {
            hasScheduled = false
            scheduled = undefined
            if (run !== generation || disposed) return
            const readySessionId = sessionId ?? currentSessionId()
            const draft = readDraft(readySessionId)
            const sanitized = text.replace(/[\uE100-\uE11D\uFFFC]/gu, '')
            const showsFullDraft = draft !== undefined
              && (draft.includes(text) || (sanitized !== '' && draft.includes(sanitized)))
            publish({
              phase: 'ready',
              hidden: state.hidden,
              text: showsFullDraft ? draft : text,
              ...(showsFullDraft ? { fullDraft: true } : {}),
              sessionId: readySessionId,
            })
          }, 0)
          hasScheduled = true
        } else {
          publish({ phase: 'idle', hidden: false })
        }
      }
      return result
    } catch (error) {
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
        publish({ ...state, error: 'no-session' })
        return
      }
      if (current !== sessionId) {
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
        publish({ ...state, error: 'no-session' })
        return
      }
      try {
        const input = conversation.input.for(sessionScope)
        const draft = input.state.getSnapshot().draft
        let nextDraft: string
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
        input.submit()
        publish({ phase: 'idle', hidden: false })
      } catch {
        publish({ ...state, error: 'send-failed' })
      }
    },
    dismiss(editedText?: string): void {
      if (state.phase === 'idle') return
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
            const sessionScope = sessions.scope(sessionId)
            if (sessionScope !== undefined) {
              const input = conversation.input.for(sessionScope)
              const draft = input.state.getSnapshot().draft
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
          } catch {
            // Keeping the edit is best-effort here; dismissing must still close the dialog.
          }
        }
      }
      publish({ ...state, hidden: true, error: undefined })
    },
    syncDraft(editedText: string): void {
      if (state.phase !== 'ready' || typeof state.text !== 'string' || state.text === '') return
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
      cancelScheduled()
      if (Object.getOwnPropertyDescriptor(speech, 'transcribe')?.value === wrappedTranscribe) {
        if (originalDescriptor !== undefined) Object.defineProperty(speech, 'transcribe', originalDescriptor)
        else delete (speech as Partial<SpeechRemoteLike>).transcribe
      }
      listeners.clear()
    },
  }
}
