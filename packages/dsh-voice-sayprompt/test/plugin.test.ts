import { test } from 'vitest'
import assert from 'node:assert/strict'

import { apply, Config } from '../src/index.js'
import {
  GLOSSARY_SESSIONS_ROUTE,
  LEARN_ROUTE,
  REOPTIMIZE_ROUTE,
  SESSION_CONTEXT_ROUTE,
  SESSION_PROMPT_ROUTE,
  STATUS_ROUTE,
} from '../src/contexts.js'

const SELF = 'voice-prompt-optimizer'
const RAW = '嗯 我想把今天的会议内容整理成待办 就这些'
const OPTIMIZED = '请把今天的会议内容整理成待办事项。'

function view(id, phase, extras = {}) {
  return { id, name: id, location: 'host-local', languages: ['auto', 'zh', 'en', 'yue', 'ja', 'ko'], preparation: { phase }, ...extras }
}

function makeWorld(options: any = {}) {
  const calls: any = { base: [], transcribe: [], prepare: [], cancel: [], llmRoutes: [], llmStream: [] }
  const cleanups: any[] = []
  const routes: any[] = []
  const registered = new Map<string, any>()
  const deepseekView = view('deepseek-asr', options.deepseekReady === false ? 'unavailable' : 'ready', {
    name: 'DeepSeek', location: 'cloud', languages: ['auto'],
    ...(options.deepseekReady === false ? { preparation: { phase: 'unavailable', reason: 'sign-in-required' } } : {}),
  })
  const localView = view('sensevoice-local', options.localReady ? 'ready' : 'unprepared', { name: 'SenseVoiceSmall (INT8)' })

  const asr = async (id, input) => {
    calls.base.push({ id, audio: input.audio, language: input.language })
    if (options.baseError) throw options.baseError
    return { text: RAW, audioSeconds: 1.25, inferenceSeconds: 0.42 }
  }

  const baseProviders = {
    'deepseek-asr': { info: deepseekView, transcribe: input => asr('deepseek-asr', input) },
    'sensevoice-local': { info: localView, transcribe: input => asr('sensevoice-local', input) },
  }

  const speech: any = {
    snapshot() {
      return {
        providers: [
          deepseekView,
          localView,
          ...[...registered.values()].map(provider => ({
            ...provider.info,
            preparation: provider.preparation?.snapshot() ?? { phase: 'ready' },
          })),
        ],
        selection: { mode: 'auto', providerId: 'deepseek-asr', language: 'auto' },
      }
    },
    async *follow(signal) {
      yield this.snapshot()
      await new Promise<void>(resolve => {
        if (signal.aborted) return resolve()
        signal.addEventListener('abort', resolve, { once: true })
      })
    },
    register(provider) {
      registered.set(provider.info.id, provider)
      return async () => { registered.delete(provider.info.id) }
    },
    resolve(request) {
      const provider = registered.get(request.providerId) ?? baseProviders[request.providerId]
      if (provider === undefined) throw new Error(`Speech provider is unavailable: ${request.providerId}`)
      return { provider, audio: request.audio, language: request.language }
    },
    async transcribe(spec, signal) {
      calls.transcribe.push(spec.provider.info.id)
      return await spec.provider.transcribe({ audio: spec.audio, language: spec.language }, signal)
    },
    prepare(id, opts) { calls.prepare.push({ id, opts }) },
    async cancelPreparation(id) { calls.cancel.push(id) },
  }

  // The real experimental service exposes its resolved config as `config`.
  speech.config = { autoOrder: options.autoOrder ?? ['deepseek-asr', 'sensevoice-local'] }

  const ctx = {
    speechToText: speech,
    llm: {
      async prepareCall(route) {
        calls.llmRoutes.push(route)
        if (options.llmError) throw options.llmError
        return {
          config: { ...route },
          stream(options) {
            calls.llmStream.push(options)
            return (async function* () {
              yield { type: 'text-delta', index: 0, text: OPTIMIZED }
              yield { type: 'finish', reason: { kind: 'stop' } }
            })()
          },
        }
      },
    },
    get(name) {
      if (name === 'agentDefaultModel') return { currentSelection: () => ({ provider: 'deepseek-account', model: 'deepseek-flash' }) }
      if (name === 'config') return { resolveConfigByPackage: () => ({ autoOrder: ['deepseek-asr', 'sensevoice-local'] }) }
      return undefined
    },
    effect(fn) {
      cleanups.push(fn())
    },
    inject(deps, callback) {
      if (!deps.includes('connection')) return
      callback({
        connection: {
          fetch: {
            register(route) {
              routes.push(route)
              return () => { routes.splice(routes.indexOf(route), 1) }
            },
          },
        },
        effect(fn) { cleanups.push(fn()) },
      })
    },
  }

  return { ctx, calls, registered, cleanups, routes }
}

