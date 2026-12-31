/**
 * Completion panel view. Owns only local presentation state; publish state,
 * draft write-back and structured-range safety stay in the bridge.
 */

import React from 'react'
import { createPortal } from 'react-dom'
import { CSS } from './client-styles.js'
import { defaultVoiceContextsApi } from './context-api.js'
import type { VoiceContextsApi } from './context-api.js'
import { appendDebugStage } from './debug-log.js'
import { learnErrorKey, publishErrorKey, reoptErrorKey } from './error-keys.js'
import type { PublishController } from './publish-contract.js'
import { getSessionPromptProfile, profileContext, saveSessionPromptProfile } from './session-profiles.js'

const h = React.createElement

type Translate = (key: string) => string

export interface VoicePublishDialogProps {
  t: Translate
  publish: PublishController
  contextsApi?: VoiceContextsApi
}

function InfoIcon(props: { label: string; text: string }): React.ReactElement {
  return h('button', {
    type: 'button',
    className: 'vpo-info-btn',
    'aria-label': props.label,
    title: props.text,
  }, '?')
}

interface SessionSuggestion {
  summary: string
  outline: string
  terms: string[]
  prompt: string
}

export function VoicePublishDialog(props: VoicePublishDialogProps): React.ReactElement | null {
  const { t, publish } = props
  const api = props.contextsApi ?? defaultVoiceContextsApi
  const state = React.useSyncExternalStore(publish.subscribe, publish.getSnapshot, publish.getSnapshot)
  const visible = state.phase !== 'idle' && !state.hidden
  const dialogRef = React.useRef<HTMLDivElement | null>(null)
  const sessionDialogRef = React.useRef<HTMLDivElement | null>(null)
  const sessionTriggerRef = React.useRef<HTMLButtonElement | null>(null)
  const editorRef = React.useRef<HTMLTextAreaElement | null>(null)
  const [editedText, setEditedText] = React.useState('')
  const [reoptimizing, setReoptimizing] = React.useState(false)
  const [reoptNotice, setReoptNotice] = React.useState<{ ok: boolean; key: string } | null>(null)
  const [showOriginal, setShowOriginal] = React.useState(false)
  const [panelLayout, setPanelLayout] = React.useState<{ top: number; bottom: number; maxHeight: number } | null>(null)
  const [sessionDialogOpen, setSessionDialogOpen] = React.useState(false)
  const [sessionTab, setSessionTab] = React.useState<'outline' | 'terms' | 'prompt'>('outline')
  const [profileTick, setProfileTick] = React.useState(0)
  const [sessionBusy, setSessionBusy] = React.useState(false)
  const [sessionApplyBusy, setSessionApplyBusy] = React.useState(false)
  const [sessionSuggestion, setSessionSuggestion] = React.useState<SessionSuggestion | null>(null)
  const [sessionNotice, setSessionNotice] = React.useState<{ ok: boolean; key: string } | null>(null)
  const reoptAbortRef = React.useRef<AbortController | null>(null)
  const sessionAbortRef = React.useRef<AbortController | null>(null)
  const sessionWasOpenRef = React.useRef(false)

  React.useEffect(() => {
    if (state.phase !== 'ready') return
    setEditedText(state.text ?? '')
    setReoptNotice(null)
    setShowOriginal(false)
  }, [state.phase, state.text])

  React.useEffect(() => {
    setSessionSuggestion(null)
    setSessionNotice(null)
    setSessionDialogOpen(false)
  }, [state.sessionId])

  React.useEffect(() => {
    setSessionSuggestion(null)
    setSessionNotice(null)
  }, [state.text])

  React.useEffect(() => {
    if (visible && state.phase === 'ready') return
    reoptAbortRef.current?.abort()
    reoptAbortRef.current = null
    setReoptimizing(false)
    sessionAbortRef.current?.abort()
    sessionAbortRef.current = null
    setSessionBusy(false)
    setSessionApplyBusy(false)
    setSessionSuggestion(null)
    setSessionNotice(null)
    setSessionDialogOpen(false)
    setShowOriginal(false)
  }, [visible, state.phase])

  React.useEffect(() => () => {
    reoptAbortRef.current?.abort()
    sessionAbortRef.current?.abort()
  }, [])

  React.useEffect(() => {
    if (!visible) return undefined
    type Layout = { top: number; bottom: number; maxHeight: number }
    const apply = (next: Layout | null): void => {
      setPanelLayout((previous) => {
        if (previous === null && next === null) return previous
        if (previous !== null && next !== null
          && previous.top === next.top
          && previous.bottom === next.bottom
          && previous.maxHeight === next.maxHeight) return previous
        return next
      })
    }
    const isUsableCard = (card: HTMLElement): boolean => {
      const rect = card.getBoundingClientRect()
      return rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.top < window.innerHeight
    }
    const findComposerCard = (): HTMLElement | null => {
      const cards = Array.from(document.querySelectorAll<HTMLElement>('[data-composer-card]'))
      if (state.sessionId !== undefined) {
        const exact = cards.find(card => card.getAttribute('data-composer-session') === state.sessionId && isUsableCard(card))
        if (exact !== undefined) return exact
      }
      return cards.find(isUsableCard) ?? null
    }
    let observedTarget: Element | null = null
    let resizeObserver: ResizeObserver | undefined
    const measure = (): void => {
      const card = findComposerCard()
      const target = card?.parentElement ?? card
      if (target !== observedTarget) {
        resizeObserver?.disconnect()
        resizeObserver = undefined
        observedTarget = target
        if (target !== null && typeof ResizeObserver !== 'undefined') {
          resizeObserver = new ResizeObserver(() => measure())
          resizeObserver.observe(target)
        }
      }
      if (card === null) {
        apply(null)
        return
      }
      const rect = card.getBoundingClientRect()
      const viewportHeight = window.innerHeight
      const gap = 12
      const top = rect.top - gap - 64 < 220 ? 16 : 64
      const available = Math.max(0, Math.round(rect.top - gap - top))
      const bottom = Math.max(0, Math.round(viewportHeight - rect.top + gap))
      apply({ top, bottom, maxHeight: available })
    }
    measure()
    window.addEventListener('resize', measure)
    window.visualViewport?.addEventListener('resize', measure)
    return () => {
      resizeObserver?.disconnect()
      window.removeEventListener('resize', measure)
      window.visualViewport?.removeEventListener('resize', measure)
    }
  }, [visible, state.sessionId])

  React.useEffect(() => {
    if (!visible) return undefined
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      const target = event.target
      if (sessionDialogOpen) {
        const sessionDialog = sessionDialogRef.current
        if (sessionDialog !== null && target instanceof Node && sessionDialog.contains(target)) {
          event.preventDefault()
          event.stopPropagation()
          setSessionDialogOpen(false)
          return
        }
      }
      const dialog = dialogRef.current
      if (dialog === null || !(target instanceof Node) || !dialog.contains(target)) return
      event.preventDefault()
      event.stopPropagation()
      publish.dismiss(state.phase === 'ready' ? editedText : undefined)
    }
    document.addEventListener('keydown', onKeyDown, true)
    return () => document.removeEventListener('keydown', onKeyDown, true)
  }, [visible, publish, state.phase, editedText, sessionDialogOpen])

  React.useEffect(() => {
    if (!visible || state.phase !== 'ready') return undefined
    return publish.subscribeDraft((draft) => {
      if (draft === undefined) return
      if (draft === '') {
        publish.dismiss()
        return
      }
      if (document.activeElement === editorRef.current) return
      if (state.fullDraft !== true && draft !== state.text) return
      setEditedText(draft)
      setReoptNotice(null)
    })
  }, [visible, state.phase, state.sessionId, state.fullDraft, state.text, publish])

  React.useEffect(() => {
    if (!visible) return undefined
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    return () => {
      if (!previous || !previous.isConnected) return
      const active = document.activeElement
      if (active === null || active === document.body
        || (active instanceof Node && dialogRef.current?.contains(active) === true)) {
        previous.focus()
      }
    }
  }, [visible])

  React.useEffect(() => {
    if (!visible || state.phase !== 'ready') return
    if (state.readOnly === true) dialogRef.current?.focus()
    else editorRef.current?.focus()
  }, [visible, state.phase, state.readOnly])

  React.useEffect(() => {
    if (sessionDialogOpen && state.phase === 'ready') {
      sessionDialogRef.current?.focus()
    }
  }, [sessionDialogOpen, state.phase])

  React.useEffect(() => {
    if (sessionWasOpenRef.current && !sessionDialogOpen) {
      sessionTriggerRef.current?.focus()
    }
    sessionWasOpenRef.current = sessionDialogOpen
  }, [sessionDialogOpen])

  React.useEffect(() => {
    if (sessionDialogOpen) return
    // Closing the notes dialog abandons any in-flight conversational analysis.
    sessionAbortRef.current?.abort()
    sessionAbortRef.current = null
    setSessionBusy(false)
  }, [sessionDialogOpen])

  const sessionProfile = React.useMemo(
    () => (state.sessionId === undefined ? undefined : getSessionPromptProfile(state.sessionId)),
    [state.sessionId, profileTick],
  )

  if (!visible) return null

  const title = state.phase === 'ready' ? t('publishReadyTitle') : t('publishWorkingTitle')
  const errorKey = state.error === undefined ? null : publishErrorKey(state.error)
  const canConfirm = editedText.trim() !== ''
  const canReoptimizeDirect = canConfirm && !reoptimizing && state.readOnly !== true
  const hasOriginal = state.readOnly !== true
    && typeof state.beforeText === 'string'
    && state.beforeText !== ''
    && state.beforeText !== state.text
  const repairNotice = state.missing !== undefined && state.missing > 0
    ? { ok: false, text: t('publishMissing').replace('{count}', String(state.missing)) }
    : state.repaired !== undefined && state.repaired > 0
      ? { ok: true, text: t('publishRepaired').replace('{count}', String(state.repaired)) }
      : null
  const chipTitle = state.sessionId === undefined
    ? t('publishSessionUnavailable')
    : t(sessionProfile === undefined ? 'publishSessionChipMissing' : 'publishSessionChipConfigured')
  const sessionDialogVisible = sessionDialogOpen && state.phase === 'ready' && state.sessionId !== undefined
  const sessionData: { summary?: string; outline: string; terms: string[]; prompt: string } | undefined = sessionSuggestion ?? sessionProfile
  const sessionSummary = sessionData?.summary ?? ''
  const canApplySession = sessionSuggestion !== null
    ? sessionSuggestion.prompt.trim() !== '' && sessionSuggestion.outline.trim() !== ''
    : sessionProfile !== undefined
  const panelStyle = panelLayout === null
    ? undefined
    : { top: 'auto', bottom: `${panelLayout.bottom}px`, maxHeight: `${panelLayout.maxHeight}px` }

  const runReoptimize = (): void => {
    if (!canConfirm || reoptimizing) return
    reoptAbortRef.current?.abort()
    const controller = new AbortController()
    reoptAbortRef.current = controller
    const traceId = state.traceId
    const startedAt = Date.now()
    const recordStage = (ok: boolean, code?: string, chars?: number): void => {
      if (traceId === undefined) return
      try {
        appendDebugStage(traceId, {
          name: 'reoptimize', ok, ms: Math.max(0, Date.now() - startedAt),
          ...(code === undefined ? {} : { code }),
          ...(chars === undefined ? {} : { detail: `chars=${chars}` }),
        })
      } catch { /* debug recording is best-effort */ }
    }
    setReoptimizing(true)
    setReoptNotice(null)
    const sessionContext = profileContext(sessionProfile)
    void api.reoptimize({
      text: editedText,
      ...(sessionContext === null ? {} : { sessionPrompt: sessionContext }),
    }, controller.signal)
      .then((result) => {
        if (controller.signal.aborted || reoptAbortRef.current !== controller) return
        if (result.ok) {
          recordStage(true, undefined, result.text.length)
          setEditedText(result.text)
          setReoptNotice({ ok: true, key: 'publishReoptimizeDone' })
        } else {
          recordStage(false, result.code)
          setReoptNotice({ ok: false, key: reoptErrorKey(result.code) })
        }
      })
      .catch(() => {
        if (controller.signal.aborted || reoptAbortRef.current !== controller) return
        recordStage(false, 'network')
        setReoptNotice({ ok: false, key: 'reoptErrorNetwork' })
      })
      .finally(() => {
        if (reoptAbortRef.current !== controller) return
        reoptAbortRef.current = null
        setReoptimizing(false)
      })
  }

  const openSessionDialog = (): void => {
    if (state.sessionId === undefined || reoptimizing) return
    sessionAbortRef.current?.abort()
    sessionAbortRef.current = null
    setSessionBusy(false)
    setSessionApplyBusy(false)
    setSessionSuggestion(null)
    setSessionNotice(null)
    setSessionTab('outline')
    setSessionDialogOpen(true)
  }

  const runSessionPrompt = (): void => {
    if (sessionBusy || sessionApplyBusy || state.sessionId === undefined) return
    sessionAbortRef.current?.abort()
    const controller = new AbortController()
    sessionAbortRef.current = controller
    setSessionBusy(true)
    setSessionSuggestion(null)
    setSessionNotice(null)
    void api.sessionPrompt({ sessionId: state.sessionId }, controller.signal)
      .then((result) => {
        if (controller.signal.aborted || sessionAbortRef.current !== controller) return
        if (result.ok) {
          setSessionSuggestion({
            summary: result.summary,
            outline: result.outline,
            terms: result.terms,
            prompt: result.prompt,
          })
          setSessionTab('outline')
        } else {
          setSessionNotice({ ok: false, key: learnErrorKey(result.code) })
        }
      })
      .catch(() => {
        if (controller.signal.aborted || sessionAbortRef.current !== controller) return
        setSessionNotice({ ok: false, key: learnErrorKey('network') })
      })
      .finally(() => {
        if (sessionAbortRef.current !== controller) return
        sessionAbortRef.current = null
        setSessionBusy(false)
      })
  }

  const applySession = (): void => {
    if (sessionApplyBusy || sessionBusy || !canApplySession || state.sessionId === undefined) return
    const sessionId = state.sessionId
    const suggestion = sessionSuggestion
    const next = suggestion !== null
      ? {
        sessionId,
        updatedAt: new Date().toISOString(),
        summary: suggestion.summary,
        outline: suggestion.outline,
        terms: suggestion.terms,
        prompt: suggestion.prompt,
      }
      : sessionProfile
    if (next === undefined) return
    setSessionApplyBusy(true)
    setSessionNotice(null)
    if (suggestion !== null) {
      if (!saveSessionPromptProfile(next)) {
        setSessionNotice({ ok: false, key: 'publishSessionSaveFailed' })
        setSessionApplyBusy(false)
        return
      }
      setSessionSuggestion(null)
      setProfileTick(value => value + 1)
    }
    const sync = typeof api.syncSessionContext === 'function'
      ? api.syncSessionContext({
        sessionId: next.sessionId,
        context: { prompt: next.prompt, outline: next.outline, terms: next.terms },
      })
      : Promise.resolve({ ok: true as const })
    void sync.then((result) => {
      setSessionNotice(result.ok
        ? { ok: true, key: 'publishSessionApplied' }
        : { ok: false, key: 'publishSessionSyncFailed' })
    }).catch(() => {
      setSessionNotice({ ok: false, key: 'publishSessionSyncFailed' })
    }).finally(() => {
      setSessionApplyBusy(false)
    })
  }

  const sessionTabButton = (
    id: 'outline' | 'terms' | 'prompt',
    label: string,
  ): React.ReactElement => h('button', {
    type: 'button',
    role: 'tab',
    'aria-selected': sessionTab === id,
    className: 'vpo-session-tab' + (sessionTab === id ? ' active' : ''),
    onClick: () => setSessionTab(id),
  }, label)

  const onDialogKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'Enter' && state.phase === 'ready' && !event.shiftKey
      && !event.nativeEvent.isComposing && !event.altKey) {
      const target = event.target as HTMLElement | null
      const interactive = target !== null && (
        target.tagName === 'TEXTAREA'
        || target.tagName === 'INPUT'
        || target.tagName === 'BUTTON'
        || target.isContentEditable
      )
      if (!interactive) {
        event.preventDefault()
        if (!event.repeat && canConfirm && !reoptimizing) publish.confirm(editedText)
        return
      }
    }
  }

  if (sessionDialogVisible) {
    return createPortal(
      h('div', { className: 'vpo-publish-root', role: 'presentation' },
        h('style', { dangerouslySetInnerHTML: { __html: CSS } }),
        h('div', {
          ref: sessionDialogRef,
          className: 'vpo-session-dialog',
          role: 'dialog',
          'aria-label': t('publishSessionDialogTitle'),
          tabIndex: -1,
          style: panelStyle,
        },
          h('div', { className: 'vpo-session-head' },
            h('div', { className: 'vpo-session-title-wrap' },
              h('span', { className: 'vpo-session-eyebrow' }, t('publishSessionEyebrow')),
              h('h2', { className: 'vpo-session-title' },
                t('publishSessionDialogTitle'),
                h('span', {
                  className: 'vpo-session-badge' + (sessionProfile === undefined ? '' : ' is-configured'),
                }, t(sessionProfile === undefined ? 'publishSessionBadgeMissing' : 'publishSessionBadgeConfigured')),
              ),
            ),
            h('button', {
              type: 'button',
              className: 'vpo-publish-btn vpo-publish-btn-ghost',
              onClick: () => setSessionDialogOpen(false),
            }, t('publishSessionClose')),
          ),
          h('div', { className: 'vpo-session-body' },
            sessionSuggestion !== null
              ? h('p', { className: 'vpo-session-preview-note' }, t('publishSessionPreviewNote'))
              : null,
            sessionSummary !== ''
              ? h('p', {
                className: 'vpo-publish-summary',
                title: sessionSummary,
              }, `${t('publishLearnSummary')} ${sessionSummary}`)
              : null,
            sessionBusy
              ? h('div', {
                className: 'vpo-publish-progress',
                role: 'progressbar',
                'aria-label': t('publishSessionRunning'),
              })
              : null,
            sessionNotice !== null
              ? h('p', {
                className: sessionNotice.ok ? 'vpo-publish-success' : 'vpo-publish-error',
                role: sessionNotice.ok ? 'status' : 'alert',
              }, t(sessionNotice.key))
              : null,
            sessionData !== undefined
              ? h(React.Fragment, null,
                h('div', {
                  className: 'vpo-session-tabs',
                  role: 'tablist',
                  'aria-label': t('publishSessionTabsLabel'),
                },
                  sessionTabButton('outline', t('publishSessionTabOutline')),
                  sessionTabButton('terms', t('publishSessionTabTerms')),
                  sessionTabButton('prompt', t('publishSessionTabPrompt')),
                ),
                sessionTab === 'outline'
                  ? h('div', { className: 'vpo-session-panel', role: 'tabpanel' },
                    h('h3', null, t('publishSessionOutline')),
                    h('pre', { className: 'vpo-session-text' }, sessionData.outline),
                  )
                  : sessionTab === 'terms'
                    ? h('div', { className: 'vpo-session-panel', role: 'tabpanel' },
                      h('h3', null, t('publishSessionTerms')),
                      sessionData.terms.length === 0
                        ? h('p', { className: 'vpo-publish-hint' }, t('publishSessionNoTerms'))
                        : h('ul', null, sessionData.terms.map(term =>
                          h('li', { key: term }, term))),
                    )
                    : h('div', { className: 'vpo-session-panel', role: 'tabpanel' },
                      h('h3', null, t('publishSessionPromptPreview')),
                      h('pre', { className: 'vpo-session-text' }, sessionData.prompt),
                    ),
              )
              : sessionBusy
                ? null
                : h('p', { className: 'vpo-session-empty' }, t('publishSessionEmpty')),
          ),
          h('div', { className: 'vpo-session-foot' },
            h('span', { className: 'vpo-publish-hint' }, t('publishSessionDialogHint')),
            h('div', { className: 'vpo-session-foot-actions' },
              h('button', {
                type: 'button',
                className: 'vpo-publish-btn',
                disabled: sessionBusy || sessionApplyBusy || state.sessionId === undefined,
                onClick: runSessionPrompt,
              }, t(sessionBusy
                ? 'publishSessionRunning'
                : (sessionData === undefined ? 'publishSessionAction' : 'publishSessionRegenerate'))),
              h('button', {
                type: 'button',
                className: 'vpo-publish-btn vpo-publish-btn-primary',
                disabled: sessionBusy || sessionApplyBusy || !canApplySession,
                onClick: applySession,
              }, t('publishSessionApply')),
            ),
          ),
        ),
      ),
      document.body,
    )
  }

  return createPortal(
    h('div', { className: 'vpo-publish-root', role: 'presentation' },
      h('div', {
        ref: dialogRef,
        className: 'vpo-publish-dialog',
        role: 'dialog',
        'aria-label': title,
        tabIndex: -1,
        style: panelStyle,
        onKeyDown: onDialogKeyDown,
      },
        h('style', { dangerouslySetInnerHTML: { __html: CSS } }),
        h('div', { className: 'vpo-publish-header' },
          h('h2', { className: 'vpo-publish-title' }, title),
          InfoIcon({
            label: t('publishHelpLabel'),
            text: t(state.phase === 'ready' ? 'publishReadyHint' : 'publishWorkingHint'),
          }),
        ),
        h('div', { className: 'vpo-publish-body' },
          state.phase === 'ready'
            ? h(React.Fragment, null,
              h('textarea', {
                ref: editorRef,
                className: 'vpo-publish-editor',
                'aria-label': t('publishEditLabel'),
                value: editedText,
                rows: 5,
                disabled: reoptimizing || state.readOnly === true,
                readOnly: state.readOnly === true,
                onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => {
                  setEditedText(event.currentTarget.value)
                  setReoptNotice(null)
                },
                onBlur: (event: React.FocusEvent<HTMLTextAreaElement>) => {
                  if (state.structured !== true) publish.syncDraft(event.currentTarget.value)
                },
                onKeyDown: (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
                  if (event.key !== 'Enter') return
                  if (event.nativeEvent.isComposing || event.keyCode === 229) return
                  if (event.shiftKey) return
                  if (event.altKey || (event.ctrlKey && event.metaKey)) {
                    event.preventDefault()
                    return
                  }
                  event.preventDefault()
                  if (event.repeat) return
                  if (canConfirm && !reoptimizing) publish.confirm(editedText)
                },
              }),
              state.structured === true
                ? h('p', { className: 'vpo-scope-hint' }, t(state.readOnly === true
                  ? 'publishStructuredReadOnly'
                  : 'publishStructuredHint'))
                : null,
              errorKey ? h('p', { className: 'vpo-publish-error', role: 'alert' }, t(errorKey)) : null,
              h('div', { className: 'vpo-publish-text-actions' },
                h('div', { className: 'vpo-publish-inline-actions' },
                  h('button', {
                    type: 'button',
                    className: 'vpo-publish-btn',
                    disabled: !canReoptimizeDirect,
                    onClick: runReoptimize,
                  }, t(reoptimizing ? 'publishReoptimizing' : 'publishReoptimizeDirect')),
                  hasOriginal
                    ? h('button', {
                      type: 'button',
                      className: 'vpo-inline-link',
                      'aria-expanded': showOriginal,
                      onClick: () => setShowOriginal(value => !value),
                    }, t('publishOriginal'))
                    : null,
                ),
                h('button', {
                  ref: sessionTriggerRef,
                  type: 'button',
                  className: 'vpo-session-chip',
                  disabled: reoptimizing || state.sessionId === undefined,
                  title: chipTitle,
                  'aria-label': chipTitle,
                  onClick: openSessionDialog,
                },
                  h('span', {
                    className: 'vpo-session-chip-dot' + (sessionProfile === undefined ? '' : ' is-configured'),
                    'aria-hidden': 'true',
                  }),
                  t('publishSessionChip'),
                ),
              ),
              hasOriginal && showOriginal && typeof state.beforeText === 'string'
                ? h('div', { className: 'vpo-original-block' },
                  h('div', { className: 'vpo-original-head' },
                    h('span', { className: 'vpo-original-label' }, t('publishBeforeTitle')),
                    h('button', {
                      type: 'button',
                      className: 'vpo-inline-link vpo-inline-link-accent',
                      onClick: () => {
                        if (typeof state.beforeText !== 'string') return
                        setEditedText(state.beforeText)
                        setShowOriginal(false)
                        setReoptNotice({ ok: true, key: 'publishRestoreDone' })
                      },
                    }, t('publishRestoreBefore')),
                  ),
                  h('p', { className: 'vpo-original-text' }, state.beforeText),
                )
                : null,
              repairNotice && reoptNotice?.key !== 'publishRestoreDone'
                ? h('p', {
                  className: repairNotice.ok ? 'vpo-publish-success' : 'vpo-publish-error',
                  role: repairNotice.ok ? 'status' : 'alert',
                }, repairNotice.text)
                : null,
              reoptimizing
                ? h('div', {
                  className: 'vpo-publish-progress',
                  role: 'progressbar',
                  'aria-label': t('publishReoptimizing'),
                })
                : null,
              reoptNotice
                ? h('p', {
                  className: reoptNotice.ok ? 'vpo-publish-success' : 'vpo-publish-error',
                  role: reoptNotice.ok ? 'status' : 'alert',
                }, t(reoptNotice.key))
                : null,
            )
            : h(React.Fragment, null,
              h('div', {
                className: 'vpo-publish-progress',
                role: 'progressbar',
                'aria-label': t('publishWorkingTitle'),
              }),
            ),
        ),
        h('div', { className: 'vpo-publish-actions' },
          state.phase === 'ready'
            ? h(React.Fragment, null,
              h('button', {
                type: 'button',
                className: 'vpo-publish-btn',
                onClick: () => publish.dismiss(editedText),
              }, t('publishLater')),
              h('button', {
                type: 'button',
                className: 'vpo-publish-btn vpo-publish-btn-primary',
                disabled: !canConfirm || reoptimizing,
                onClick: () => publish.confirm(editedText),
              }, t('publishConfirm')),
            )
            : h('button', {
              type: 'button',
              className: 'vpo-publish-btn',
              onClick: () => publish.dismiss(),
            }, t('publishHide')),
        ),
      ),
    ),
    document.body,
  )
}
