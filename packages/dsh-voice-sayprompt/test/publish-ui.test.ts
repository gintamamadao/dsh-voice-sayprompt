// @vitest-environment jsdom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { apply } from '../src/client.js'
import type { PublishController, PublishState } from '../src/publish.js'
import { saveSessionPromptProfile } from '../src/session-profiles.js'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

function loadRegistration() {
  const registered: any[] = []
  const effects: Array<() => any> = []
  const originalTranscribe = vi.fn(async () => ({ ok: true as const, value: { text: '你好' } }))
  const fakeSpeech = { transcribe: originalTranscribe }
  const fakeInput = {
    state: { getSnapshot: () => ({ draft: '你好' }) },
    setDraft: vi.fn(),
    submit: vi.fn(),
  }
  const scope: any = {
    get(name: string) { return name === 'remote:speech' ? fakeSpeech : undefined },
    remote: { speech: fakeSpeech },
    uiSession: { adapter: { current: { getSnapshot: () => ({ props: { sessionId: 's1' } }) } } },
    sessions: { scope: vi.fn(() => ({ token: 's1-scope' })) },
    conversation: { input: { for: vi.fn(() => fakeInput) } },
    slots: {
      inject(_name: string, callback: () => any) { return callback() },
      register(options: any, component: any) { registered.push({ options, component }); return () => {} },
    },
    effect(fn: () => any) { effects.push(fn); return () => {} },
  }
  const ctx: any = {
    effect(fn: () => any) { return fn() },
    locale: { register: () => () => {}, bind: () => (key: string) => `T:${key}` },
    configForms: {
      whileServed: () => () => {},
      get: () => ({ getSnapshot: () => ({ status: 'loading' }), subscribe: () => () => {}, set: async () => true }),
    },
    slots: { inject: () => () => {}, register: () => () => {} },
    inject(deps: string[], callback: (scope: any) => any) {
      expect(deps).toEqual(['remote:speech', 'sessions', 'conversation', 'uiSession', 'slots'])
      return callback(scope)
    },
  }
  apply(ctx)
  const overlay = registered.find((entry) => entry.options.name === 'shell.overlay')
  return { overlay, fakeSpeech, originalTranscribe, effects, fakeInput, scope }
}

function makeController(initial: PublishState) {
  let state = initial
  const listeners = new Set<() => void>()
  const draftListeners = new Set<(draft: string | undefined) => void>()
  const controller = {
    confirm: vi.fn(),
    dismiss: vi.fn(),
    syncDraft: vi.fn(),
    subscribeDraft(listener: (draft: string | undefined) => void) {
      draftListeners.add(listener)
      return () => { draftListeners.delete(listener) }
    },
    emitDraft(draft: string | undefined) {
      for (const listener of [...draftListeners]) listener(draft)
    },
    getSnapshot: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    set(next: PublishState) {
      state = next
      for (const listener of [...listeners]) listener()
    },
  } satisfies PublishController & { set(next: PublishState): void; emitDraft(draft: string | undefined): void }
  return controller
}

const roots: Array<{ root: ReturnType<typeof createRoot>; container: HTMLElement }> = []

async function render(component: any, props: any): Promise<HTMLElement> {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  roots.push({ root, container })
  await act(async () => {
    root.render(React.createElement(component, props))
  })
  return container
}

async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()
  })
}

function buttonByText(root: ParentNode, text: string): HTMLButtonElement | undefined {
  return Array.from(root.querySelectorAll<HTMLButtonElement>('button'))
    .find(button => button.textContent === text)
}

afterEach(async () => {
  for (const { root, container } of roots.splice(0).reverse()) {
    await act(async () => { root.unmount() })
    container.remove()
  }
  document.body.innerHTML = ''
  localStorage.clear()
})

describe('publish dialog registration', () => {
  it('wraps remote:speech, registers a shell overlay, and restores on cleanup', () => {
    const { overlay, fakeSpeech, originalTranscribe, effects } = loadRegistration()
    expect(overlay).toBeDefined()
    expect(overlay.options).toMatchObject({
      name: 'shell.overlay',
      id: 'voice-prompt-optimizer-publish',
      order: 80,
      locale: 'voice-prompt-optimizer-settings',
    })
    expect(fakeSpeech.transcribe).not.toBe(originalTranscribe)
    const { publish } = overlay.options.inject()
    expect(publish).toMatchObject({ getSnapshot: expect.any(Function), subscribe: expect.any(Function) })
    expect(publish.getSnapshot()).toEqual({ phase: 'idle', hidden: false })
    const dispose = effects[0]()
    expect(typeof dispose).toBe('function')
    dispose()
    expect(fakeSpeech.transcribe).toBe(originalTranscribe)
  })
})

