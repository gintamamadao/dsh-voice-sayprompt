// @vitest-environment jsdom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { apply, inject } from '../src/client.js'
import { SAMPLE_STORAGE_KEY } from '../src/samples.js'
import { addVoiceSample, markVoiceSamplesFinal } from '../src/records.js'
import {
  SAMPLE_GLOSSARY_CACHE_KEY,
  SESSION_GLOSSARY_CACHE_KEY,
  loadSampleGlossaryMemory,
  loadSessionGlossaryCache,
} from '../src/analysis-cache.js'
import { DEBUG_LOG_STORAGE_KEY, recordDebugPayload } from '../src/debug-log.js'
import { SESSION_PROMPTS_STORAGE_KEY } from '../src/session-profiles.js'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const BASE_VALUE = {
  enabled: true,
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
}

function setup() {
  const registrations: any[] = []
  const dictionaries: any[] = []
  let namespace = ''
  const form = {
    getSnapshot: () => ({ status: 'ready', value: BASE_VALUE, writable: true, revision: 1 }),
    subscribe: () => () => {},
    set: async () => true,
  }
  const ctx: any = {
    effect(fn: () => any) { return fn() },
    locale: {
      register(ns: string, dict: any) {
        dictionaries.push({ ns, dict })
        return () => {}
      },
      bind: (ns: string) => (key: string) => `T:${key}`,
    },
    configForms: {
      whileServed(_names: string[], callback: (served: Set<string>) => any) {
        return callback(new Set(['voice-prompt-optimizer']))
      },
      get(ns: string) {
        namespace = ns
        return form
      },
    },
    slots: {
      inject(_name: string, callback: () => any) { return callback() },
      register(options: any, component: any) {
        registrations.push({ options, component })
        return () => {}
      },
    },
  }
  apply(ctx)
  return { ctx, registrations, dictionaries, getNamespace: () => namespace }
}

function makeForm(initial: any, writable = true) {
  let snapshot = { status: 'ready', value: initial, writable, revision: 7 }
  const listeners = new Set<() => void>()
  const calls: Array<[string, unknown]> = []
  const form = {
    calls,
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    async set(field: string, next: unknown) {
      calls.push([field, next])
      return true
    },
    update(next: typeof snapshot) {
      snapshot = next
      for (const listener of [...listeners]) listener()
    },
  }
  return form
}

const roots: Array<{ root: ReturnType<typeof createRoot>; container: HTMLElement }> = []

