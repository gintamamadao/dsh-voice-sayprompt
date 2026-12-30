import { test } from 'vitest'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const source = readFileSync(new URL('../dist/client.js', import.meta.url), 'utf8')

function loadClient() {
  let definition
  const sandbox = {
    window: { __ModuleLoader__: { load(value) { definition = value } } },
    console,
  }
  vm.runInNewContext(source, sandbox)
  assert.ok(definition)
  assert.equal(definition.id, 'dsh-voice-sayprompt')

  const React = {
    createElement(type, props, ...children) {
      return { type, props: { ...(props ?? {}), children: children.length <= 1 ? children[0] : children } }
    },
    useSyncExternalStore(_subscribe, getSnapshot) { return getSnapshot() },
    useCallback(fn) { return fn },
    useEffect() {},
    useMemo(fn) { return fn() },
    useRef(initial) { return { current: initial } },
    useState(initial) { return [typeof initial === 'function' ? initial() : initial, () => {}] },
  }

  const client = definition.factory(name => {
    if (name === 'react') return React
    if (name === 'react-dom') return { createPortal: (node) => node }
    throw new Error(`unexpected require: ${name}`)
  })
  return { client, React }
}

function collectElements(node: any, out: any[] = []) {
  if (node === null || node === undefined || typeof node === 'boolean') return out
  if (typeof node === 'string' || typeof node === 'number') { out.push(node); return out }
  if (Array.isArray(node)) { for (const item of node) collectElements(item, out); return out }
  if (typeof node === 'object' && 'type' in node) {
    out.push(node)
    collectElements(node.props?.children, out)
  }
  return out
}

test('client registers the settings section from the served namespace', () => {
  const { client } = loadClient()
  assert.deepEqual(Array.from(client.inject), ['slots', 'locale', 'configForms'])

  const calls: any = { registered: [] }
  const ctx = {
    effect(fn) { return fn() },
    locale: {
      register(...args) { calls.locale = args; return () => {} },
      bind: () => key => 'T:' + key,
    },
    slots: {
      inject(name, callback) { calls.inject = name; return callback() },
      register(options, component) { calls.registered.push({ options, component }); return () => {} },
    },
    configForms: {
      whileServed(names, callback) { return callback(new Set(names)) },
      get(name) { calls.namespace = name; return { getSnapshot() {}, subscribe() {} } },
    },
  }
  client.apply(ctx)

  assert.equal(calls.inject, 'settings.section')
  assert.equal(calls.namespace, 'voice-prompt-optimizer')
  assert.equal(calls.registered.length, 1)
  assert.equal(calls.registered[0].options.id, 'voice-prompt-optimizer')
  assert.equal(calls.registered[0].options.locale, 'voice-prompt-optimizer-settings')
  assert.equal(calls.registered[0].options.label(), 'T:title')
})

test('settings component renders its ready state through the React element API', () => {
  const { client, React } = loadClient()
  let component
  const ctx = {
    effect(fn) { return fn() },
    locale: { register() { return () => {} }, bind: () => key => 'T:' + key },
    slots: {
      inject(_name, callback) { return callback() },
      register(_options, value) { component = value; return () => {} },
    },
    configForms: {
      whileServed(_names, callback) { return callback(new Set(['voice-prompt-optimizer'])) },
      get() { return { getSnapshot() {}, subscribe() {} } },
    },
  }
  client.apply(ctx)
  assert.ok(component)

  const value = {
    enabled: true, baseProvider: 'auto', style: 'prompt', provider: '', model: '', reasoningEffort: '',
    timeoutMs: 20000, minChars: 4, maxOutputChars: 8000, extraInstructions: '', globalPrompt: '', glossary: '', fidelityCheck: true,
  }
  const snapshot = { status: 'ready', value, writable: true, revision: 3 }
  const form = { getSnapshot: () => snapshot, subscribe: () => () => {}, set: async () => true }
  const element = component({ t: key => key, form })
  const elements = collectElements(element)
  assert.ok(elements.some(node => node.props?.id === 'vpo-enabled'))
  assert.ok(elements.some(node => node.props?.id === 'vpo-fidelity'))
  assert.ok(elements.some(node => typeof node.props?.className === 'string' && node.props.className.includes('vpo-settings')))
  assert.ok(elements.includes('title'))
  assert.ok(elements.some(node => node.type === 'select'))
  assert.ok(elements.some(node => node.type === 'textarea'))
  assert.ok(elements.some(node => node.props?.id === 'vpo-extra-instructions'))
  assert.ok(elements.some(node => node.props?.id === 'vpo-settings-tab-basic'))
  assert.ok(elements.some(node => node.props?.id === 'vpo-settings-tab-global'))
  assert.equal(elements.some(node => node.props?.id === 'vpo-global-prompt'), false)
  assert.equal(elements.some(node => node.props?.id === 'vpo-contexts'), false)
})
