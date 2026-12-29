import { test } from 'vitest'
import assert from 'node:assert/strict'

import { DEFAULT_CONFIG, type VoiceConfig } from '../src/config.js'
import {
  MAX_CONTEXT_MESSAGE_CHARS,
  MAX_CONTEXT_MESSAGES,
  REOPTIMIZE_ROUTE,
  STATUS_ROUTE,
} from '../src/contexts.js'
import { createVoiceContextRoutes } from '../src/routes.js'

function makeContext(reply = '请帮我检查旋涂方案。') {
  const streams: any[] = []
  const ctx = {
    get(name: string) {
      if (name === 'agentDefaultModel') return { currentSelection: () => ({ provider: 'deepseek-account', model: 'deepseek-flash' }) }
      return undefined
    },
    llm: {
      async prepareCall() {
        return {
          config: { provider: 'deepseek-account', model: 'deepseek-flash' },
          stream(options: any) {
            streams.push(options)
            return (async function* () {
              yield { type: 'text-delta', index: 0, text: reply }
              yield { type: 'finish', reason: { kind: 'stop' } }
            })()
          },
        }
      },
    },
  }
  return { ctx, streams }
}

function makeRoutes(config: VoiceConfig = DEFAULT_CONFIG, reply?: string) {
  const { ctx, streams } = makeContext(reply)
  const routes = createVoiceContextRoutes(ctx as any, () => config)
  return {
    routes,
    streams,
    reoptimize: routes.find(route => route.path === REOPTIMIZE_ROUTE)!,
  }
}

function post(body: unknown): Request {
  return new Request(`http://localhost${REOPTIMIZE_ROUTE}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
}

test('registers owner-only status and re-optimize routes', () => {
  const { routes } = makeRoutes()
  assert.deepEqual(routes.map(route => [route.path, route.methods]), [
    [STATUS_ROUTE, ['GET']],
    [REOPTIMIZE_ROUTE, ['POST']],
  ])
})

test('status route reports the live provider id and enabled switch', async () => {
  const routes = makeRoutes({ ...DEFAULT_CONFIG, providerId: 'custom-sayprompt', enabled: false })
  const status = routes.routes.find(route => route.path === STATUS_ROUTE)!
  const response = await status.fetch(new Request(`http://localhost${STATUS_ROUTE}`))
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  assert.deepEqual(await response.json(), { enabled: false, providerId: 'custom-sayprompt' })
})

test('reoptimize route sends selected conversation messages and the global prompt', async () => {
  const routes = makeRoutes({ ...DEFAULT_CONFIG, globalPrompt: '面向代码评审' })
  const response = await routes.reoptimize.fetch(post({
    text: '帮我看下旋图的方案',
    messages: [
      { role: 'user', text: '我们刚才在讨论旋涂工艺。' },
      { role: 'assistant', text: '旋图是旋涂的误识别。' },
    ],
  }))
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { ok: true, text: '请帮我检查旋涂方案。' })

  const stream = routes.streams[0]
  assert.match(stream.system, /全局优化 Prompt/)
  assert.match(stream.system, /面向代码评审/)
  const user = stream.messages[0].content[0].text
  assert.match(user, /<conversation_context>/)
  assert.match(user, /<message role="user">\n我们刚才在讨论旋涂工艺。\n<\/message>/)
  assert.match(user, /<message role="assistant">\n旋图是旋涂的误识别。\n<\/message>/)
})

test('reoptimize route optimizes the current text directly without selected messages', async () => {
  const routes = makeRoutes()
  for (const body of [
    { text: '帮我看下旋图的方案', messages: [] },
    { text: '帮我看下旋图的方案' },
  ]) {
    const response = await routes.reoptimize.fetch(post(body))
    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), { ok: true, text: '请帮我检查旋涂方案。' })
  }
  assert.equal(routes.streams.length, 2)
  for (const stream of routes.streams) {
    assert.doesNotMatch(stream.messages[0].content[0].text, /<conversation_context>/)
  }
})

test('reoptimize route allows a long input when the model returns a bounded answer', async () => {
  const routes = makeRoutes({ ...DEFAULT_CONFIG, maxOutputChars: 50 })
  const response = await routes.reoptimize.fetch(post({
    text: '长'.repeat(150),
    messages: [],
  }))
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { ok: true, text: '请帮我检查旋涂方案。' })
  assert.match(routes.streams[0].messages[0].content[0].text, /长{150}/)
})

test('reoptimize route rejects invalid input and disabled optimization', async () => {
  const routes = makeRoutes()
  const validMessage = [{ role: 'assistant', text: '上一条回复' }]
  assert.equal((await routes.reoptimize.fetch(post('not json'))).status, 400)
  assert.deepEqual(await (await routes.reoptimize.fetch(post('not json'))).json(), { ok: false, code: 'invalid' })
  assert.deepEqual(await (await routes.reoptimize.fetch(post({ text: '文本', messages: [{ role: 'system', text: 'x' }] }))).json(), { ok: false, code: 'invalid' })
  assert.deepEqual(await (await routes.reoptimize.fetch(post({ text: '文本', messages: [{ role: 'user', text: ' ' }] }))).json(), { ok: false, code: 'invalid' })
  assert.deepEqual(await (await routes.reoptimize.fetch(post({
    text: '文本',
    messages: Array.from({ length: MAX_CONTEXT_MESSAGES + 1 }, () => ({ role: 'user', text: '历史' })),
  }))).json(), { ok: false, code: 'invalid' })
  assert.deepEqual(await (await routes.reoptimize.fetch(post({
    text: '文本',
    messages: [{ role: 'user', text: 'x'.repeat(MAX_CONTEXT_MESSAGE_CHARS + 1) }],
  }))).json(), { ok: false, code: 'invalid' })
  assert.deepEqual(await (await routes.reoptimize.fetch(post({ text: ' ', messages: validMessage }))).json(), { ok: false, code: 'invalid' })
  assert.equal(routes.streams.length, 0)

  const disabled = makeRoutes({ ...DEFAULT_CONFIG, enabled: false })
  assert.deepEqual(
    await (await disabled.reoptimize.fetch(post({ text: '文本', messages: validMessage }))).json(),
    { ok: false, code: 'disabled' },
  )
  assert.equal(disabled.streams.length, 0)
})

test('reoptimize route reports fallback codes without throwing', async () => {
  const noRoute = makeContext('不会用到')
  noRoute.ctx.get = () => undefined
  const routes = createVoiceContextRoutes(noRoute.ctx as any, () => DEFAULT_CONFIG)
  const reoptimize = routes.find(route => route.path === REOPTIMIZE_ROUTE)!
  assert.deepEqual(
    await (await reoptimize.fetch(post({ text: '帮我看下旋图的方案', messages: [{ role: 'assistant', text: '历史' }] }))).json(),
    { ok: false, code: 'no-route' },
  )

  const fidelity = makeRoutes(DEFAULT_CONFIG, '把方案改成别的。')
  const result = await (await fidelity.reoptimize.fetch(post({
    text: '把温度改成 300 度。',
    messages: [{ role: 'assistant', text: '历史' }],
  }))).json()
  assert.deepEqual(result, { ok: false, code: 'fidelity' })
})