async function render(props: any): Promise<HTMLElement> {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  roots.push({ root, container })
  await act(async () => {
    root.render(React.createElement(requireComponent(), props))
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

let componentForTest: any

function requireComponent(): any {
  if (!componentForTest) throw new Error('settings component was not registered')
  return componentForTest
}

function buttonByText(container: ParentNode, text: string): HTMLButtonElement | undefined {
  return Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
    .find(button => button.textContent === text)
}

function setControlValue(control: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const prototype = control instanceof HTMLTextAreaElement
    ? HTMLTextAreaElement.prototype
    : HTMLInputElement.prototype
  const setter = Object.getOwnPropertyDescriptor(prototype, 'value')!.set!
  setter.call(control, value)
  control.dispatchEvent(new Event('input', { bubbles: true }))
}

async function openGlobal(container: HTMLElement): Promise<void> {
  const tab = container.querySelector<HTMLButtonElement>('#vpo-settings-tab-global')!
  await act(async () => { tab.click() })
}

async function openGlobalPane(container: HTMLElement, pane: 'prompt' | 'terms' | 'samples' | 'debug'): Promise<void> {
  await openGlobal(container)
  const tab = container.querySelector<HTMLButtonElement>(`#vpo-global-tab-${pane}`)!
  await act(async () => { tab.click() })
}

afterEach(async () => {
  for (const { root, container } of roots.splice(0).reverse()) {
    await act(async () => { root.unmount() })
    container.remove()
  }
  componentForTest = undefined
  localStorage.clear()
})

describe('voice optimizer settings registration', () => {
  it('registers the dictionary and settings section', () => {
    const { registrations, dictionaries, getNamespace } = setup()
    expect(inject).toEqual(['slots', 'locale', 'configForms'])
    expect(dictionaries).toHaveLength(1)
    expect(dictionaries[0].ns).toBe('voice-prompt-optimizer-settings')
    expect(dictionaries[0].dict.zh.title).toBe('SayPrompt 设置')
    expect(dictionaries[0].dict.en.title).toBe('SayPrompt settings')
    expect(getNamespace()).toBe('voice-prompt-optimizer')
    expect(registrations).toHaveLength(1)
    expect(registrations[0].options).toMatchObject({
      name: 'settings.section',
      id: 'voice-prompt-optimizer',
      order: 60,
      locale: 'voice-prompt-optimizer-settings',
    })
    expect(registrations[0].options.label()).toBe('T:title')
    expect(registrations[0].options.inject()).toEqual({
      form: expect.any(Object),
      contextsApi: expect.any(Object),
    })
  })
})

describe('debug log and local data controls', () => {
  it('renders the debug tab, commits the switch, shows stages and clears records', async () => {
    const { registrations } = setup()
    componentForTest = registrations[0].component
    recordDebugPayload({
      traceId: 'trace-ui',
      at: '2026-12-31T10:00:00.000Z',
      stages: [
        { name: 'recognize', ok: true, ms: 12, detail: 'provider=deepseek-asr, chars=5' },
        { name: 'optimize', ok: false, code: 'timeout', ms: 20000, detail: 'style=prompt' },
      ],
    }, 'session-abcdef123')
    const form = makeForm({ ...BASE_VALUE, debugLog: true })
    const container = await render({ t: (key: string) => key, form })
    await flush()
    await openGlobalPane(container, 'debug')
    const toggle = container.querySelector<HTMLInputElement>('#vpo-debug-log')!
    expect(toggle.checked).toBe(true)
    expect(container.textContent).toContain('debugStageRecognize')
    expect(container.textContent).toContain('debugStageOptimize')
    expect(container.textContent).toContain('timeout')
    expect(container.textContent).toContain('provider=deepseek-asr, chars=5')
    await act(async () => { toggle.click() })
    expect(form.calls).toContainEqual(['debugLog', false])

    await act(async () => { buttonByText(container, 'debugLogClear')!.click() })
    expect(buttonByText(container, 'debugLogClearConfirm')).toBeDefined()
    await act(async () => { buttonByText(container, 'debugLogClearConfirm')!.click() })
    await flush()
    expect(localStorage.getItem(DEBUG_LOG_STORAGE_KEY)).toBeNull()
    expect(container.querySelector('.vpo-notice')!.textContent).toBe('debugLogCleared')
  })

  it('clears local session notes and the conversation glossary cache without touching samples', async () => {
    const { registrations } = setup()
    componentForTest = registrations[0].component
    localStorage.setItem(SESSION_PROMPTS_STORAGE_KEY, JSON.stringify({
      s1: {
        sessionId: 's1',
        updatedAt: '2026-12-31T10:00:00.000Z',
        outline: 'o',
        terms: [],
        prompt: 'p',
      },
    }))
    localStorage.setItem(SESSION_GLOSSARY_CACHE_KEY, JSON.stringify([]))
    localStorage.setItem(SAMPLE_STORAGE_KEY, JSON.stringify([]))
    const container = await render({ t: (key: string) => key, form: makeForm(BASE_VALUE) })
    await flush()
    await openGlobalPane(container, 'samples')
    await act(async () => { buttonByText(container, 'sessionDataClear')!.click() })
    expect(buttonByText(container, 'sessionDataClearConfirm')).toBeDefined()
    await act(async () => { buttonByText(container, 'sessionDataClearConfirm')!.click() })
    await flush()
    expect(localStorage.getItem(SESSION_PROMPTS_STORAGE_KEY)).toBeNull()
    expect(localStorage.getItem(SESSION_GLOSSARY_CACHE_KEY)).toBeNull()
    expect(localStorage.getItem(SAMPLE_STORAGE_KEY)).not.toBeNull()
  })

  it('shows a visible degradation notice when the completion bridge is unavailable', async () => {
    const { registrations } = setup()
    componentForTest = registrations[0].component
    const container = await render({ t: (key: string) => key, form: makeForm(BASE_VALUE) })
    await flush()
    expect(container.textContent).toContain('runtimeDegradedTitle')
    expect(container.querySelector('.vpo-runtime-warning')?.getAttribute('data-runtime-status'))
      .toBe('bridge-unavailable')
  })
})

describe('voice optimizer settings page', () => {
  it('renders loading and unavailable states', async () => {
    const { registrations } = setup()
    componentForTest = registrations[0].component
    const loading = makeForm(BASE_VALUE)
    const loadingSnap = { status: 'loading' } as any
    loading.getSnapshot = () => loadingSnap
    let container = await render({ t: (key: string) => key, form: loading })
    expect(container.textContent).toContain('loading')
    const loadingEntry = roots.pop()!
    await act(async () => { loadingEntry.root.unmount() })
    loadingEntry.container.remove()

    const unavailable = makeForm(BASE_VALUE)
    const unavailableSnap = { status: 'error' } as any
    unavailable.getSnapshot = () => unavailableSnap
    container = await render({ t: (key: string) => key, form: unavailable })
    expect(container.textContent).toContain('title')
    expect(container.textContent).toContain('unavailable')
  })

  it('renders basic settings and commits boolean, select, numeric and extra-instruction edits', async () => {
    const { registrations } = setup()
    componentForTest = registrations[0].component
    const form = makeForm(BASE_VALUE)
    const container = await render({ t: (key: string) => key, form })

    expect(container.querySelector('#vpo-settings-tab-basic')!.getAttribute('aria-selected')).toBe('true')
    expect(container.querySelector('#vpo-settings-tab-global')!.getAttribute('aria-selected')).toBe('false')
    expect(container.querySelector('#vpo-global-prompt')).toBeNull()
    expect(container.querySelector('#vpo-glossary')).toBeNull()
    expect(container.querySelector('#vpo-record-samples')).toBeNull()

    const enabled = container.querySelector<HTMLInputElement>('#vpo-enabled')!
    const fidelity = container.querySelector<HTMLInputElement>('#vpo-fidelity')!
    const cleanFillers = container.querySelector<HTMLInputElement>('#vpo-clean-fillers')!
    const select = container.querySelector<HTMLSelectElement>('.vpo-select')!
    const textareas = Array.from(container.querySelectorAll<HTMLTextAreaElement>('.vpo-textarea'))
    const numberInputs = Array.from(container.querySelectorAll<HTMLInputElement>('input[type="number"]'))
    expect(enabled.checked).toBe(true)
    expect(fidelity.checked).toBe(true)
    expect(cleanFillers).not.toBeNull()
    expect(cleanFillers.checked).toBe(false)
    expect(select.value).toBe('prompt')
    expect(textareas).toHaveLength(1)
    expect(textareas[0].id).toBe('vpo-extra-instructions')
    expect(numberInputs).toHaveLength(3)
    expect(container.querySelector('h2')!.textContent).toBe('title')
    expect(container.querySelector('.vpo-usage-notice')!.textContent).toBe('usageNotice')

    await act(async () => { enabled.click() })
    expect(form.calls).toContainEqual(['enabled', false])
    expect(container.querySelector('.vpo-notice')!.textContent).toBe('saved')

    await act(async () => {
      select.value = 'polish'
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(form.calls).toContainEqual(['style', 'polish'])

    await act(async () => { fidelity.click() })
    expect(form.calls).toContainEqual(['fidelityCheck', false])

    await act(async () => { cleanFillers.click() })
    expect(form.calls).toContainEqual(['cleanFillers', true])

    await act(async () => {
      textareas[0].value = '面向代码评审'
      textareas[0].dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
    })
    expect(form.calls).toContainEqual(['extraInstructions', '面向代码评审'])

    await act(async () => {
      numberInputs[0].value = '30000'
      numberInputs[0].dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
    })
    expect(form.calls).toContainEqual(['timeoutMs', 30000])
  })

  it('rejects out-of-range or non-integer numbers without calling set', async () => {
    const { registrations } = setup()
    componentForTest = registrations[0].component
    const form = makeForm(BASE_VALUE)
    const container = await render({ t: (key: string) => key, form })
    const timeout = container.querySelector<HTMLInputElement>('input[type="number"]')!

    await act(async () => {
      timeout.value = '10'
      timeout.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
    })
    expect(form.calls).toEqual([])
    expect(container.querySelector('.vpo-notice')!.textContent).toBe('invalidNumber')

    await act(async () => {
      timeout.value = '12.5'
      timeout.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
    })
    expect(form.calls).toEqual([])

    await act(async () => {
      timeout.value = '1000'
      timeout.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
    })
    expect(form.calls).toContainEqual(['timeoutMs', 1000])
  })

  it('marks basic and global fields disabled and shows the read-only notice when not writable', async () => {
    const { registrations } = setup()
    componentForTest = registrations[0].component
    const form = makeForm({ ...BASE_VALUE, glossary: '旋图 => 旋涂' }, false)
    const container = await render({ t: (key: string) => key, form })
    expect(container.textContent).toContain('readOnly')
    expect(container.querySelector<HTMLInputElement>('#vpo-enabled')!.disabled).toBe(true)
    expect(container.querySelector<HTMLSelectElement>('.vpo-select')!.disabled).toBe(true)
    expect(Array.from(container.querySelectorAll<HTMLInputElement>('.vpo-settings input')).every((input) => input.disabled)).toBe(true)

    await openGlobalPane(container, 'prompt')
    expect(container.querySelector<HTMLTextAreaElement>('#vpo-global-prompt')!.disabled).toBe(true)
    expect(buttonByText(container, 'globalPromptSave')!.disabled).toBe(true)
    expect(buttonByText(container, 'globalPromptClear')!.disabled).toBe(true)

    await openGlobalPane(container, 'terms')
    expect(container.querySelectorAll<HTMLInputElement>('.vpo-term-input')[0].disabled).toBe(true)
    expect(buttonByText(container, 'globalTermsAdd')!.disabled).toBe(true)
    expect(buttonByText(container, 'globalTermsSave')!.disabled).toBe(true)

    await openGlobalPane(container, 'samples')
    expect(container.querySelector<HTMLInputElement>('#vpo-record-samples')!.disabled).toBe(true)
    expect(buttonByText(container, 'samplesExport')!.disabled).toBe(true)
    expect(buttonByText(container, 'samplesClear')!.disabled).toBe(true)
  })

  it('shows saveFailed when set rejects and resets busy afterwards', async () => {
    const { registrations } = setup()
    componentForTest = registrations[0].component
    const form = makeForm(BASE_VALUE)
    form.set = async () => { throw new Error('denied') }
    const container = await render({ t: (key: string) => key, form })
    const enabled = container.querySelector<HTMLInputElement>('#vpo-enabled')!
    await act(async () => { enabled.click() })
    expect(container.querySelector('.vpo-notice')!.textContent).toBe('saveFailed')
    expect(enabled.disabled).toBe(false)
  })

  it('edits the global prompt as a draft, saves it explicitly, and clears it after confirmation by save', async () => {
    const { registrations } = setup()
    componentForTest = registrations[0].component
    const form = makeForm({ ...BASE_VALUE, globalPrompt: '原有全局提示' })
    const container = await render({ t: (key: string) => key, form })
    await openGlobal(container)

    expect(container.textContent).toContain('globalScopeBadge')
    expect(container.textContent).toContain('globalIntro')
    expect(container.querySelector('#vpo-global-tab-prompt')!.getAttribute('aria-selected')).toBe('true')
    const editor = container.querySelector<HTMLTextAreaElement>('#vpo-global-prompt')!
    expect(editor.value).toBe('原有全局提示')
    expect(container.querySelector('.vpo-global-counter')!.textContent).toBe('6 / 4000 globalPromptCounterUnit')
    expect(container.querySelector('.vpo-global-state')!.textContent).toBe('saved')
    const save = buttonByText(container, 'globalPromptSave')!
    expect(save.disabled).toBe(true)

    await act(async () => { setControlValue(editor, '新的全局提示') })
    expect(container.querySelector('.vpo-global-state')!.textContent).toBe('globalUnsaved')
    expect(save.disabled).toBe(false)
    expect(form.calls).toEqual([])

    await act(async () => { save.click() })
    await flush()
    expect(form.calls).toContainEqual(['globalPrompt', '新的全局提示'])
    expect(container.querySelector('.vpo-global-state')!.textContent).toBe('saved')
    expect(save.disabled).toBe(true)
    expect(container.querySelector('.vpo-notice')!.textContent).toBe('saved')

    await act(async () => { buttonByText(container, 'globalPromptClear')!.click() })
    expect(editor.value).toBe('')
    expect(container.querySelector('.vpo-global-state')!.textContent).toBe('globalUnsaved')
    expect(save.disabled).toBe(false)
    await act(async () => { save.click() })
    await flush()
    expect(form.calls).toContainEqual(['globalPrompt', ''])
  })

  it('shows the built-in default prompt currently in effect and labels the editor as an optional addition', async () => {
    const { registrations } = setup()
    componentForTest = registrations[0].component
    const form = makeForm(BASE_VALUE)
    const container = await render({ t: (key: string) => key, form })
    await openGlobal(container)

    const card = container.querySelector<HTMLElement>('.vpo-default-prompt')!
    expect(card).not.toBeNull()
    expect(card.getAttribute('data-default-prompt')).toBe('prompt')
    expect(card.textContent).toContain('globalDefaultPromptTitle')
    expect(card.textContent).toContain('globalDefaultPromptStylePrompt')
    expect(card.textContent).toContain('globalDefaultPromptSource')
    const details = card.querySelector('details')!
    expect(details.open).toBe(false)
    expect(details.querySelector('summary')!.textContent).toBe('globalDefaultPromptView')
    expect(details.querySelector('.vpo-default-prompt-text')!.textContent).toContain('你是一名语音转写稿的 Prompt 优化器')

    const editor = container.querySelector<HTMLTextAreaElement>('#vpo-global-prompt')!
    expect(editor.value).toBe('')
    expect(editor.getAttribute('placeholder')).toBe('globalPromptPlaceholder')
    expect(container.querySelector('.vpo-global-state')!.textContent).toBe('globalPromptUsingDefault')
    expect(buttonByText(container, 'globalPromptSave')!.disabled).toBe(true)
    await act(async () => { buttonByText(container, 'globalDefaultPromptChange')!.click() })
    expect(container.querySelector('#vpo-settings-tab-basic')!.getAttribute('aria-selected')).toBe('true')
  })

  it('shows the light-edit built-in prompt when the polish style is selected', async () => {
    const { registrations } = setup()
    componentForTest = registrations[0].component
    const form = makeForm({ ...BASE_VALUE, style: 'polish' })
    const container = await render({ t: (key: string) => key, form })
    await openGlobal(container)
    const card = container.querySelector<HTMLElement>('.vpo-default-prompt')!
    expect(card.getAttribute('data-default-prompt')).toBe('polish')
    expect(card.textContent).toContain('globalDefaultPromptStylePolish')
    expect(card.querySelector('.vpo-default-prompt-text')!.textContent).toContain('你是一名语音转写稿的文字编辑')
  })

  it('edits, adds, removes and saves structured glossary entries', async () => {
    const { registrations } = setup()
    componentForTest = registrations[0].component
    const form = makeForm({ ...BASE_VALUE, glossary: '旋图 => 旋涂\nsay prompt => SayPrompt' })
    const container = await render({ t: (key: string) => key, form })
    await openGlobalPane(container, 'terms')

    expect(container.querySelector('#vpo-global-tab-terms .vpo-count')!.textContent).toBe('2')
    let inputs = Array.from(container.querySelectorAll<HTMLInputElement>('.vpo-term-input'))
    expect(inputs.map(input => input.value)).toEqual(['旋图', '旋涂', 'say prompt', 'SayPrompt'])
    const save = buttonByText(container, 'globalTermsSave')!
    expect(save.disabled).toBe(true)

    await act(async () => { setControlValue(inputs[1], '旋涂工艺') })
    expect(container.querySelector('.vpo-global-state')!.textContent).toBe('globalUnsaved')
    expect(save.disabled).toBe(false)

    await act(async () => { buttonByText(container, 'globalTermsAdd')!.click() })
    inputs = Array.from(container.querySelectorAll<HTMLInputElement>('.vpo-term-input'))
    expect(inputs).toHaveLength(6)
    await act(async () => { setControlValue(inputs[4], 'deep seek') })
    await act(async () => { setControlValue(inputs[5], 'DeepSeek') })

    const deleteFirst = container.querySelector<HTMLButtonElement>('.vpo-term-row .vpo-icon-btn')!
    await act(async () => { deleteFirst.click() })
    inputs = Array.from(container.querySelectorAll<HTMLInputElement>('.vpo-term-input'))
    expect(inputs).toHaveLength(4)

    expect(form.calls).toEqual([])
    expect(save.disabled).toBe(false)
    await act(async () => { save.click() })
    await flush()
    expect(form.calls).toContainEqual(['glossary', 'say prompt => SayPrompt\ndeep seek => DeepSeek'])
    expect(container.querySelector('#vpo-global-tab-terms .vpo-count')!.textContent).toBe('2')
    expect(container.querySelector('.vpo-global-state')!.textContent).toBe('saved')
    expect(save.disabled).toBe(true)
  })

  it('validates incomplete and oversized glossary entries before saving', async () => {
    const { registrations } = setup()
    componentForTest = registrations[0].component
    const form = makeForm({ ...BASE_VALUE, glossary: '旋图 => 旋涂' })
    const container = await render({ t: (key: string) => key, form })
    await openGlobalPane(container, 'terms')

    let inputs = Array.from(container.querySelectorAll<HTMLInputElement>('.vpo-term-input'))
    await act(async () => { setControlValue(inputs[1], '') })
    const save = buttonByText(container, 'globalTermsSave')!
    expect(save.disabled).toBe(false)
    await act(async () => { save.click() })
    await flush()
    expect(container.querySelector('.vpo-notice')!.textContent).toBe('globalTermsInvalid')
    expect(form.calls).toEqual([])

    await act(async () => { setControlValue(inputs[0], 'a'.repeat(2000)) })
    await act(async () => { setControlValue(inputs[1], 'b'.repeat(2000)) })
    expect(save.disabled).toBe(false)
    await act(async () => { save.click() })
    await flush()
    expect(container.querySelector('.vpo-notice')!.textContent).toBe('globalTermsTooLong')
    expect(form.calls).toEqual([])
  })

  it('previews sample-based glossary suggestions and applies them to the draft only after saving', async () => {
    const { registrations } = setup()
    componentForTest = registrations[0].component
    const form = makeForm(BASE_VALUE)
    addVoiceSample({
      sessionId: 's1', raw: '旋图的方案', optimized: '旋图的方案', optimization: { optimized: true },
    })
    const api = {
      learn: vi.fn(async () => ({
        ok: true as const,
        mode: 'glossary' as const,
        summary: '发现术语误识别',
        entries: [{ from: '旋图', to: '旋涂' }],
      })),
      reoptimize: vi.fn(),
    }
    const container = await render({ t: (key: string) => key, form, contextsApi: api })
    await openGlobalPane(container, 'terms')

    const learn = buttonByText(container, 'globalTermsLearn')!
    expect(learn.disabled).toBe(false)
    await act(async () => { learn.click() })
    await flush()
    expect(api.learn).toHaveBeenCalledWith(
      expect.objectContaining({ mode: 'glossary' }),
      expect.any(AbortSignal),
    )
    expect(container.querySelector('.vpo-suggestion')!.textContent).toContain('旋图 → 旋涂')
    expect(container.querySelector('.vpo-suggestion')!.textContent).toContain('发现术语误识别')
    expect(form.calls).toEqual([])

    const checkbox = container.querySelector<HTMLInputElement>('.vpo-suggestion input[type="checkbox"]')!
    expect(checkbox.checked).toBe(false)
    const apply = buttonByText(container, 'globalLearnApply')!
    expect(apply.disabled).toBe(true)
    await act(async () => { checkbox.click() })
    expect(checkbox.checked).toBe(true)
    expect(apply.disabled).toBe(false)
    await act(async () => { apply.click() })
    expect(form.calls).toEqual([])
    const inputs = Array.from(container.querySelectorAll<HTMLInputElement>('.vpo-term-input'))
    expect(inputs.map(input => input.value)).toEqual(['旋图', '旋涂'])
    expect(container.querySelector('.vpo-global-state')!.textContent).toBe('globalUnsaved')
    expect(container.textContent).toContain('globalLearnQueued')

    const save = buttonByText(container, 'globalTermsSave')!
    expect(save.disabled).toBe(false)
    await act(async () => { save.click() })
    await flush()
    expect(form.calls).toContainEqual(['glossary', '旋图 => 旋涂'])
  })

  it('suggests glossary entries from the recent conversations and keeps them in the draft until saved', async () => {
    const { registrations } = setup()
    componentForTest = registrations[0].component
    const form = makeForm({ ...BASE_VALUE, glossary: '旧词 => 新词' })
    const api = {
      glossaryFromSessions: vi.fn(async () => ({
        ok: true as const,
        mode: 'glossary' as const,
        summary: '来自最近 5 个对话',
        entries: [
          { from: '赛普特', to: 'SayPrompt' },
          { from: '飞秒极光', to: '飞秒激光' },
          { from: '旧词', to: '别的' },
        ],
      })),
      learn: vi.fn(),
      reoptimize: vi.fn(),
    }
    const container = await render({ t: (key: string) => key, form, contextsApi: api })
    await openGlobalPane(container, 'terms')
    const fromChats = buttonByText(container, 'globalTermsLearnSessions')!
    expect(fromChats.disabled).toBe(false)
    expect(buttonByText(container, 'globalTermsLearn')!.disabled).toBe(true)
    await act(async () => { fromChats.click() })
    await flush()
    expect(api.glossaryFromSessions).toHaveBeenCalledWith({ cache: [] }, expect.any(AbortSignal))
    expect(container.querySelector('.vpo-suggestion')!.textContent).toContain('赛普特 → SayPrompt')
    expect(container.querySelector('.vpo-suggestion')!.textContent).toContain('globalLearnSuggestionsHintSessions')
    expect(container.querySelector('.vpo-suggestion')!.textContent).toContain('来自最近 5 个对话')
    expect(form.calls).toEqual([])
    expect(buttonByText(container, 'globalTermsSave')!.disabled).toBe(true)

    const checkboxes = Array.from(container.querySelectorAll<HTMLInputElement>('.vpo-suggestion input[type="checkbox"]'))
    expect(checkboxes).toHaveLength(3)
    expect(checkboxes.every(box => !box.checked)).toBe(true)
    const selectedOption = checkboxes[0]
    const apply = buttonByText(container, 'globalLearnApply')!
    expect(apply.disabled).toBe(true)
    await act(async () => { selectedOption.click() })
    expect(selectedOption.checked).toBe(true)
    expect(apply.disabled).toBe(false)
    await act(async () => { selectedOption.click() })
    expect(selectedOption.checked).toBe(false)
    expect(apply.disabled).toBe(true)
    await act(async () => { selectedOption.click() })
    expect(selectedOption.checked).toBe(true)
    expect(checkboxes[1].checked).toBe(false)
    expect(checkboxes[2].checked).toBe(false)

    await act(async () => { apply.click() })
    const inputs = Array.from(container.querySelectorAll<HTMLInputElement>('.vpo-term-input'))
    expect(inputs.map(input => input.value)).toEqual(['旧词', '新词', '赛普特', 'SayPrompt'])
    expect(container.querySelector('.vpo-suggestion')).toBeNull()
    expect(form.calls).toEqual([])
    expect(container.querySelector('.vpo-global-state')!.textContent).toBe('globalUnsaved')
    const save = buttonByText(container, 'globalTermsSave')!
    expect(save.disabled).toBe(false)
    await act(async () => { save.click() })
    await flush()
    expect(form.calls).toContainEqual(['glossary', '旧词 => 新词\n赛普特 => SayPrompt'])
  })

  it('keeps the local sample request within the Host total character limit and keeps the newest samples', async () => {
    const { registrations } = setup()
    componentForTest = registrations[0].component
    const form = makeForm(BASE_VALUE)
    for (let index = 0; index < 17; index += 1) {
      addVoiceSample({
        sessionId: 's1',
        raw: `raw${index}${'a'.repeat(3990)}`,
        optimized: `opt${index}${'b'.repeat(3990)}`,
        optimization: { optimized: true },
      })
    }
    const api = {
      learn: vi.fn(async (_request: {
        samples: Array<{ raw: string; optimized: string; finalText?: string }>
      }) => ({ ok: true as const, mode: 'glossary' as const, summary: '', entries: [] })),
      reoptimize: vi.fn(),
    }
    const container = await render({ t: (key: string) => key, form, contextsApi: api })
    await openGlobalPane(container, 'terms')
    await act(async () => { buttonByText(container, 'globalTermsLearn')!.click() })
    await flush()
    expect(api.learn).toHaveBeenCalledTimes(1)
    const request = api.learn.mock.calls[0][0]
    const total = request.samples.reduce(
      (sum, sample) => sum + sample.raw.length + sample.optimized.length + (sample.finalText?.length ?? 0),
      0,
    )
    expect(total).toBeLessThanOrEqual(120000)
    expect(request.samples.length).toBeGreaterThan(0)
    expect(request.samples.at(-1)!.raw.startsWith('raw16')).toBe(true)
    expect(request.samples[0].raw.startsWith('raw2')).toBe(true)
  })

  it('shows a localized message when there are no recent conversations to analyze', async () => {
    const { registrations } = setup()
    componentForTest = registrations[0].component
    const form = makeForm(BASE_VALUE)
    const api = {
      glossaryFromSessions: vi.fn(async () => ({ ok: false as const, code: 'no-conversation' as const })),
      learn: vi.fn(),
      reoptimize: vi.fn(),
    }
    const container = await render({ t: (key: string) => key, form, contextsApi: api })
    await openGlobalPane(container, 'terms')
    await act(async () => { buttonByText(container, 'globalTermsLearnSessions')!.click() })
    await flush()
    expect(container.querySelector('.vpo-publish-error')!.textContent).toBe('globalTermsNoConversations')
    expect(container.querySelector('.vpo-suggestion')).toBeNull()
    expect(buttonByText(container, 'globalTermsSave')!.disabled).toBe(true)
  })

  it('shows a localized warning when some conversation batches failed', async () => {
    const { registrations } = setup()
    componentForTest = registrations[0].component
    const form = makeForm(BASE_VALUE)
    const api = {
      glossaryFromSessions: vi.fn(async () => ({
        ok: true as const,
        mode: 'glossary' as const,
        summary: '部分完成',
        entries: [{ from: '赛普特', to: 'SayPrompt' }],
        partial: true,
      })),
      learn: vi.fn(),
      reoptimize: vi.fn(),
    }
    const container = await render({ t: (key: string) => key, form, contextsApi: api })
    await openGlobalPane(container, 'terms')
    await act(async () => { buttonByText(container, 'globalTermsLearnSessions')!.click() })
    await flush()
    expect(container.querySelector('.vpo-suggestion')!.textContent).toContain('赛普特 → SayPrompt')
    expect(container.querySelector('.vpo-learn-partial')!.textContent).toBe('globalLearnPartial')
    expect(buttonByText(container, 'globalLearnApply')!.disabled).toBe(true)
  })

  it('does not overflow the glossary draft beyond its entry limit when applying selected suggestions', async () => {
    const { registrations } = setup()
    componentForTest = registrations[0].component
    const existing = Array.from({ length: 99 }, (_, index) => `错${index} => 对${index}`).join('\n')
    const form = makeForm({ ...BASE_VALUE, glossary: existing })
    const api = {
      glossaryFromSessions: vi.fn(async () => ({
        ok: true as const,
        mode: 'glossary' as const,
        summary: '两条新建议',
        entries: [{ from: '额外一', to: '目标一' }, { from: '额外二', to: '目标二' }],
      })),
      learn: vi.fn(),
      reoptimize: vi.fn(),
    }
    const container = await render({ t: (key: string) => key, form, contextsApi: api })
    await openGlobalPane(container, 'terms')
    await act(async () => { buttonByText(container, 'globalTermsLearnSessions')!.click() })
    await flush()
    const boxes = Array.from(container.querySelectorAll<HTMLInputElement>('.vpo-suggestion input[type="checkbox"]'))
    expect(boxes).toHaveLength(2)
    await act(async () => { boxes[0].click(); boxes[1].click() })
    await act(async () => { buttonByText(container, 'globalLearnApply')!.click() })
    const inputs = Array.from(container.querySelectorAll<HTMLInputElement>('.vpo-term-input'))
    expect(inputs).toHaveLength(200)
    expect(inputs.slice(-2).map(input => input.value)).toEqual(['额外一', '目标一'])
    expect(container.querySelector('.vpo-publish-success')!.textContent).toBe('globalLearnLimited')
    expect(form.calls).toEqual([])
  })

  it('cancels an in-progress glossary analysis', async () => {
    const { registrations } = setup()
    componentForTest = registrations[0].component
    const form = makeForm(BASE_VALUE)
    let received: AbortSignal | undefined
    const api = {
      glossaryFromSessions: vi.fn((_request: unknown, signal?: AbortSignal) => new Promise((_resolve, reject) => {
        received = signal
        signal?.addEventListener('abort', () => reject(new Error('aborted')))
      })),
      learn: vi.fn(),
      reoptimize: vi.fn(),
    }
    const container = await render({ t: (key: string) => key, form, contextsApi: api })
    await openGlobalPane(container, 'terms')
    await act(async () => { buttonByText(container, 'globalTermsLearnSessions')!.click() })
    await flush()
    expect(received).toBeDefined()
    expect(container.querySelector('[role="progressbar"]')).not.toBeNull()
    const cancel = buttonByText(container, 'globalLearnCancel')!
    expect(cancel).toBeDefined()
    await act(async () => { cancel.click() })
    await flush()
    expect(received!.aborted).toBe(true)
    expect(container.querySelector('[role="progressbar"]')).toBeNull()
    expect(buttonByText(container, 'globalLearnCancel')).toBeUndefined()
    expect(buttonByText(container, 'globalTermsLearnSessions')!.disabled).toBe(false)
  })

  it('reuses cached conversations and sends only cache records in later requests', async () => {
    const { registrations } = setup()
    componentForTest = registrations[0].component
    const form = makeForm(BASE_VALUE)
    const sessions = [
      { sessionId: 's1', fingerprint: 'sg1:a', summary: '第一次', entries: [{ from: '赛普特', to: 'SayPrompt' }] },
      { sessionId: 's2', fingerprint: 'sg1:b', summary: '', entries: [] },
    ]
    const api = {
      glossaryFromSessions: vi.fn()
        .mockResolvedValueOnce({
          ok: true as const,
          mode: 'glossary' as const,
          summary: '第一次',
          entries: [{ from: '赛普特', to: 'SayPrompt' }],
          reused: 0,
          analyzed: 2,
          sessions,
        })
        .mockResolvedValueOnce({
          ok: true as const,
          mode: 'glossary' as const,
          summary: '第一次',
          entries: [{ from: '赛普特', to: 'SayPrompt' }],
          reused: 2,
          analyzed: 0,
          sessions,
        }),
      learn: vi.fn(),
      reoptimize: vi.fn(),
    }
    const container = await render({ t: (key: string) => key, form, contextsApi: api })
    await openGlobalPane(container, 'terms')
    await act(async () => { buttonByText(container, 'globalTermsLearnSessions')!.click() })
    await flush()
    expect(api.glossaryFromSessions.mock.calls[0][0]).toEqual({ cache: [] })
    expect(container.querySelector('.vpo-publish-success')!.textContent).toBe('globalLearnMemorySessionsAnalyzed')
    expect(container.querySelector('.vpo-suggestion')!.textContent).toContain('赛普特 → SayPrompt')
    const cached = loadSessionGlossaryCache()
    expect(cached.map(record => record.sessionId).sort()).toEqual(['s1', 's2'])
    expect(cached.find(record => record.sessionId === 's1')!.analyzedAt).toBeTruthy()
    expect(localStorage.getItem(SESSION_GLOSSARY_CACHE_KEY)).not.toBeNull()

    await act(async () => { buttonByText(container, 'globalTermsLearnSessions')!.click() })
    await flush()
    expect(api.glossaryFromSessions).toHaveBeenCalledTimes(2)
    const request = api.glossaryFromSessions.mock.calls[1][0] as { cache: any[] }
    expect(request.cache.map(record => record.sessionId).sort()).toEqual(['s1', 's2'])
    expect(request.cache.find(record => record.sessionId === 's1')!.fingerprint).toBe('sg1:a')
    expect(container.querySelector('.vpo-publish-success')!.textContent).toBe('globalLearnMemorySessionsReused')
    expect(container.querySelector('.vpo-suggestion')!.textContent).toContain('赛普特 → SayPrompt')
  })

  it('reuses cached samples, analyzes only new or changed ones, and clears the cache with samples', async () => {
    const { registrations } = setup()
    componentForTest = registrations[0].component
    const form = makeForm(BASE_VALUE)
    addVoiceSample({
      sessionId: 'a', raw: '第一原始', optimized: '第一优化', optimization: { optimized: true },
    })
    addVoiceSample({
      sessionId: 'b', raw: '第二原始', optimized: '第二优化', optimization: { optimized: true },
    })
    const api = {
      learn: vi.fn()
        .mockResolvedValueOnce({
          ok: true as const,
          mode: 'glossary' as const,
          summary: '第一批',
          entries: [{ from: '旋图', to: '旋涂' }],
        })
        .mockResolvedValueOnce({
          ok: true as const,
          mode: 'glossary' as const,
          summary: '第二批',
          entries: [{ from: '新误', to: '新正' }],
        })
        .mockResolvedValueOnce({
          ok: true as const,
          mode: 'glossary' as const,
          summary: '第三批',
          entries: [],
        }),
      reoptimize: vi.fn(),
    }
    const container = await render({ t: (key: string) => key, form, contextsApi: api })
    await openGlobalPane(container, 'terms')
    await act(async () => { buttonByText(container, 'globalTermsLearn')!.click() })
    await flush()
    expect(api.learn).toHaveBeenCalledTimes(1)
    let request = api.learn.mock.calls[0][0] as {
      samples: Array<{ raw: string }>
      existingEntries?: Array<{ from: string; to: string }>
    }
    expect(request.samples).toHaveLength(2)
    expect(request.existingEntries).toBeUndefined()
    expect(container.querySelector('.vpo-suggestion')!.textContent).toContain('旋图 → 旋涂')
    expect(container.querySelector('.vpo-publish-success')!.textContent).toBe('globalLearnMemorySamplesAnalyzed')
    expect(Object.keys(loadSampleGlossaryMemory().analyzed)).toHaveLength(2)
    expect(localStorage.getItem(SAMPLE_GLOSSARY_CACHE_KEY)).not.toBeNull()

    // Nothing changed: reuse the local cache without calling the model again.
    await act(async () => { buttonByText(container, 'globalTermsLearn')!.click() })
    await flush()
    expect(api.learn).toHaveBeenCalledTimes(1)
    expect(container.querySelector('.vpo-suggestion')!.textContent).toContain('旋图 → 旋涂')
    expect(container.querySelector('.vpo-publish-success')!.textContent).toBe('globalLearnMemorySamplesReused')

    // A new sample sends only that sample and merges the returned suggestions.
    await act(async () => {
      addVoiceSample({
        sessionId: 'c', raw: '第三原始', optimized: '第三优化', optimization: { optimized: true },
      })
    })
    await act(async () => { buttonByText(container, 'globalTermsLearn')!.click() })
    await flush()
    expect(api.learn).toHaveBeenCalledTimes(2)
    request = api.learn.mock.calls[1][0] as typeof request
    expect(request.samples.map(sample => sample.raw)).toEqual(['第三原始'])
    expect(request.existingEntries).toEqual([{ from: '旋图', to: '旋涂' }])
    expect(container.querySelector('.vpo-suggestion')!.textContent).toContain('旋图 → 旋涂')
    expect(container.querySelector('.vpo-suggestion')!.textContent).toContain('新误 → 新正')
    expect(container.querySelector('.vpo-publish-success')!.textContent).toBe('globalLearnMemorySamplesMixed')
    expect(Object.keys(loadSampleGlossaryMemory().analyzed)).toHaveLength(3)

    // A record whose final sent text changed is treated as new content.
    await act(async () => { markVoiceSamplesFinal('a', '第一最终', 'panel') })
    await act(async () => { buttonByText(container, 'globalTermsLearn')!.click() })
    await flush()
    expect(api.learn).toHaveBeenCalledTimes(3)
    request = api.learn.mock.calls[2][0] as typeof request
    expect(request.samples.map(sample => sample.raw)).toEqual(['第一原始'])

    // Clearing samples also clears their analysis cache.
    await openGlobalPane(container, 'samples')
    await act(async () => { buttonByText(container, 'samplesClear')!.click() })
    await act(async () => { buttonByText(container, 'samplesClearConfirm')!.click() })
    await flush()
    expect(localStorage.getItem(SAMPLE_GLOSSARY_CACHE_KEY)).toBeNull()
    expect(loadSampleGlossaryMemory().entries).toEqual([])
  })

  it('hides the apply action when glossary analysis finds no suggestions', async () => {
    const { registrations } = setup()
    componentForTest = registrations[0].component
    const form = makeForm(BASE_VALUE)
    addVoiceSample({ sessionId: 's1', raw: '原文', optimized: '优化', optimization: { optimized: true } })
    const api = {
      learn: vi.fn(async () => ({ ok: true as const, mode: 'glossary' as const, summary: '没有足够证据', entries: [] })),
      reoptimize: vi.fn(),
    }
    const container = await render({ t: (key: string) => key, form, contextsApi: api })
    await openGlobalPane(container, 'terms')
    await act(async () => { buttonByText(container, 'globalTermsLearn')!.click() })
    await flush()
    expect(container.querySelector('.vpo-suggestion')!.textContent).toContain('publishLearnEmptyGlossary')
    expect(buttonByText(container, 'globalLearnApply')).toBeUndefined()
    expect(buttonByText(container, 'publishLearnClose')).toBeDefined()
  })

  it('shows a localized error when glossary analysis fails', async () => {
    const { registrations } = setup()
    componentForTest = registrations[0].component
    const form = makeForm(BASE_VALUE)
    addVoiceSample({ sessionId: 's1', raw: '原文', optimized: '优化', optimization: { optimized: true } })
    const api = {
      learn: vi.fn(async () => ({ ok: false as const, code: 'no-route' as const })),
      reoptimize: vi.fn(),
    }
    const container = await render({ t: (key: string) => key, form, contextsApi: api })
    await openGlobalPane(container, 'terms')
    await act(async () => { buttonByText(container, 'globalTermsLearn')!.click() })
    await flush()
    expect(container.textContent).toContain('publishLearnFailedNoRoute')
    expect(buttonByText(container, 'globalTermsSave')!.disabled).toBe(true)
  })

  it('shows local sample stats and toggle, exports, cancels clear, and clears in two steps', async () => {
    const { registrations } = setup()
    componentForTest = registrations[0].component
    const form = makeForm({ ...BASE_VALUE, recordSamples: true })
    addVoiceSample({
      sessionId: 's1', raw: '优化前的原文', optimized: '优化后的文本', optimization: { optimized: true },
    })
    const container = await render({ t: (key: string) => key, form })
    await openGlobalPane(container, 'samples')

    const stats = Array.from(container.querySelectorAll<HTMLElement>('.vpo-stat strong')).map(node => node.textContent)
    expect(stats[0]).toBe('1')
    expect(stats[1]).toBe(String('优化前的原文'.length + '优化后的文本'.length))
    expect(stats[2]).not.toBe('—')

    const toggle = container.querySelector<HTMLInputElement>('#vpo-record-samples')!
    expect(toggle.checked).toBe(true)
    await act(async () => { toggle.click() })
    expect(form.calls).toContainEqual(['recordSamples', false])

    const exportButton = buttonByText(container, 'samplesExport')!
    expect(exportButton.disabled).toBe(false)
    const originalCreate = (URL as any).createObjectURL
    const originalRevoke = (URL as any).revokeObjectURL
    const originalClick = HTMLAnchorElement.prototype.click
    ;(URL as any).createObjectURL = vi.fn(() => 'blob:mock')
    ;(URL as any).revokeObjectURL = vi.fn()
    HTMLAnchorElement.prototype.click = vi.fn()
    try {
      await act(async () => { exportButton.click() })
      expect(container.querySelector('.vpo-notice')!.textContent).toBe('samplesExported')
      expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledTimes(1)
    } finally {
      ;(URL as any).createObjectURL = originalCreate
      ;(URL as any).revokeObjectURL = originalRevoke
      HTMLAnchorElement.prototype.click = originalClick
    }

    await act(async () => { buttonByText(container, 'samplesClear')!.click() })
    expect(buttonByText(container, 'samplesClearConfirm')).toBeDefined()
    expect(buttonByText(container, 'samplesClearCancel')).toBeDefined()
    expect(localStorage.getItem(SAMPLE_STORAGE_KEY)).not.toBeNull()
    await act(async () => { buttonByText(container, 'samplesClearCancel')!.click() })
    expect(buttonByText(container, 'samplesClear')).toBeDefined()
    expect(localStorage.getItem(SAMPLE_STORAGE_KEY)).not.toBeNull()

    await act(async () => { buttonByText(container, 'samplesClear')!.click() })
    await act(async () => { buttonByText(container, 'samplesClearConfirm')!.click() })
    await flush()
    expect(localStorage.getItem(SAMPLE_STORAGE_KEY)).toBeNull()
    expect(container.querySelector('.vpo-notice')!.textContent).toBe('samplesCleared')
    expect(Array.from(container.querySelectorAll<HTMLElement>('.vpo-stat strong')).map(node => node.textContent)[0]).toBe('0')
    expect(buttonByText(container, 'samplesExport')!.disabled).toBe(true)
    expect(buttonByText(container, 'samplesClear')!.disabled).toBe(true)
  })
})