async function dispose(world) {
  for (const cleanup of world.cleanups.reverse()) await cleanup?.()
}

async function quietly(fn) {
  const previous = console.warn
  console.warn = () => {}
  try { return await fn() } finally { console.warn = previous }
}

test('apply registers the provider and an official transcript comes back optimized', async () => {
  const world = makeWorld()
  apply(world.ctx, {})
  assert.deepEqual([...world.registered.keys()], [SELF])

  const provider = world.registered.get(SELF)
  assert.equal(provider.info.name, 'SayPrompt')
  assert.equal(provider.info.location, 'cloud')
  assert.ok(provider.info.languages.includes('auto'))
  assert.equal(provider.preparation.snapshot().phase, 'ready')

  const audio = new Uint8Array([1, 2, 3])
  const result = await provider.transcribe({ audio, language: 'zh' }, new AbortController().signal)
  assert.equal(result.text, OPTIMIZED)
  assert.equal(result.audioSeconds, 1.25)
  assert.equal(result.inferenceSeconds, 0.42)
  assert.deepEqual(world.calls.base.map(entry => entry.id), ['deepseek-asr'])
  assert.deepEqual(world.calls.base[0].audio, audio)
  assert.deepEqual(world.calls.llmRoutes, [{ provider: 'deepseek-account', model: 'deepseek-flash' }])
  assert.match(world.calls.llmStream[0].messages[0].content[0].text, /今天的会议内容/)

  await dispose(world)
  assert.equal(world.registered.size, 0)
})

test('baseProvider can select the official local recognizer explicitly', async () => {
  const world = makeWorld()
  apply(world.ctx, { baseProvider: 'sensevoice-local' })
  const provider = world.registered.get(SELF)
  assert.equal(provider.info.location, 'host-local')
  const result = await provider.transcribe({ audio: new Uint8Array([1]), language: 'zh' }, new AbortController().signal)
  assert.equal(result.text, OPTIMIZED)
  assert.deepEqual(world.calls.base.map(entry => entry.id), ['sensevoice-local'])
  await dispose(world)
})

test('base selection reads the live speech service autoOrder', async () => {
  const world = makeWorld({ localReady: true, autoOrder: ['sensevoice-local', 'deepseek-asr'] })
  apply(world.ctx, {})
  const provider = world.registered.get(SELF)
  assert.equal(provider.info.location, 'host-local')
  await provider.transcribe({ audio: new Uint8Array([1]), language: 'zh' }, new AbortController().signal)
  assert.deepEqual(world.calls.base.map(entry => entry.id), ['sensevoice-local'])
  await dispose(world)
})

test('an optimization error returns the untouched raw transcript', async () => {
  const world = makeWorld({ llmError: new Error('model unavailable') })
  apply(world.ctx, {})
  const provider = world.registered.get(SELF)
  const result = await quietly(() =>
    provider.transcribe({ audio: new Uint8Array([1]), language: 'zh' }, new AbortController().signal))
  assert.equal(result.text, RAW)
  await dispose(world)
})

test('local sample metadata is omitted by default and attached only when recording is enabled', async () => {
  const off = makeWorld()
  apply(off.ctx, {})
  const offProvider = off.registered.get(SELF)
  const offResult = await offProvider.transcribe({ audio: new Uint8Array([1]), language: 'zh' }, new AbortController().signal)
  assert.equal('saypromptSample' in offResult, false)
  assert.deepEqual(offResult.saypromptCompletion, { before: RAW })
  await dispose(off)

  const on = makeWorld()
  apply(on.ctx, { recordSamples: true })
  const onProvider = on.registered.get(SELF)
  const onResult = await onProvider.transcribe({ audio: new Uint8Array([1]), language: 'zh' }, new AbortController().signal)
  assert.equal(onResult.text, OPTIMIZED)
  assert.deepEqual(onResult.saypromptSample, { raw: RAW, optimized: true })
  await dispose(on)

  const failed = makeWorld({ llmError: new Error('model unavailable') })
  apply(failed.ctx, { recordSamples: true })
  const failedProvider = failed.registered.get(SELF)
  const failedResult = await quietly(() =>
    failedProvider.transcribe({ audio: new Uint8Array([1]), language: 'zh' }, new AbortController().signal))
  assert.equal(failedResult.text, RAW)
  assert.deepEqual(failedResult.saypromptSample, { raw: RAW, optimized: false, code: 'model-error' })
  await dispose(failed)

  const disabled = makeWorld()
  apply(disabled.ctx, { recordSamples: true, enabled: false })
  const disabledProvider = disabled.registered.get(SELF)
  const disabledResult = await disabledProvider.transcribe(
    { audio: new Uint8Array([1]), language: 'zh' }, new AbortController().signal)
  assert.equal(disabledResult.text, RAW)
  assert.equal('saypromptSample' in disabledResult, false)
  await dispose(disabled)
})

