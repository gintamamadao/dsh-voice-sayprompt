// @vitest-environment jsdom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { apply } from '../src/client.js'
import type { PublishController, PublishState } from '../src/publish.js'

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
  const controller = {
    confirm: vi.fn(),
    dismiss: vi.fn(),
    getSnapshot: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    set(next: PublishState) {
      state = next
      for (const listener of [...listeners]) listener()
    },
  } satisfies PublishController & { set(next: PublishState): void }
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

afterEach(async () => {
  for (const { root, container } of roots.splice(0).reverse()) {
    await act(async () => { root.unmount() })
    container.remove()
  }
  document.body.innerHTML = ''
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
    expect(dialog!.getAttribute('aria-modal')).toBe('true')
    expect(dialog!.getAttribute('aria-label')).toBe('publishWorkingTitle')
    expect(dialog!.querySelector('.vpo-publish-title')!.textContent).toBe('publishWorkingTitle')
    expect(dialog!.textContent).toContain('publishWorkingHint')
    expect(dialog!.querySelector('[role="progressbar"]')).not.toBeNull()
    expect(document.activeElement).toBe(dialog)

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
    expect(dialog.textContent).toContain('publishReadyHint')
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
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(controller.dismiss).toHaveBeenCalledTimes(1)

    await act(async () => {
      controller.set({ phase: 'ready', hidden: true, text: '文本' })
    })
    expect(document.querySelector('.vpo-publish-root')).toBeNull()
  })
})
