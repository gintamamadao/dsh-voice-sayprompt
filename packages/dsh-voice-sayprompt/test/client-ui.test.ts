// @vitest-environment jsdom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'

import { apply, inject } from '../src/client.js'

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

let componentForTest: any

function requireComponent(): any {
  if (!componentForTest) throw new Error('settings component was not registered')
  return componentForTest
}

afterEach(async () => {
  for (const { root, container } of roots.splice(0).reverse()) {
    await act(async () => { root.unmount() })
    container.remove()
  }
  componentForTest = undefined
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
    expect(registrations[0].options.inject()).toEqual({ form: expect.any(Object) })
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

  it('renders all fields and commits boolean, select, text and valid numeric edits', async () => {
    const { registrations } = setup()
    componentForTest = registrations[0].component
    const form = makeForm(BASE_VALUE)
    const container = await render({ t: (key: string) => key, form })

    const enabled = container.querySelector<HTMLInputElement>('#vpo-enabled')!
    const fidelity = container.querySelector<HTMLInputElement>('#vpo-fidelity')!
    const select = container.querySelector<HTMLSelectElement>('.vpo-select')!
    const textareas = Array.from(container.querySelectorAll<HTMLTextAreaElement>('.vpo-textarea'))
    const numberInputs = Array.from(container.querySelectorAll<HTMLInputElement>('input[type="number"]'))
    expect(enabled.checked).toBe(true)
    expect(fidelity.checked).toBe(true)
    expect(select.value).toBe('prompt')
    expect(textareas).toHaveLength(3)
    expect(numberInputs).toHaveLength(3)
    expect(container.querySelector('h2')!.textContent).toBe('title')
    expect(container.querySelector('#vpo-global-prompt')).not.toBeNull()
    expect(container.querySelector('#vpo-contexts')).toBeNull()

    await act(async () => { enabled.click() })
    expect(form.calls).toContainEqual(['enabled', false])
    expect(container.querySelector('[role="status"]')!.textContent).toBe('saved')

    await act(async () => {
      select.value = 'polish'
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(form.calls).toContainEqual(['style', 'polish'])

    await act(async () => { fidelity.click() })
    expect(form.calls).toContainEqual(['fidelityCheck', false])

    await act(async () => {
      textareas[2].value = '旋图 => 旋涂'
      textareas[2].dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
    })
    expect(form.calls).toContainEqual(['glossary', '旋图 => 旋涂'])

    await act(async () => {
      textareas[0].value = '面向代码评审'
      textareas[0].dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
    })
    expect(form.calls).toContainEqual(['globalPrompt', '面向代码评审'])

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
    expect(container.querySelector('[role="status"]')!.textContent).toBe('invalidNumber')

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

  it('marks fields disabled and shows the read-only notice when not writable', async () => {
    const { registrations } = setup()
    componentForTest = registrations[0].component
    const form = makeForm(BASE_VALUE, false)
    const container = await render({ t: (key: string) => key, form })
    expect(container.textContent).toContain('readOnly')
    expect(container.querySelector<HTMLInputElement>('#vpo-enabled')!.disabled).toBe(true)
    expect(container.querySelector<HTMLSelectElement>('.vpo-select')!.disabled).toBe(true)
    expect(Array.from(container.querySelectorAll<HTMLInputElement>('input')).every((input) => input.disabled)).toBe(true)
  })

  it('shows saveFailed when set rejects and resets busy afterwards', async () => {
    const { registrations } = setup()
    componentForTest = registrations[0].component
    const form = makeForm(BASE_VALUE)
    form.set = async () => { throw new Error('denied') }
    const container = await render({ t: (key: string) => key, form })
    const enabled = container.querySelector<HTMLInputElement>('#vpo-enabled')!
    await act(async () => { enabled.click() })
    expect(container.querySelector('[role="status"]')!.textContent).toBe('saveFailed')
    expect(enabled.disabled).toBe(false)
  })
})