test('debug metadata is omitted by default and attached only when debugLog is enabled', async () => {
  const off = makeWorld()
  apply(off.ctx, {})
  const offProvider = off.registered.get(SELF)
  const offResult = await offProvider.transcribe({ audio: new Uint8Array([1]), language: 'zh' }, new AbortController().signal)
  assert.equal('saypromptDebug' in offResult, false)
  await dispose(off)

  const on = makeWorld()
  apply(on.ctx, { debugLog: true })
  const onProvider = on.registered.get(SELF)
  const onResult = await onProvider.transcribe({ audio: new Uint8Array([1]), language: 'zh' }, new AbortController().signal)
  assert.equal(onResult.text, OPTIMIZED)
  const debug = onResult.saypromptDebug
  assert.equal(typeof debug.traceId, 'string')
  assert.ok(Number.isNaN(Date.parse(debug.at)) === false)
  assert.deepEqual(debug.stages.map(stage => stage.name), ['recognize', 'optimize'])
  assert.equal(debug.stages[0].ok, true)
  assert.match(debug.stages[0].detail, /provider=deepseek-asr/)
  assert.match(debug.stages[0].detail, new RegExp(`chars=${RAW.length}`))
  assert.equal(debug.stages[1].ok, true)
  assert.match(debug.stages[1].detail, /style=prompt/)
  const serialized = JSON.stringify(debug)
  assert.doesNotMatch(serialized, /会议内容|待办事项/)
  await dispose(on)

  const statusWorld = makeWorld()
  apply(statusWorld.ctx, { debugLog: true })
  const statusRoute = statusWorld.routes.find(route => route.path === STATUS_ROUTE)
  const statusResponse = await statusRoute.fetch(new Request(`http://localhost${STATUS_ROUTE}`))
  assert.deepEqual(await statusResponse.json(), { enabled: true, providerId: SELF, debugLog: true })
  await dispose(statusWorld)
})

test('a synced session context is sent to the optimizer for the next transcription only', async () => {
  const world = makeWorld()
  apply(world.ctx, { globalPrompt: '全局规则' })
  const route = world.routes.find(route => route.path === SESSION_CONTEXT_ROUTE)!
  const response = await route.fetch(new Request(`http://localhost${SESSION_CONTEXT_ROUTE}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      sessionId: 's1',
      context: { prompt: '会话专用提示', outline: '会话提纲', terms: ['旋涂'] },
    }),
  }))
  assert.deepEqual(await response.json(), { ok: true })

  const provider = world.registered.get(SELF)
  await provider.transcribe({ audio: new Uint8Array([1]), language: 'zh' }, new AbortController().signal)
  assert.match(world.calls.llmStream[0].system, /会话专用提示/)
  const user = world.calls.llmStream[0].messages[0].content[0].text
  assert.match(user, /<session_outline>/)
  assert.match(user, /会话提纲/)
  assert.match(user, /<session_terms>/)
  assert.match(user, /- 旋涂/)

  await provider.transcribe({ audio: new Uint8Array([1]), language: 'zh' }, new AbortController().signal)
  assert.doesNotMatch(world.calls.llmStream[1].system, /会话专用提示/)
  await dispose(world)
})

test('two synced session contexts stay paired with their transcriptions in order', async () => {
  const world = makeWorld()
  apply(world.ctx, { globalPrompt: '全局规则' })
  const route = world.routes.find(route => route.path === SESSION_CONTEXT_ROUTE)!
  const sync = async (sessionId: string, prompt: string): Promise<void> => {
    const response = await route.fetch(new Request(`http://localhost${SESSION_CONTEXT_ROUTE}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        sessionId,
        context: { prompt, outline: `${sessionId} 提纲`, terms: [`${sessionId} 术语`] },
      }),
    }))
    assert.equal(response.status, 200)
  }
  // The Client awaits each sync before starting its transcription. Two quick
  // recordings can still deliver both syncs before the first transcribe.
  await sync('s1', '会话一提示')
  await sync('s2', '会话二提示')
  const provider = world.registered.get(SELF)
  for (let index = 0; index < 3; index += 1) {
    await provider.transcribe({ audio: new Uint8Array([1]), language: 'zh' }, new AbortController().signal)
  }
  assert.match(world.calls.llmStream[0].system, /会话一提示/)
  assert.doesNotMatch(world.calls.llmStream[0].system, /会话二提示/)
  assert.match(world.calls.llmStream[1].system, /会话二提示/)
  assert.doesNotMatch(world.calls.llmStream[1].system, /会话一提示/)
  assert.doesNotMatch(world.calls.llmStream[2].system, /会话[一二]提示/)
  await dispose(world)
})

