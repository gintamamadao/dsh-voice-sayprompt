/**
 * Browser-side contract for the "recording finished -> confirm and send" flow.
 * Pure types only: the bridge implementation and the React view both import
 * this module, so neither half needs to reach into the other.
 */

export type PublishPhase = 'idle' | 'transcribing' | 'ready'

export type PublishError = 'no-session' | 'session-changed' | 'send-failed' | 'draft-changed'

export interface PublishState {
  phase: PublishPhase
  hidden: boolean
  /** Text shown in the dialog: the complete draft when available, otherwise just the transcript. */
  text?: string
  /** True when `text` is the complete composer draft, so edits replace the whole draft. */
  fullDraft?: boolean
  /** Text before the model rewrite, in the same shape as `text`, when it differs. */
  beforeText?: string
  /** Protected tokens restored by one repair pass, when one ran. */
  repaired?: number
  /** Protected tokens still missing when optimization fell back. */
  missing?: number
  /** True when the composer draft contains a reference chip, attachment or command. */
  structured?: boolean
  /** True when structured content exists but safe in-place replacement is unavailable. */
  readOnly?: boolean
  sessionId?: string
  error?: PublishError
  /** Local debug-log correlation id, present only while debug recording is on. */
  traceId?: string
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

export interface RemoteSuccess {
  ok: true
  value: { text?: unknown; [key: string]: unknown }
}

export interface RemoteFailure {
  ok: false
  error?: unknown
}

export type SpeechTranscribeResult = RemoteSuccess | RemoteFailure

export interface SpeechRemoteLike {
  transcribe(request: unknown, signal: AbortSignal): Promise<SpeechTranscribeResult>
}

export interface InputOccurrenceLike {
  offset: number
  length: number
}

export interface InputTokenSpanLike {
  start: number
  end: number
  draftRev: number
}

export interface SessionInputStateLike {
  draft: string
  /** Optional official editor metadata; older hosts may omit it. */
  occurrences?: readonly InputOccurrenceLike[]
  attachmentIds?: readonly unknown[]
  draftRev?: number
  phase?: string
  claim?: unknown
  subscribe?(listener: () => void): () => void
}

export interface SessionInputActionsLike {
  captureInsertion?(): InputTokenSpanLike
  insertText?(text: string, span: InputTokenSpanLike): boolean
}

export interface SessionInputLike {
  readonly state: {
    getSnapshot(): SessionInputStateLike
    subscribe?(listener: () => void): () => void
  }
  readonly actions?: SessionInputActionsLike
  setDraft(text: string): void
  submit(): void
}