describe('publish dialog UI', () => {
  it('renders the in-progress state with an indeterminate bar and a hide action', async () => {
    const { overlay } = loadRegistration()
    const controller = makeController({ phase: 'transcribing', hidden: false, sessionId: 's1' })
    await render(overlay.component, { t: (key: string) => key, publish: controller })

    const dialog = document.querySelector<HTMLDivElement>('.vpo-publish-dialog')
    expect(dialog).not.toBeNull()
    expect(dialog!.getAttribute('role')).toBe('dialog')
    expect(dialog!.getAttribute('aria-modal')).toBeNull()
    expect(document.querySelector('.vpo-publish-mask')).toBeNull()
    expect(dialog!.getAttribute('aria-label')).toBe('publishWorkingTitle')
    expect(dialog!.querySelector('.vpo-publish-title')!.textContent).toBe('publishWorkingTitle')
    expect(dialog!.querySelector('.vpo-info-btn')?.getAttribute('title')).toBe('publishWorkingHint')
    expect(dialog!.querySelector('[role="progressbar"]')).not.toBeNull()
    expect(document.activeElement).not.toBe(dialog)

    const hide = Array.from(dialog!.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === 'publishHide')
    expect(hide).toBeDefined()
    await act(async () => { hide!.click() })
    expect(controller.dismiss).toHaveBeenCalledTimes(1)
    expect(controller.confirm).not.toHaveBeenCalled()
  })

  it('renders the final text in an editable textarea and sends the edited text', async () => {
    const { overlay } = loadRegistration()
    const controller = makeController({
      phase: 'ready',
      hidden: false,
      sessionId: 's1',
      text: '帮我整理一下会议纪要。',
    })
    await render(overlay.component, { t: (key: string) => key, publish: controller })

    const dialog = document.querySelector<HTMLDivElement>('.vpo-publish-dialog')!
    expect(dialog.querySelector('.vpo-publish-title')!.textContent).toBe('publishReadyTitle')
    expect(dialog.querySelector('.vpo-info-btn')?.getAttribute('title')).toBe('publishReadyHint')
    const editor = dialog.querySelector<HTMLTextAreaElement>('textarea.vpo-publish-editor')!
    expect(editor).not.toBeNull()
    expect(editor.value).toBe('帮我整理一下会议纪要。')
    expect(editor.getAttribute('aria-label')).toBe('publishEditLabel')
    expect(dialog.querySelector('[role="progressbar"]')).toBeNull()

    const buttons = Array.from(dialog.querySelectorAll<HTMLButtonElement>('button'))
    const confirm = buttons.find((button) => button.textContent === 'publishConfirm')!
    const later = buttons.find((button) => button.textContent === 'publishLater')!
    expect(confirm).toBeDefined()
    expect(later).toBeDefined()
    expect(document.activeElement).toBe(editor)

    const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!
    await act(async () => {
      setValue.call(editor, '帮我整理会议纪要，并列出待办事项。')
      editor.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(editor.value).toBe('帮我整理会议纪要，并列出待办事项。')
    await act(async () => { confirm.click() })
    expect(controller.confirm).toHaveBeenCalledTimes(1)
    expect(controller.confirm).toHaveBeenCalledWith('帮我整理会议纪要，并列出待办事项。')

    await act(async () => {
      setValue.call(editor, '   ')
      editor.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(confirm.disabled).toBe(true)
    await act(async () => { confirm.click() })
    expect(controller.confirm).toHaveBeenCalledTimes(1)

    await act(async () => { later.click() })
    expect(controller.dismiss).toHaveBeenCalledTimes(1)
  })

  it('submits the edited text with Ctrl/Cmd+Enter from the textarea', async () => {
    const { overlay } = loadRegistration()
    const controller = makeController({ phase: 'ready', hidden: false, sessionId: 's1', text: '原文' })
    await render(overlay.component, { t: (key: string) => key, publish: controller })
    const editor = document.querySelector<HTMLTextAreaElement>('textarea.vpo-publish-editor')!
    expect(document.querySelector('.vpo-publish-mask')).toBeNull()
    expect(editor.closest('[role="dialog"]')!.getAttribute('aria-modal')).toBeNull()
    const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!
    await act(async () => {
      setValue.call(editor, '键盘发送的内容')
      editor.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => {
      editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', metaKey: true, bubbles: true }))
    })
    expect(controller.confirm).toHaveBeenCalledWith('键盘发送的内容')
  })

  it('sends with plain Enter in the editor or dialog and keeps Shift+Enter for a newline', async () => {
    const { overlay } = loadRegistration()
    const controller = makeController({ phase: 'ready', hidden: false, sessionId: 's1', text: '原文' })
    await render(overlay.component, { t: (key: string) => key, publish: controller })
    const editor = document.querySelector<HTMLTextAreaElement>('textarea.vpo-publish-editor')!
    const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!
    await act(async () => {
      setValue.call(editor, '回车发送的内容')
      editor.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => {
      editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true }))
    })
    expect(controller.confirm).not.toHaveBeenCalled()

    await act(async () => {
      editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    })
    expect(controller.confirm).toHaveBeenCalledTimes(1)
    expect(controller.confirm).toHaveBeenCalledWith('回车发送的内容')

    const dialog = document.querySelector<HTMLDivElement>('.vpo-publish-dialog')!
    await act(async () => {
      dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    })
    expect(controller.confirm).toHaveBeenCalledTimes(2)
    expect(controller.confirm).toHaveBeenLastCalledWith('回车发送的内容')
  })

  it('syncs the edited text when choosing Not now or pressing Escape, without sending', async () => {
    const { overlay } = loadRegistration()
    const controller = makeController({ phase: 'ready', hidden: false, sessionId: 's1', text: '原文' })
    const api = {
      reoptimize: vi.fn(),
    }
    await render(overlay.component, { t: (key: string) => key, publish: controller, contextsApi: api })
    await flush()
    const editor = document.querySelector<HTMLTextAreaElement>('textarea.vpo-publish-editor')!
    const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!
    await act(async () => {
      setValue.call(editor, '编辑后的内容')
      editor.dispatchEvent(new Event('input', { bubbles: true }))
    })
    const later = Array.from(document.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === 'publishLater')!
    await act(async () => { later.click() })
    expect(controller.dismiss).toHaveBeenCalledWith('编辑后的内容')
    expect(controller.confirm).not.toHaveBeenCalled()

    await act(async () => {
      editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(controller.dismiss).toHaveBeenLastCalledWith('编辑后的内容')
  })

  it('the official composer/input remains interactive: non-modal root and no Tab trap', async () => {
    const { overlay } = loadRegistration()
    const controller = makeController({ phase: 'ready', hidden: false, sessionId: 's1', text: '原文' })
    await render(overlay.component, { t: (key: string) => key, publish: controller })
    const root = document.querySelector<HTMLDivElement>('.vpo-publish-root')!
    expect(root).not.toBeNull()
    const style = document.querySelector('style')!.textContent ?? ''
    expect(style).toContain('.vpo-publish-root { position: fixed; inset: 0; z-index: 1000; pointer-events: none; }')
    expect(style).toContain('pointer-events: auto;')
    expect(style).not.toContain('.vpo-publish-mask')

    const confirm = Array.from(document.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === 'publishConfirm')!
    confirm.focus()
    await act(async () => {
      confirm.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }))
    })
    expect(document.activeElement).toBe(confirm)

    const outside = document.createElement('input')
    document.body.appendChild(outside)
    await act(async () => {
      outside.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(controller.dismiss).not.toHaveBeenCalled()
    const dialog = document.querySelector<HTMLDivElement>('.vpo-publish-dialog')!
    await act(async () => {
      dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(controller.dismiss).toHaveBeenCalledTimes(1)
  })

  it('writes the edited text back to the composer draft when the editor loses focus', async () => {
    const { overlay } = loadRegistration()
    const controller = makeController({ phase: 'ready', hidden: false, sessionId: 's1', text: '原文' })
    await render(overlay.component, { t: (key: string) => key, publish: controller })
    const editor = document.querySelector<HTMLTextAreaElement>('textarea.vpo-publish-editor')!
    const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!
    await act(async () => {
      setValue.call(editor, '失焦同步的内容')
      editor.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => {
      editor.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
    })
    expect(controller.syncDraft).toHaveBeenCalledWith('失焦同步的内容')
    expect(controller.confirm).not.toHaveBeenCalled()
  })

  it('keeps the action buttons in a fixed footer outside the scrollable body', async () => {
    const { overlay } = loadRegistration()
    const controller = makeController({ phase: 'ready', hidden: false, sessionId: 's1', text: '原文', fullDraft: true })
    const api = {
      reoptimize: vi.fn(),
    }
    await render(overlay.component, { t: (key: string) => key, publish: controller, contextsApi: api })
    await flush()
    const dialog = document.querySelector<HTMLDivElement>('.vpo-publish-dialog')!
    const body = dialog.querySelector<HTMLDivElement>('.vpo-publish-body')!
    const actions = dialog.querySelector<HTMLDivElement>('.vpo-publish-actions')!
    expect(body).not.toBeNull()
    expect(actions).not.toBeNull()
    expect(body.contains(actions)).toBe(false)
    expect(actions.parentElement).toBe(dialog)
    expect(body.contains(dialog.querySelector('textarea.vpo-publish-editor'))).toBe(true)
    const chip = dialog.querySelector<HTMLButtonElement>('.vpo-session-chip')!
    expect(chip).not.toBeNull()
    expect(chip.textContent).toBe('publishSessionChip')
    expect(dialog.querySelector('.vpo-publish-learn')).toBeNull()
    expect(dialog.querySelector('.vpo-publish-details')).toBeNull()
    expect(dialog.querySelector('.vpo-publish-text-actions')!.contains(chip)).toBe(true)
    const confirm = Array.from(actions.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === 'publishConfirm')
    const later = Array.from(actions.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === 'publishLater')
    expect(confirm).toBeDefined()
    expect(later).toBeDefined()

    const style = document.querySelector('style')!.textContent ?? ''
    expect(style).toContain('.vpo-publish-dialog { position: absolute; top: 64px; right: 16px; z-index: 1; display: flex; flex-direction: column;')
    expect(style).toContain('overflow: hidden;')
    expect(style).toContain('.vpo-publish-body { display: flex; flex-direction: column; gap: 12px; min-height: 0; flex: 0 1 auto; overflow-y: auto;')
    expect(style).toContain('.vpo-publish-actions { display: flex; flex: none; justify-content: flex-end;')
    expect(style).toContain('.vpo-publish-inline-actions { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-start; gap: 8px;')
    expect(style).not.toContain('.vpo-publish-context-list')
    expect(style).not.toContain('.vpo-publish-learn')
    expect(style).not.toContain('.vpo-publish-details')
    expect(style).toContain('min-height: 96px; max-height: 200px;')
  })

  it('keeps the hide action in the fixed footer while transcribing', async () => {
    const { overlay } = loadRegistration()
    const controller = makeController({ phase: 'transcribing', hidden: false, sessionId: 's1' })
    await render(overlay.component, { t: (key: string) => key, publish: controller })
    const dialog = document.querySelector<HTMLDivElement>('.vpo-publish-dialog')!
    const body = dialog.querySelector<HTMLDivElement>('.vpo-publish-body')!
    const actions = dialog.querySelector<HTMLDivElement>('.vpo-publish-actions')!
    expect(actions.parentElement).toBe(dialog)
    expect(body.contains(actions)).toBe(false)
    expect(body.querySelector('[role="progressbar"]')).not.toBeNull()
    expect(actions.textContent).toContain('publishHide')
  })

  it('anchors the panel above the official composer card and follows its height', async () => {
    const { overlay } = loadRegistration()
    const composer = document.createElement('div')
    composer.setAttribute('data-composer-card', '')
    composer.setAttribute('data-composer-session', 's1')
    document.body.appendChild(composer)
    let top = 620
    composer.getBoundingClientRect = () => ({
      x: 300, y: top, top, left: 300, right: 900, bottom: top + 120,
      width: 600, height: 120, toJSON: () => ({}),
    }) as DOMRect
    const controller = makeController({ phase: 'ready', hidden: false, sessionId: 's1', text: '原文', fullDraft: true })
    await render(overlay.component, { t: (key: string) => key, publish: controller })
    const dialog = document.querySelector<HTMLDivElement>('.vpo-publish-dialog')!
    const viewport = window.innerHeight
    expect(dialog.style.top).toBe('auto')
    expect(dialog.style.bottom).toBe(`${viewport - 620 + 12}px`)
    expect(dialog.style.maxHeight).toBe(`${620 - 12 - 64}px`)

    top = 500
    await act(async () => { window.dispatchEvent(new Event('resize')) })
    expect(dialog.style.bottom).toBe(`${viewport - 500 + 12}px`)
    expect(dialog.style.maxHeight).toBe(`${500 - 12 - 64}px`)

    top = 200
    await act(async () => { window.dispatchEvent(new Event('resize')) })
    expect(dialog.style.bottom).toBe(`${viewport - 200 + 12}px`)
    expect(dialog.style.maxHeight).toBe(`${200 - 12 - 16}px`)

    composer.remove()
    await act(async () => { window.dispatchEvent(new Event('resize')) })
    expect(dialog.style.bottom).toBe('')
    expect(dialog.style.maxHeight).toBe('')
    expect(dialog.style.top).toBe('')
  })

  it('reflects official composer draft changes unless the editor is focused', async () => {
    const { overlay } = loadRegistration()
    const controller = makeController({ phase: 'ready', hidden: false, sessionId: 's1', text: '原文', fullDraft: true })
    await render(overlay.component, { t: (key: string) => key, publish: controller })
    const editor = document.querySelector<HTMLTextAreaElement>('textarea.vpo-publish-editor')!
    expect(document.activeElement).toBe(editor)
    await act(async () => { controller.emitDraft('浮层聚焦时的外部变化') })
    expect(editor.value).toBe('原文')
    await act(async () => { editor.blur() })
    expect(controller.syncDraft).toHaveBeenCalledWith('原文')
    await act(async () => { controller.emitDraft('官方输入框的新草稿') })
    expect(editor.value).toBe('官方输入框的新草稿')
  })

  it('leaves the transcript-only fallback unchanged when the official draft gains other text', async () => {
    const { overlay } = loadRegistration()
    const controller = makeController({ phase: 'ready', hidden: false, sessionId: 's1', text: '优化后的文本' })
    await render(overlay.component, { t: (key: string) => key, publish: controller })
    const editor = document.querySelector<HTMLTextAreaElement>('textarea.vpo-publish-editor')!
    await act(async () => { editor.blur() })
    await act(async () => { controller.emitDraft('前缀：优化后的文本（完）') })
    expect(editor.value).toBe('优化后的文本')
  })

  it('dismisses the overlay when the official composer draft becomes empty', async () => {
    const { overlay } = loadRegistration()
    const controller = makeController({ phase: 'ready', hidden: false, sessionId: 's1', text: '原文' })
    await render(overlay.component, { t: (key: string) => key, publish: controller })
    const editor = document.querySelector<HTMLTextAreaElement>('textarea.vpo-publish-editor')!
    await act(async () => { editor.blur() })
    await act(async () => { controller.emitDraft('') })
    expect(controller.dismiss).toHaveBeenCalled()
  })

  it('shows action errors as localized alert text', async () => {
    const { overlay } = loadRegistration()
    const controller = makeController({
      phase: 'ready', hidden: false, sessionId: 's1', text: '文本', error: 'session-changed',
    })
    await render(overlay.component, { t: (key: string) => key, publish: controller })
    const alert = document.querySelector('[role="alert"]')
    expect(alert).not.toBeNull()
    expect(alert!.textContent).toBe('publishErrorSessionChanged')

    await act(async () => {
      controller.set({ phase: 'ready', hidden: false, sessionId: 's1', text: '文本', error: 'send-failed' })
    })
    expect(document.querySelector('[role="alert"]')!.textContent).toBe('publishErrorSendFailed')
  })

  it('renders nothing while idle or hidden and dismisses on Escape', async () => {
    const { overlay } = loadRegistration()
    const controller = makeController({ phase: 'idle', hidden: false })
    await render(overlay.component, { t: (key: string) => key, publish: controller })
    expect(document.querySelector('.vpo-publish-root')).toBeNull()

    await act(async () => {
      controller.set({ phase: 'transcribing', hidden: false, sessionId: 's1' })
    })
    expect(document.querySelector('.vpo-publish-root')).not.toBeNull()
    await act(async () => {
      document.querySelector('.vpo-publish-dialog')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(controller.dismiss).toHaveBeenCalledTimes(1)

    await act(async () => {
      controller.set({ phase: 'ready', hidden: true, text: '文本' })
    })
    expect(document.querySelector('.vpo-publish-root')).toBeNull()
  })

  it('re-optimizes the entire current text directly', async () => {
    const { overlay } = loadRegistration()
    const controller = makeController({
      phase: 'ready', hidden: false, sessionId: 's1', text: '原有草稿加上语音转写',
    })
    const api = {
      reoptimize: vi.fn(async (_request: {
        text: string
      }) => ({
        ok: true as const,
        text: '整体优化后的完整文本',
      })),
    }
    await render(overlay.component, { t: (key: string) => key, publish: controller, contextsApi: api })
    await flush()
    const direct = Array.from(document.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === 'publishReoptimizeDirect')!
    expect(direct).toBeDefined()
    expect(direct.disabled).toBe(false)
    await act(async () => { direct.click() })
    await flush()
    expect(api.reoptimize).toHaveBeenCalledTimes(1)
    expect(api.reoptimize.mock.calls[0][0]).toEqual({
      text: '原有草稿加上语音转写',
    })
    const editor = document.querySelector<HTMLTextAreaElement>('textarea.vpo-publish-editor')!
    expect(editor.value).toBe('整体优化后的完整文本')
    expect(document.body.textContent).toContain('publishReoptimizeDone')
    expect(controller.confirm).not.toHaveBeenCalled()
  })

  it('keeps the current text and shows a localized error when re-optimization fails', async () => {
    const { overlay } = loadRegistration()
    const controller = makeController({
      phase: 'ready', hidden: false, sessionId: 's1', text: '原文内容',
    })
    const api = {
      reoptimize: vi.fn(async () => ({ ok: false as const, code: 'timeout' as const })),
    }
    await render(overlay.component, { t: (key: string) => key, publish: controller, contextsApi: api })
    await flush()
    const reoptimizeButton = Array.from(document.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === 'publishReoptimizeDirect')!
    await act(async () => { reoptimizeButton.click() })
    await flush()
    const editor = document.querySelector<HTMLTextAreaElement>('textarea.vpo-publish-editor')!
    expect(editor.value).toBe('原文内容')
    expect(document.body.textContent).toContain('reoptErrorTimeout')
    const confirm = Array.from(document.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === 'publishConfirm')!
    expect(confirm.disabled).toBe(false)
    expect(controller.confirm).not.toHaveBeenCalled()
  })

  it('opens the session notes dialog from the chip, shows saved tabs, and closes without dismissing the panel', async () => {
    const { overlay } = loadRegistration()
    expect(saveSessionPromptProfile({
      sessionId: 's1',
      updatedAt: '2026-12-29T16:00:00.000Z',
      summary: '之前整理的结果',
      outline: '已保存的会话提纲：确认旋涂方案',
      terms: ['旋涂', 'SayPrompt'],
      prompt: '已保存的当前会话专用 Prompt',
    })).toBe(true)
    const controller = makeController({ phase: 'ready', hidden: false, sessionId: 's1', text: '原文', fullDraft: true })
    const api = {
      reoptimize: vi.fn(),
      sessionPrompt: vi.fn(),
      syncSessionContext: vi.fn(),
      learn: vi.fn(),
    }
    await render(overlay.component, { t: (key: string) => key, publish: controller, contextsApi: api })
    await flush()

    const main = document.querySelector<HTMLDivElement>('.vpo-publish-dialog')!
    expect(main.textContent).not.toContain('publishLearnTitle')
    expect(main.querySelector('.vpo-publish-learn')).toBeNull()
    const chip = main.querySelector<HTMLButtonElement>('.vpo-session-chip')!
    expect(chip).not.toBeNull()
    expect(chip.textContent).toBe('publishSessionChip')
    expect(chip.getAttribute('title')).toBe('publishSessionChipConfigured')
    expect(chip.querySelector('.vpo-session-chip-dot')!.classList.contains('is-configured')).toBe(true)

    await act(async () => { chip.click() })
    await flush()
    const dialog = document.querySelector<HTMLDivElement>('.vpo-session-dialog')!
    expect(dialog).not.toBeNull()
    expect(document.querySelector('.vpo-publish-dialog')).toBeNull()
    expect(dialog.getAttribute('aria-label')).toBe('publishSessionDialogTitle')
    expect(dialog.textContent).toContain('publishSessionEyebrow')
    expect(dialog.textContent).toContain('publishSessionBadgeConfigured')
    expect(dialog.querySelector('.vpo-publish-summary')!.textContent).toContain('之前整理的结果')
    expect(dialog.querySelector('.vpo-session-tab.active')!.textContent).toBe('publishSessionTabOutline')
    expect(dialog.querySelector('.vpo-session-panel')!.textContent).toContain('已保存的会话提纲：确认旋涂方案')

    const tabButton = (text: string): HTMLButtonElement =>
      Array.from(dialog.querySelectorAll<HTMLButtonElement>('.vpo-session-tab'))
        .find(button => button.textContent === text)!
    await act(async () => { tabButton('publishSessionTabTerms').click() })
    expect(dialog.querySelector('.vpo-session-panel')!.textContent).toContain('旋涂')
    expect(dialog.querySelector('.vpo-session-panel')!.textContent).toContain('SayPrompt')
    await act(async () => { tabButton('publishSessionTabPrompt').click() })
    expect(dialog.querySelector('.vpo-session-panel')!.textContent).toContain('已保存的当前会话专用 Prompt')

    const footerButtons = Array.from(dialog.querySelectorAll<HTMLButtonElement>('.vpo-session-foot-actions button'))
    expect(footerButtons.map(button => button.textContent)).toEqual(['publishSessionRegenerate', 'publishSessionApply'])
    expect(footerButtons[1].disabled).toBe(false)
    expect(dialog.querySelector('.vpo-session-foot')!.textContent).toContain('publishSessionDialogHint')

    await act(async () => { buttonByText(dialog, 'publishSessionClose')!.click() })
    await flush()
    expect(document.querySelector('.vpo-session-dialog')).toBeNull()
    expect(document.querySelector('.vpo-publish-dialog')).not.toBeNull()
    expect(document.activeElement).toBe(document.querySelector('.vpo-session-chip'))
    expect(controller.dismiss).not.toHaveBeenCalled()
  })

  it('organizes the current session inside the dialog, previews tabs, applies and syncs, then uses it for re-optimization', async () => {
    const { overlay } = loadRegistration()
    const controller = makeController({ phase: 'ready', hidden: false, sessionId: 's1', text: '原文', fullDraft: true })
    const api = {
      reoptimize: vi.fn(async () => ({ ok: true as const, text: '重新优化后的文本' })),
      sessionPrompt: vi.fn(async () => ({
        ok: true as const,
        summary: '会话围绕旋涂方案展开',
        outline: '1. 目标\n2. 待办',
        terms: ['旋涂', 'SayPrompt'],
        prompt: '当前会话专用提示',
      })),
      syncSessionContext: vi.fn(async () => ({ ok: true as const })),
      learn: vi.fn(),
    }
    await render(overlay.component, { t: (key: string) => key, publish: controller, contextsApi: api })
    await flush()

    const chip = document.querySelector<HTMLButtonElement>('.vpo-session-chip')!
    expect(chip.getAttribute('title')).toBe('publishSessionChipMissing')
    expect(chip.querySelector('.vpo-session-chip-dot')!.classList.contains('is-configured')).toBe(false)
    await act(async () => { chip.click() })
    await flush()
    let dialog = document.querySelector<HTMLDivElement>('.vpo-session-dialog')!
    expect(dialog).not.toBeNull()
    expect(dialog.querySelector('.vpo-session-empty')!.textContent).toBe('publishSessionEmpty')
    expect(buttonByText(dialog, 'publishSessionApply')!.disabled).toBe(true)
    expect(api.sessionPrompt).not.toHaveBeenCalled()

    await act(async () => { buttonByText(dialog, 'publishSessionAction')!.click() })
    await flush()
    dialog = document.querySelector<HTMLDivElement>('.vpo-session-dialog')!
    expect(api.sessionPrompt).toHaveBeenCalledWith({ sessionId: 's1' }, expect.any(AbortSignal))
    expect(dialog.querySelector('.vpo-session-preview-note')!.textContent).toBe('publishSessionPreviewNote')
    expect(dialog.querySelector('.vpo-publish-summary')!.textContent).toContain('会话围绕旋涂方案展开')
    expect(dialog.querySelector('.vpo-session-panel')!.textContent).toContain('1. 目标')
    expect(dialog.querySelector('.vpo-session-badge')!.textContent).toBe('publishSessionBadgeMissing')

    const tabButton = (text: string): HTMLButtonElement =>
      Array.from(dialog.querySelectorAll<HTMLButtonElement>('.vpo-session-tab'))
        .find(button => button.textContent === text)!
    await act(async () => { tabButton('publishSessionTabTerms').click() })
    expect(dialog.querySelector('.vpo-session-panel')!.textContent).toContain('旋涂')
    expect(dialog.querySelector('.vpo-session-panel')!.textContent).toContain('SayPrompt')
    await act(async () => { tabButton('publishSessionTabPrompt').click() })
    expect(dialog.querySelector('.vpo-session-panel')!.textContent).toContain('当前会话专用提示')
    expect(localStorage.getItem('voice-prompt-optimizer:session-prompts:v1')).toBeNull()

    await act(async () => { buttonByText(dialog, 'publishSessionApply')!.click() })
    await flush()
    dialog = document.querySelector<HTMLDivElement>('.vpo-session-dialog')!
    expect(api.syncSessionContext).toHaveBeenCalledWith({
      sessionId: 's1',
      context: {
        prompt: '当前会话专用提示',
        outline: '1. 目标\n2. 待办',
        terms: ['旋涂', 'SayPrompt'],
      },
    })
    expect(localStorage.getItem('voice-prompt-optimizer:session-prompts:v1')).toContain('当前会话专用提示')
    expect(dialog.textContent).toContain('publishSessionApplied')
    expect(dialog.querySelector('.vpo-session-preview-note')).toBeNull()
    expect(dialog.querySelector('.vpo-session-badge')!.textContent).toBe('publishSessionBadgeConfigured')
    expect(buttonByText(dialog, 'publishSessionRegenerate')).toBeDefined()

    await act(async () => { buttonByText(dialog, 'publishSessionClose')!.click() })
    await flush()
    const main = document.querySelector<HTMLDivElement>('.vpo-publish-dialog')!
    const mainChip = main.querySelector<HTMLButtonElement>('.vpo-session-chip')!
    expect(mainChip.getAttribute('title')).toBe('publishSessionChipConfigured')
    expect(mainChip.querySelector('.vpo-session-chip-dot')!.classList.contains('is-configured')).toBe(true)

    await act(async () => { buttonByText(main, 'publishReoptimizeDirect')!.click() })
    await flush()
    expect(api.reoptimize).toHaveBeenCalledWith({
      text: '原文',
      sessionPrompt: {
        prompt: '当前会话专用提示',
        outline: '1. 目标\n2. 待办',
        terms: ['旋涂', 'SayPrompt'],
      },
    }, expect.any(AbortSignal))
  })

  it('closes the session dialog with Escape before dismissing the completion panel', async () => {
    const { overlay } = loadRegistration()
    const controller = makeController({ phase: 'ready', hidden: false, sessionId: 's1', text: '原文', fullDraft: true })
    const api = {
      reoptimize: vi.fn(),
      sessionPrompt: vi.fn(),
      syncSessionContext: vi.fn(),
    }
    await render(overlay.component, { t: (key: string) => key, publish: controller, contextsApi: api })
    await flush()
    await act(async () => {
      document.querySelector<HTMLButtonElement>('.vpo-session-chip')!.click()
    })
    await flush()
    const sessionDialog = document.querySelector<HTMLDivElement>('.vpo-session-dialog')!
    expect(document.activeElement).toBe(sessionDialog)
    await act(async () => {
      sessionDialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    await flush()
    expect(document.querySelector('.vpo-session-dialog')).toBeNull()
    expect(document.querySelector('.vpo-publish-dialog')).not.toBeNull()
    expect(controller.dismiss).not.toHaveBeenCalled()

    await act(async () => {
      document.querySelector<HTMLDivElement>('.vpo-publish-dialog')!
        .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(controller.dismiss).toHaveBeenCalledTimes(1)
  })

  it('shows a localized error when organizing the current session fails', async () => {
    const { overlay } = loadRegistration()
    const controller = makeController({ phase: 'ready', hidden: false, sessionId: 's1', text: '原文', fullDraft: true })
    const api = {
      reoptimize: vi.fn(),
      sessionPrompt: vi.fn(async () => ({ ok: false as const, code: 'no-route' as const })),
      syncSessionContext: vi.fn(),
    }
    await render(overlay.component, { t: (key: string) => key, publish: controller, contextsApi: api })
    await flush()
    await act(async () => {
      document.querySelector<HTMLButtonElement>('.vpo-session-chip')!.click()
    })
    await flush()
    let dialog = document.querySelector<HTMLDivElement>('.vpo-session-dialog')!
    await act(async () => { buttonByText(dialog, 'publishSessionAction')!.click() })
    await flush()
    dialog = document.querySelector<HTMLDivElement>('.vpo-session-dialog')!
    expect(dialog.textContent).toContain('publishLearnFailedNoRoute')
    expect(dialog.querySelector('.vpo-session-empty')).not.toBeNull()
    expect(buttonByText(dialog, 'publishSessionApply')!.disabled).toBe(true)
    expect(api.syncSessionContext).not.toHaveBeenCalled()
  })

  it('disables the session chip when there is no active session', async () => {
    const { overlay } = loadRegistration()
    const controller = makeController({ phase: 'ready', hidden: false, text: '原文', fullDraft: true })
    await render(overlay.component, { t: (key: string) => key, publish: controller, contextsApi: { reoptimize: vi.fn() } })
    await flush()
    const chip = document.querySelector<HTMLButtonElement>('.vpo-session-chip')!
    expect(chip.disabled).toBe(true)
    expect(chip.getAttribute('title')).toBe('publishSessionUnavailable')
  })

  it('cancels an in-flight session organization when the dialog is closed', async () => {
    const { overlay } = loadRegistration()
    const controller = makeController({ phase: 'ready', hidden: false, sessionId: 's1', text: '原文', fullDraft: true })
    let received: AbortSignal | undefined
    const api = {
      reoptimize: vi.fn(),
      sessionPrompt: vi.fn((_request: unknown, signal?: AbortSignal) => new Promise((_resolve, reject) => {
        received = signal
        signal?.addEventListener('abort', () => reject(new Error('aborted')))
      })),
      syncSessionContext: vi.fn(),
    }
    await render(overlay.component, { t: (key: string) => key, publish: controller, contextsApi: api })
    await flush()
    await act(async () => {
      document.querySelector<HTMLButtonElement>('.vpo-session-chip')!.click()
    })
    await flush()
    await act(async () => { buttonByText(document, 'publishSessionAction')!.click() })
    await flush()
    expect(received).toBeDefined()
    const dialog = document.querySelector<HTMLDivElement>('.vpo-session-dialog')!
    expect(dialog.querySelector('[role="progressbar"]')).not.toBeNull()
    await act(async () => { buttonByText(dialog, 'publishSessionClose')!.click() })
    await flush()
    expect(received!.aborted).toBe(true)
    expect(document.querySelector('.vpo-session-dialog')).toBeNull()
    expect(document.querySelector('.vpo-publish-dialog')).not.toBeNull()
    expect(controller.dismiss).not.toHaveBeenCalled()
  })

  it('expands the pre-optimization text on demand and restores it without sending', async () => {
    const { overlay } = loadRegistration()
    const controller = makeController({
      phase: 'ready',
      hidden: false,
      sessionId: 's1',
      text: '优化后的文本',
      beforeText: '优化前的文本',
      fullDraft: true,
    })
    await render(overlay.component, { t: (key: string) => key, publish: controller })
    const dialog = document.querySelector<HTMLDivElement>('.vpo-publish-dialog')!
    expect(dialog.querySelector('.vpo-original-block')).toBeNull()
    const original = buttonByText(dialog, 'publishOriginal')!
    expect(original).toBeDefined()
    expect(original.getAttribute('aria-expanded')).toBe('false')

    await act(async () => { original.click() })
    const block = dialog.querySelector<HTMLDivElement>('.vpo-original-block')!
    expect(block).not.toBeNull()
    expect(block.textContent).toContain('publishBeforeTitle')
    expect(block.textContent).toContain('优化前的文本')
    expect(original.getAttribute('aria-expanded')).toBe('true')

    const restore = buttonByText(block, 'publishRestoreBefore')!
    await act(async () => { restore.click() })
    const editor = dialog.querySelector<HTMLTextAreaElement>('textarea.vpo-publish-editor')!
    expect(editor.value).toBe('优化前的文本')
    expect(dialog.querySelector('.vpo-original-block')).toBeNull()
    expect(dialog.textContent).toContain('publishRestoreDone')
    expect(controller.confirm).not.toHaveBeenCalled()
  })

  it('shows repair success and fallback notices with the restored token count', async () => {
    const { overlay } = loadRegistration()
    const controller = makeController({
      phase: 'ready',
      hidden: false,
      sessionId: 's1',
      text: '优化后的文本',
      repaired: 2,
    })
    const t = (key: string): string => key === 'publishRepaired'
      ? '已自动补回 {count} 处关键信息。'
      : key === 'publishMissing'
        ? '仍有 {count} 处关键信息缺失，已保留优化前文本。'
        : key
    await render(overlay.component, { t, publish: controller })
    expect(document.querySelector('.vpo-publish-success')!.textContent).toBe('已自动补回 2 处关键信息。')
    expect(document.querySelector('[role="alert"]')).toBeNull()

    await act(async () => {
      controller.set({ phase: 'ready', hidden: false, sessionId: 's1', text: '优化前文本', missing: 1 })
    })
    const alert = document.querySelector('[role="alert"]')!
    expect(alert.textContent).toBe('仍有 1 处关键信息缺失，已保留优化前文本。')
    expect(document.querySelector('.vpo-publish-success')).toBeNull()
  })

  it('shows a quiet scope hint for structured drafts and disables editing in read-only fallback', async () => {
    const { overlay } = loadRegistration()
    const controller = makeController({
      phase: 'ready',
      hidden: false,
      sessionId: 's1',
      text: '优化后的文本',
      structured: true,
    })
    await render(overlay.component, { t: (key: string) => key, publish: controller })
    const dialog = document.querySelector<HTMLDivElement>('.vpo-publish-dialog')!
    expect(dialog.querySelector('.vpo-scope-hint')!.textContent).toBe('publishStructuredHint')
    const editor = dialog.querySelector<HTMLTextAreaElement>('textarea.vpo-publish-editor')!
    expect(editor.disabled).toBe(false)
    expect(buttonByText(dialog, 'publishReoptimizeDirect')!.disabled).toBe(false)

    await act(async () => {
      controller.set({
        phase: 'ready',
        hidden: false,
        sessionId: 's1',
        text: '优化后的文本',
        structured: true,
        readOnly: true,
        beforeText: '优化前的文本',
      })
    })
    const readOnlyEditor = document.querySelector<HTMLTextAreaElement>('textarea.vpo-publish-editor')!
    expect(readOnlyEditor.disabled).toBe(true)
    expect(readOnlyEditor.readOnly).toBe(true)
    expect(document.querySelector('.vpo-scope-hint')!.textContent).toBe('publishStructuredReadOnly')
    expect(buttonByText(document, 'publishReoptimizeDirect')!.disabled).toBe(true)
    expect(buttonByText(document, 'publishOriginal')).toBeUndefined()
  })

  it('maps a changed draft to its own localized action error', async () => {
    const { overlay } = loadRegistration()
    const controller = makeController({
      phase: 'ready',
      hidden: false,
      sessionId: 's1',
      text: '文本',
      error: 'draft-changed',
    })
    await render(overlay.component, { t: (key: string) => key, publish: controller })
    expect(document.querySelector('[role="alert"]')!.textContent).toBe('publishErrorDraftChanged')
  })

})