test('an empty session context consumes its own slot without clearing an earlier context', async () => {
  const world = makeWorld()
  apply(world.ctx, { globalPrompt: '全局规则' })
  const route = world.routes.find(route => route.path === SESSION_CONTEXT_ROUTE)!
  const sync = async (sessionId: string, context: unknown): Promise<void> => {
    const response = await route.fetch(new Request(`http://localhost${SESSION_CONTEXT_ROUTE}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sessionId, context }),
    }))
    assert.equal(response.status, 200)
  }
  await sync('s1', { prompt: '会话一提示', outline: '会话一提纲', terms: ['会话一术语'] })
  await sync('s2', null)
  const provider = world.registered.get(SELF)
  for (let index = 0; index < 2; index += 1) {
    await provider.transcribe({ audio: new Uint8Array([1]), language: 'zh' }, new AbortController().signal)
  }
  assert.match(world.calls.llmStream[0].system, /会话一提示/)
  assert.doesNotMatch(world.calls.llmStream[1].system, /会话一提示/)
  await dispose(world)
})

test('a recognition error propagates and never reaches the model', async () => {
  const world = makeWorld({ baseError: new Error('recognition failed') })
  apply(world.ctx, {})
  const provider = world.registered.get(SELF)
  await assert.rejects(
    provider.transcribe({ audio: new Uint8Array([1]), language: 'zh' }, new AbortController().signal),
    /recognition failed/,
  )
  assert.equal(world.calls.llmRoutes.length, 0)
  await dispose(world)
})

test('preparation actions are forwarded to the currently wrapped official recognizer', async () => {
  const world = makeWorld()
  apply(world.ctx, {})
  const provider = world.registered.get(SELF)
  provider.preparation.prepare({ downloadSource: 'https://example.test' })
  await provider.preparation.cancel()
  assert.deepEqual(world.calls.prepare, [
    { id: 'deepseek-asr', opts: { downloadSource: 'https://example.test' } },
  ])
  assert.deepEqual(world.calls.cancel, ['deepseek-asr'])
  await dispose(world)
})

test('exports a settings schema and reads live config changes on the next transcription', async () => {
  assert.equal(typeof Config.toJSON, 'function')
  const world = makeWorld()
  const live = { enabled: true, style: 'prompt' }
  apply(world.ctx, live)
  const provider = world.registered.get(SELF)

  await provider.transcribe({ audio: new Uint8Array([1]), language: 'zh' }, new AbortController().signal)
  assert.match(world.calls.llmStream[0].system, /Prompt 优化器/)

  live.style = 'polish'
  await provider.transcribe({ audio: new Uint8Array([1]), language: 'zh' }, new AbortController().signal)
  assert.match(world.calls.llmStream[1].system, /文字编辑/)

  live.enabled = false
  const before = world.calls.llmRoutes.length
  const result = await provider.transcribe({ audio: new Uint8Array([1]), language: 'zh' }, new AbortController().signal)
  assert.equal(result.text, RAW)
  assert.equal(world.calls.llmRoutes.length, before)
  await dispose(world)
})

test('registers the owner routes for status, re-optimize, learning and session context', async () => {
  const world = makeWorld()
  apply(world.ctx, {
    globalPrompt: '面向代码评审',
  })
  assert.deepEqual(world.routes.map(route => route.path), [
    STATUS_ROUTE, REOPTIMIZE_ROUTE, LEARN_ROUTE, GLOSSARY_SESSIONS_ROUTE, SESSION_PROMPT_ROUTE, SESSION_CONTEXT_ROUTE,
  ])

  const statusRoute = world.routes.find(route => route.path === STATUS_ROUTE)
  const statusResponse = await statusRoute.fetch(new Request(`http://localhost${STATUS_ROUTE}`))
  assert.deepEqual(await statusResponse.json(), { enabled: true, providerId: SELF })

  const reoptimizeRoute = world.routes.find(route => route.path === REOPTIMIZE_ROUTE)
  const response = await reoptimizeRoute.fetch(new Request(`http://localhost${REOPTIMIZE_ROUTE}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      text: '帮我看下旋图的方案',
    }),
  }))
  assert.deepEqual(await response.json(), { ok: true, text: OPTIMIZED })
  assert.match(world.calls.llmStream.at(-1).system, /面向代码评审/)
  assert.match(world.calls.llmStream.at(-1).messages[0].content[0].text, /帮我看下旋图的方案/)

  await dispose(world)
  assert.equal(world.routes.length, 0)
})
