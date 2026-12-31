import { test } from 'vitest'
import assert from 'node:assert/strict'

import { DEFAULT_CONFIG, type VoiceConfig } from '../src/config.js'
import {
  GLOSSARY_SESSIONS_ROUTE,
  LEARN_ROUTE,
  MAX_LEARN_SAMPLES,
  REOPTIMIZE_ROUTE,
  SESSION_CONTEXT_ROUTE,
  SESSION_PROMPT_ROUTE,
  STATUS_ROUTE,
} from '../src/contexts.js'
import { createVoiceContextRoutes } from '../src/routes.js'
import { resolveAnalysisTimeoutMs } from '../src/learn.js'
import { fingerprintSessionMessages } from '../src/fingerprint.js'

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

function makeSequencedContext(replies: Array<string | Error>) {
  const streams: any[] = []
  let callIndex = 0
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
            const reply = replies[Math.min(callIndex, replies.length - 1)]
            callIndex += 1
            return (async function* () {
              if (reply instanceof Error) throw reply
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

function post(body: unknown): Request {
  return new Request(`http://localhost${REOPTIMIZE_ROUTE}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
}

function postTo(path: string, body: unknown): Request {
  return new Request(`http://localhost${path}`, {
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
    [LEARN_ROUTE, ['POST']],
    [GLOSSARY_SESSIONS_ROUTE, ['POST']],
    [SESSION_PROMPT_ROUTE, ['POST']],
    [SESSION_CONTEXT_ROUTE, ['POST']],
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

test('reoptimize route sends the global prompt', async () => {
  const routes = makeRoutes({ ...DEFAULT_CONFIG, globalPrompt: '面向代码评审' })
  const response = await routes.reoptimize.fetch(post({
    text: '帮我看下旋图的方案',
  }))
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { ok: true, text: '请帮我检查旋涂方案。' })

  const stream = routes.streams[0]
  assert.match(stream.system, /全局优化 Prompt/)
  assert.match(stream.system, /面向代码评审/)
  const user = stream.messages[0].content[0].text
  assert.match(user, /<transcript>/)
  assert.match(user, /帮我看下旋图的方案/)
  assert.doesNotMatch(user, /<conversation_context>/)
})

test('reoptimize route optimizes the current text directly', async () => {
  const routes = makeRoutes()
  const response = await routes.reoptimize.fetch(post({ text: '帮我看下旋图的方案' }))
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { ok: true, text: '请帮我检查旋涂方案。' })
  assert.equal(routes.streams.length, 1)
  for (const stream of routes.streams) {
    assert.doesNotMatch(stream.messages[0].content[0].text, /<conversation_context>/)
  }
})

test('reoptimize route allows a long input when the model returns a bounded answer', async () => {
  const routes = makeRoutes({ ...DEFAULT_CONFIG, maxOutputChars: 50 })
  const response = await routes.reoptimize.fetch(post({
    text: '长'.repeat(150),
  }))
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { ok: true, text: '请帮我检查旋涂方案。' })
  assert.match(routes.streams[0].messages[0].content[0].text, /长{150}/)
})

test('reoptimize route rejects invalid input and disabled optimization', async () => {
  const routes = makeRoutes()
  assert.equal((await routes.reoptimize.fetch(post('not json'))).status, 400)
  assert.deepEqual(await (await routes.reoptimize.fetch(post('not json'))).json(), { ok: false, code: 'invalid' })
  assert.deepEqual(await (await routes.reoptimize.fetch(post({ text: ' ' }))).json(), { ok: false, code: 'invalid' })
  assert.deepEqual(await (await routes.reoptimize.fetch(post({
    text: '文本', sessionPrompt: { prompt: '只有提示' },
  }))).json(), { ok: false, code: 'invalid' })
  assert.equal(routes.streams.length, 0)

  const disabled = makeRoutes({ ...DEFAULT_CONFIG, enabled: false })
  assert.deepEqual(
    await (await disabled.reoptimize.fetch(post({ text: '文本' }))).json(),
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
    await (await reoptimize.fetch(post({ text: '帮我看下旋图的方案' }))).json(),
    { ok: false, code: 'no-route' },
  )

  const fidelity = makeRoutes(DEFAULT_CONFIG, '把方案改成别的。')
  const result = await (await fidelity.reoptimize.fetch(post({
    text: '把温度改成 300 度。',
  }))).json()
  assert.deepEqual(result, { ok: false, code: 'fidelity' })
})

test('learn route analyzes local samples for glossary suggestions', async () => {
  const samples = [
    { raw: '旋图方案', optimized: '旋图方案', finalText: '旋涂方案' },
    { raw: '看旋图', optimized: '看旋图', finalText: '看旋涂' },
  ]
  const glossaryRoutes = makeRoutes(DEFAULT_CONFIG, JSON.stringify({
    summary: '发现重复术语误识别',
    entries: [{ from: '旋图', to: '旋涂' }, { from: '旋图', to: '旋涂' }],
  }))
  const glossaryLearn = glossaryRoutes.routes.find(route => route.path === LEARN_ROUTE)!
  const glossaryResponse = await glossaryLearn.fetch(postTo(LEARN_ROUTE, { mode: 'glossary', samples }))
  assert.equal(glossaryResponse.status, 200)
  assert.deepEqual(await glossaryResponse.json(), {
    ok: true, mode: 'glossary', summary: '发现重复术语误识别', entries: [{ from: '旋图', to: '旋涂' }],
  })
  assert.match(glossaryRoutes.streams[0].system, /术语表整理助手/)
})

test('learn route validates input and reports model failures', async () => {
  const routes = makeRoutes(DEFAULT_CONFIG, 'not json')
  const learn = routes.routes.find(route => route.path === LEARN_ROUTE)!
  const sample = { raw: '原文', optimized: '优化', finalText: '最终' }
  assert.equal((await learn.fetch(postTo(LEARN_ROUTE, 'not json'))).status, 400)
  assert.deepEqual(await (await learn.fetch(postTo(LEARN_ROUTE, 'not json'))).json(), { ok: false, code: 'invalid' })
  assert.deepEqual(await (await learn.fetch(postTo(LEARN_ROUTE, { mode: 'other', samples: [sample] }))).json(), { ok: false, code: 'invalid' })
  assert.deepEqual(await (await learn.fetch(postTo(LEARN_ROUTE, { mode: 'glossary', samples: [] }))).json(), { ok: false, code: 'invalid' })
  assert.deepEqual(await (await learn.fetch(postTo(LEARN_ROUTE, {
    mode: 'glossary', samples: Array.from({ length: MAX_LEARN_SAMPLES + 1 }, () => sample),
  }))).json(), { ok: false, code: 'invalid' })
  assert.deepEqual(await (await learn.fetch(postTo(LEARN_ROUTE, {
    mode: 'glossary', samples: [{ raw: '长'.repeat(4001), optimized: '优化' }],
  }))).json(), { ok: false, code: 'invalid' })
  assert.deepEqual(await (await learn.fetch(postTo(LEARN_ROUTE, { mode: 'glossary', samples: [sample] }))).json(), {
    ok: false, code: 'bad-output',
  })
  assert.equal(routes.streams.length, 1)

  const noRoute = makeContext('不会用到')
  noRoute.ctx.get = () => undefined
  const noRouteRoutes = createVoiceContextRoutes(noRoute.ctx as any, () => DEFAULT_CONFIG)
  const noRouteLearn = noRouteRoutes.find(route => route.path === LEARN_ROUTE)!
  assert.deepEqual(await (await noRouteLearn.fetch(postTo(LEARN_ROUTE, { mode: 'glossary', samples: [sample] }))).json(), {
    ok: false, code: 'no-route',
  })
})

function rawUserEvent(seq: number, text: string) {
  return {
    type: 'user/message',
    seq,
    time: 100 + seq,
    data: {
      id: `u-${seq}`,
      source: { kind: 'user' },
      content: [{ type: 'text', text }],
    },
  }
}

function rawAssistantEvent(seq: number, text: string) {
  return {
    type: 'assistant/message',
    seq,
    time: 100 + seq,
    data: {
      message: {
        id: `a-${seq}`,
        content: [
          { type: 'reasoning', text: '不应进入提纲分析' },
          { type: 'text', text },
        ],
      },
    },
  }
}

test('conversation glossary route analyzes up to the five most recent valid conversations', async () => {
  const { ctx, streams } = makeContext(JSON.stringify({
    summary: '来自最近对话的术语',
    entries: [
      { from: '赛普特', to: 'SayPrompt' },
      { from: '旧词', to: '别的' },
      { from: '重复目标', to: '新词' },
      { from: '已有', to: '保留' },
    ],
  }))
  const records = [
    { header: { id: 'sub', createdAt: 900, origin: 'subagent' } },
    { header: { id: 's1', createdAt: 800 } },
    { header: { id: 's2', createdAt: 700 } },
    { header: { id: 'blank', createdAt: 650 } },
    { header: { id: 's3', createdAt: 600 } },
    { header: { id: 's4', createdAt: 500 } },
    { header: { id: 's5', createdAt: 400 } },
    { header: { id: 's6', createdAt: 300 } },
  ]
  const events: Record<string, unknown[]> = {
    sub: [rawUserEvent(1, '子会话不应读取')],
    s1: [rawUserEvent(1, '对话一提到 SayPrompt'), rawAssistantEvent(2, '回复一')],
    s2: [rawUserEvent(1, '对话二旋涂工艺')],
    blank: [],
    s3: [rawUserEvent(1, '对话三飞秒激光')],
    s4: [rawUserEvent(1, '对话四 DS H 缩写')],
    s5: [rawUserEvent(1, '对话五低共熔')],
    s6: [rawUserEvent(1, '第六个对话不应进入')],
  }
  const readIds: string[] = []
  const baseGet = ctx.get
  ;(ctx as any).get = (name: string) => {
    if (name === 'sessionQuery') {
      return {
        listSessions: async () => records,
        readSession: async (id: string) => {
          readIds.push(id)
          return { events: events[id] ?? [] }
        },
      }
    }
    return baseGet(name)
  }
  const routes = createVoiceContextRoutes(ctx as any, () => ({ ...DEFAULT_CONFIG, glossary: '旧词 => 新词' }))
  const route = routes.find(item => item.path === GLOSSARY_SESSIONS_ROUTE)!
  const response = await route.fetch(postTo(GLOSSARY_SESSIONS_ROUTE, {}))
  assert.equal(response.status, 200)
  const body = await response.json() as any
  assert.equal(body.ok, true)
  assert.equal(body.mode, 'glossary')
  assert.equal(body.summary, '来自最近对话的术语')
  assert.deepEqual(body.entries, [{ from: '赛普特', to: 'SayPrompt' }, { from: '已有', to: '保留' }])
  assert.equal(body.partial, undefined)
  assert.equal(body.reused, 0)
  assert.equal(body.analyzed, 5)
  assert.deepEqual(body.sessions.map((session: any) => session.sessionId), ['s1', 's2', 's3', 's4', 's5'])
  for (const session of body.sessions) {
    assert.match(session.fingerprint, /^sg1:/)
    assert.equal(typeof session.summary, 'string')
    assert.ok(Array.isArray(session.entries))
  }
  assert.deepEqual(readIds, ['s1', 's2', 'blank', 's3', 's4', 's5'])
  assert.equal(streams.length, 5)
  const contents = streams.map((stream) => {
    assert.match(stream.system, /术语表整理助手/)
    assert.match(stream.system, /最近若干个有效对话/)
    const user = stream.messages[0].content[0].text as string
    assert.match(user, /<messages>/)
    assert.match(user, /旧词 => 新词/)
    assert.doesNotMatch(user, /第六个对话不应进入/)
    assert.doesNotMatch(user, /子会话不应读取/)
    assert.doesNotMatch(user, /不应进入提纲分析/)
    return user
  })
  for (const marker of ['对话一提到 SayPrompt', '对话二旋涂工艺', '对话三飞秒激光', '对话四 DS H 缩写', '对话五低共熔']) {
    assert.equal(contents.filter(content => content.includes(marker)).length, 1)
  }
})

test('conversation glossary route reports no-conversation when no valid session exists', async () => {
  const { ctx, streams } = makeContext(JSON.stringify({ summary: '', entries: [] }))
  const baseGet = ctx.get
  ;(ctx as any).get = (name: string) => {
    if (name === 'sessionQuery') {
      return {
        listSessions: async () => [{ header: { id: 'blank', createdAt: 1 } }],
        readSession: async () => ({ events: [] }),
      }
    }
    return baseGet(name)
  }
  const routes = createVoiceContextRoutes(ctx as any, () => DEFAULT_CONFIG)
  const route = routes.find(item => item.path === GLOSSARY_SESSIONS_ROUTE)!
  assert.deepEqual(await (await route.fetch(postTo(GLOSSARY_SESSIONS_ROUTE, {}))).json(), {
    ok: false,
    code: 'no-conversation',
  })
  assert.equal(streams.length, 0)

  const unavailable = makeRoutes()
  const unavailableRoute = unavailable.routes.find(item => item.path === GLOSSARY_SESSIONS_ROUTE)!
  assert.deepEqual(await (await unavailableRoute.fetch(postTo(GLOSSARY_SESSIONS_ROUTE, {}))).json(), {
    ok: false,
    code: 'no-conversation',
  })
})

test('conversation glossary splits long conversations into batches without dropping content', async () => {
  const { ctx, streams } = makeSequencedContext([
    JSON.stringify({
      summary: '第一批说明',
      entries: [{ from: '赛普特', to: 'SayPrompt' }, { from: '旧词', to: '别的' }],
    }),
    JSON.stringify({
      summary: '第二批说明',
      entries: [{ from: '赛普特', to: 'SayPrompt' }, { from: '飞秒极光', to: '飞秒激光' }],
    }),
    JSON.stringify({ summary: '第三批说明', entries: [] }),
  ])
  const baseGet = ctx.get
  ;(ctx as any).get = (name: string) => {
    if (name === 'sessionQuery') {
      return {
        listSessions: async () => [{ header: { id: 'long', createdAt: 10 } }],
        readSession: async () => ({
          events: [
            rawUserEvent(1, `开头标记${'甲'.repeat(12000)}中间标记`),
            rawAssistantEvent(2, `${'乙'.repeat(12000)}结尾标记`),
          ],
        }),
      }
    }
    return baseGet(name)
  }
  const routes = createVoiceContextRoutes(ctx as any, () => ({ ...DEFAULT_CONFIG, glossary: '旧词 => 新词' }))
  const route = routes.find(item => item.path === GLOSSARY_SESSIONS_ROUTE)!
  const result = await (await route.fetch(postTo(GLOSSARY_SESSIONS_ROUTE, {}))).json() as any
  assert.equal(result.ok, true)
  assert.equal(result.partial, undefined)
  assert.deepEqual(result.entries, [
    { from: '赛普特', to: 'SayPrompt' },
    { from: '飞秒极光', to: '飞秒激光' },
  ])
  assert.equal(result.summary, '第一批说明；第二批说明；第三批说明')
  assert.equal(streams.length, 3)
  const contents = streams.map(stream => stream.messages[0].content[0].text as string)
  assert.match(contents[0], /本批次：第 1 \/ 3 批/)
  assert.match(contents[0], /开头标记/)
  assert.match(contents[2], /结尾标记/)
  const joined = contents.join('\n')
  assert.equal((joined.match(/甲/g) ?? []).length, 12000)
  assert.equal((joined.match(/乙/g) ?? []).length, 12000)
  assert.match(joined, /中间标记/)
})

test('conversation glossary reports partial results when one batch fails', async () => {
  const { ctx, streams } = makeSequencedContext([
    JSON.stringify({ summary: '已完成批次', entries: [{ from: '误一', to: '正一' }] }),
    new Error('model unavailable'),
  ])
  const baseGet = ctx.get
  ;(ctx as any).get = (name: string) => {
    if (name === 'sessionQuery') {
      return {
        listSessions: async () => [{ header: { id: 'long', createdAt: 10 } }],
        readSession: async () => ({ events: [rawUserEvent(1, '长'.repeat(20000))] }),
      }
    }
    return baseGet(name)
  }
  const routes = createVoiceContextRoutes(ctx as any, () => DEFAULT_CONFIG)
  const route = routes.find(item => item.path === GLOSSARY_SESSIONS_ROUTE)!
  const result = await (await route.fetch(postTo(GLOSSARY_SESSIONS_ROUTE, {}))).json() as any
  assert.equal(streams.length, 2)
  assert.deepEqual(result, {
    ok: true,
    mode: 'glossary',
    summary: '已完成批次',
    entries: [{ from: '误一', to: '正一' }],
    partial: true,
    reused: 0,
    analyzed: 0,
    sessions: [],
  })
})

test('conversation glossary fails when every batch fails', async () => {
  const { ctx, streams } = makeSequencedContext([new Error('model unavailable'), new Error('model unavailable')])
  const baseGet = ctx.get
  ;(ctx as any).get = (name: string) => {
    if (name === 'sessionQuery') {
      return {
        listSessions: async () => [{ header: { id: 'long', createdAt: 10 } }],
        readSession: async () => ({ events: [rawUserEvent(1, '长'.repeat(20000))] }),
      }
    }
    return baseGet(name)
  }
  const routes = createVoiceContextRoutes(ctx as any, () => DEFAULT_CONFIG)
  const route = routes.find(item => item.path === GLOSSARY_SESSIONS_ROUTE)!
  assert.deepEqual(await (await route.fetch(postTo(GLOSSARY_SESSIONS_ROUTE, {}))).json(), {
    ok: false,
    code: 'model-error',
  })
  assert.equal(streams.length, 2)
})

test('conversation glossary reuses unchanged cached sessions and only analyzes changed ones', async () => {
  const records = [
    { header: { id: 's1', createdAt: 20 } },
    { header: { id: 's2', createdAt: 10 } },
  ]
  const events: Record<string, unknown[]> = {
    s1: [rawUserEvent(1, '对话一提到 SayPrompt')],
    s2: [rawUserEvent(1, '对话二旋涂工艺')],
  }
  const { ctx, streams } = makeSequencedContext([
    JSON.stringify({ summary: '新对话摘要', entries: [{ from: '新误', to: '新正' }] }),
  ])
  const baseGet = ctx.get
  ;(ctx as any).get = (name: string) => {
    if (name === 'sessionQuery') {
      return {
        listSessions: async () => records,
        readSession: async (id: string) => ({ events: events[id] ?? [] }),
      }
    }
    return baseGet(name)
  }
  const routes = createVoiceContextRoutes(ctx as any, () => ({ ...DEFAULT_CONFIG, glossary: '旧词 => 新词' }))
  const route = routes.find(item => item.path === GLOSSARY_SESSIONS_ROUTE)!
  const s1Messages = [rawUserEvent(1, '对话一提到 SayPrompt')]
    .map(event => ({ role: 'user' as const, text: String((event.data.content[0] as any).text) }))
  const cache = [
    {
      sessionId: 's1',
      fingerprint: fingerprintSessionMessages(s1Messages),
      summary: '旧对话摘要',
      entries: [{ from: '赛普特', to: 'SayPrompt' }],
    },
    {
      sessionId: 's2',
      fingerprint: 'sg1:stale',
      summary: '过期摘要',
      entries: [{ from: '不应复用', to: '旧结果' }],
    },
  ]

  const first = await (await route.fetch(postTo(GLOSSARY_SESSIONS_ROUTE, { cache }))).json() as any
  assert.equal(first.ok, true)
  assert.equal(streams.length, 1)
  assert.match(streams[0].messages[0].content[0].text, /对话二旋涂工艺/)
  assert.doesNotMatch(streams[0].messages[0].content[0].text, /对话一提到 SayPrompt/)
  assert.equal(first.reused, 1)
  assert.equal(first.analyzed, 1)
  assert.equal(first.partial, undefined)
  assert.equal(first.summary, '旧对话摘要；新对话摘要')
  assert.deepEqual(first.entries, [
    { from: '赛普特', to: 'SayPrompt' },
    { from: '新误', to: '新正' },
  ])
  assert.deepEqual(first.sessions.map((session: any) => session.sessionId), ['s1', 's2'])
  assert.notEqual(first.sessions[1].fingerprint, 'sg1:stale')

  const second = await (await route.fetch(postTo(GLOSSARY_SESSIONS_ROUTE, { cache: first.sessions }))).json() as any
  assert.equal(second.ok, true)
  assert.equal(streams.length, 1)
  assert.equal(second.reused, 2)
  assert.equal(second.analyzed, 0)
  assert.equal(second.summary, first.summary)
  assert.deepEqual(second.entries, first.entries)
})

test('conversation glossary caches sessions that produced no suggestions', async () => {
  const { ctx, streams } = makeContext(JSON.stringify({ summary: '', entries: [] }))
  const baseGet = ctx.get
  ;(ctx as any).get = (name: string) => {
    if (name === 'sessionQuery') {
      return {
        listSessions: async () => [{ header: { id: 'empty', createdAt: 1 } }],
        readSession: async () => ({ events: [rawUserEvent(1, '普通讨论')] }),
      }
    }
    return baseGet(name)
  }
  const routes = createVoiceContextRoutes(ctx as any, () => DEFAULT_CONFIG)
  const route = routes.find(item => item.path === GLOSSARY_SESSIONS_ROUTE)!
  const first = await (await route.fetch(postTo(GLOSSARY_SESSIONS_ROUTE, {}))).json() as any
  assert.equal(first.ok, true)
  assert.equal(streams.length, 1)
  assert.equal(first.analyzed, 1)
  assert.equal(first.reused, 0)
  assert.deepEqual(first.entries, [])
  assert.equal(first.sessions.length, 1)
  assert.deepEqual(first.sessions[0].entries, [])

  const second = await (await route.fetch(postTo(GLOSSARY_SESSIONS_ROUTE, { cache: first.sessions }))).json() as any
  assert.equal(second.ok, true)
  assert.equal(streams.length, 1)
  assert.equal(second.reused, 1)
  assert.equal(second.analyzed, 0)
  assert.deepEqual(second.entries, [])
})

test('conversation glossary filters newly saved terms out of cached suggestions', async () => {
  const records = [{ header: { id: 's1', createdAt: 1 } }]
  const events = { s1: [rawUserEvent(1, '讨论 SayPrompt')] }
  const { ctx } = makeContext(JSON.stringify({ summary: '', entries: [] }))
  const baseGet = ctx.get
  ;(ctx as any).get = (name: string) => {
    if (name === 'sessionQuery') {
      return {
        listSessions: async () => records,
        readSession: async () => ({ events: events.s1 }),
      }
    }
    return baseGet(name)
  }
  let glossary = ''
  const routes = createVoiceContextRoutes(ctx as any, () => ({ ...DEFAULT_CONFIG, glossary }))
  const route = routes.find(item => item.path === GLOSSARY_SESSIONS_ROUTE)!
  const cache = [{
    sessionId: 's1',
    fingerprint: fingerprintSessionMessages([{ role: 'user', text: '讨论 SayPrompt' }]),
    summary: '摘要',
    entries: [
      { from: '赛普特', to: 'SayPrompt' },
      { from: '飞秒极光', to: '飞秒激光' },
    ],
  }]
  const first = await (await route.fetch(postTo(GLOSSARY_SESSIONS_ROUTE, { cache }))).json() as any
  assert.equal(first.reused, 1)
  assert.deepEqual(first.entries, [
    { from: '赛普特', to: 'SayPrompt' },
    { from: '飞秒极光', to: '飞秒激光' },
  ])
  glossary = '赛普特 => SayPrompt'
  const second = await (await route.fetch(postTo(GLOSSARY_SESSIONS_ROUTE, { cache: first.sessions }))).json() as any
  assert.equal(second.reused, 1)
  assert.deepEqual(second.entries, [{ from: '飞秒极光', to: '飞秒激光' }])
})

test('learn route passes cached pending suggestions to the model and filters duplicates', async () => {
  const { ctx, streams } = makeContext(JSON.stringify({
    summary: '新增术语',
    entries: [{ from: '旋图', to: '旋涂' }, { from: '新误', to: '新正' }],
  }))
  const routes = createVoiceContextRoutes(ctx as any, () => DEFAULT_CONFIG)
  const learn = routes.find(route => route.path === LEARN_ROUTE)!
  const sample = { raw: '新误样本', optimized: '新误样本', finalText: '新正样本' }
  const response = await learn.fetch(postTo(LEARN_ROUTE, {
    mode: 'glossary',
    samples: [sample],
    existingEntries: [{ from: '旋图', to: '旋涂' }],
  }))
  assert.deepEqual(await response.json(), {
    ok: true,
    mode: 'glossary',
    summary: '新增术语',
    entries: [{ from: '新误', to: '新正' }],
  })
  assert.equal(streams.length, 1)
  const user = streams[0].messages[0].content[0].text as string
  assert.match(user, /<pending_suggestions>/)
  assert.match(user, /旋图/)
  assert.match(streams[0].system, /已有待确认建议/)
})

test('analysis calls use a longer timeout floor than transcript optimization', () => {
  assert.equal(resolveAnalysisTimeoutMs({ timeoutMs: 20000 }), 60000)
  assert.equal(resolveAnalysisTimeoutMs({ timeoutMs: 60000 }), 60000)
  assert.equal(resolveAnalysisTimeoutMs({ timeoutMs: 90000 }), 90000)
  assert.equal(resolveAnalysisTimeoutMs({ timeoutMs: 180000 }), 180000)
})

test('session prompt route reads all valid conversation turns and returns outline, terms and prompt', async () => {
  const { ctx, streams } = makeContext(JSON.stringify({
    summary: '会话围绕旋涂工艺展开',
    outline: '1. 目标：确认旋涂方案\n2. 待办：补充温度参数',
    terms: ['旋涂', 'SayPrompt', '旋涂'],
    prompt: '仅当前会话使用的提示',
  }))
  const baseGet = ctx.get
  ;(ctx as any).get = (name: string) => {
    if (name === 'sessionQuery') {
      return {
        readSession: async () => ({
          events: [
            rawUserEvent(1, '我们讨论旋涂方案'),
            rawAssistantEvent(2, '建议用旋涂工艺'),
            { type: 'tool/call', seq: 3, time: 103, data: { name: 'bash', arguments: '{}' } },
            rawUserEvent(4, '记下待办'),
          ],
        }),
      }
    }
    return baseGet(name)
  }
  const routes = createVoiceContextRoutes(ctx as any, () => ({
    ...DEFAULT_CONFIG,
    globalPrompt: '旧全局规则',
    glossary: '旋图 => 旋涂',
  }))
  const route = routes.find(item => item.path === SESSION_PROMPT_ROUTE)!
  const response = await route.fetch(postTo(SESSION_PROMPT_ROUTE, { sessionId: 's1' }))
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), {
    ok: true,
    summary: '会话围绕旋涂工艺展开',
    outline: '1. 目标：确认旋涂方案\n2. 待办：补充温度参数',
    terms: ['旋涂', 'SayPrompt'],
    prompt: '仅当前会话使用的提示',
  })
  const stream = streams[0]
  assert.match(stream.system, /当前会话/)
  const user = stream.messages[0].content[0].text
  assert.match(user, /<conversation>/)
  assert.match(user, /我们讨论旋涂方案/)
  assert.match(user, /建议用旋涂工艺/)
  assert.match(user, /旧全局规则/)
  assert.match(user, /旋图 => 旋涂/)
  assert.doesNotMatch(user, /不应进入提纲分析/)
  assert.doesNotMatch(user, /tool\/call/)
  assert.match(user, /记下待办/)

  assert.equal((await route.fetch(postTo(SESSION_PROMPT_ROUTE, {}))).status, 400)
  const emptyContext = makeContext()
  ;(emptyContext.ctx as any).get = (name: string) => {
    if (name === 'sessionQuery') return { readSession: async () => ({ events: [] }) }
    return name === 'agentDefaultModel'
      ? { currentSelection: () => ({ provider: 'deepseek-account', model: 'deepseek-flash' }) }
      : undefined
  }
  const emptyRoute = createVoiceContextRoutes(emptyContext.ctx as any, () => DEFAULT_CONFIG)
    .find(item => item.path === SESSION_PROMPT_ROUTE)!
  assert.deepEqual(await (await emptyRoute.fetch(postTo(SESSION_PROMPT_ROUTE, { sessionId: 'empty' }))).json(), {
    ok: false, code: 'no-conversation',
  })
})

test('session context route sets and clears the active transcription context', async () => {
  const registry: { entries: Array<{ sessionId: string; context: unknown; at: number }> } = { entries: [] }
  const routes = createVoiceContextRoutes(makeContext().ctx as any, () => DEFAULT_CONFIG, registry as any)
  const route = routes.find(item => item.path === SESSION_CONTEXT_ROUTE)!
  const setResponse = await route.fetch(postTo(SESSION_CONTEXT_ROUTE, {
    sessionId: 's1',
    context: { prompt: '提示', outline: '提纲', terms: ['旋涂'] },
  }))
  assert.deepEqual(await setResponse.json(), { ok: true })
  assert.equal(registry.entries.length, 1)
  assert.equal(registry.entries[0].sessionId, 's1')
  assert.equal(typeof registry.entries[0].at, 'number')
  assert.deepEqual(registry.entries[0].context, { prompt: '提示', outline: '提纲', terms: ['旋涂'] })
  const clearResponse = await route.fetch(postTo(SESSION_CONTEXT_ROUTE, { sessionId: 's1', context: null }))
  assert.deepEqual(await clearResponse.json(), { ok: true })
  assert.equal(registry.entries.length, 2)
  assert.equal(registry.entries[1].sessionId, 's1')
  assert.equal(typeof registry.entries[1].at, 'number')
  assert.equal(registry.entries[1].context, null)
  assert.equal((await route.fetch(postTo(SESSION_CONTEXT_ROUTE, { sessionId: 's1', context: { prompt: '' } }))).status, 400)

  const noRegistry = createVoiceContextRoutes(makeContext().ctx as any, () => DEFAULT_CONFIG)
    .find(item => item.path === SESSION_CONTEXT_ROUTE)!
  assert.deepEqual(await (await noRegistry.fetch(postTo(SESSION_CONTEXT_ROUTE, {
    sessionId: 's1', context: { prompt: '提示', outline: '提纲', terms: [] },
  }))).json(), { ok: false, code: 'config-unavailable' })
})

test('reoptimize route sends the session prompt, outline and terms to the model', async () => {
  const routes = makeRoutes({ ...DEFAULT_CONFIG, globalPrompt: '全局规则' }, '优化后的文本')
  const response = await routes.reoptimize.fetch(post({
    text: '帮我看下旋图',
    sessionPrompt: { prompt: '会话提示', outline: '会话提纲', terms: ['旋涂'] },
  }))
  assert.deepEqual(await response.json(), { ok: true, text: '优化后的文本' })
  const stream = routes.streams[0]
  assert.match(stream.system, /会话提示/)
  const user = stream.messages[0].content[0].text
  assert.match(user, /<session_outline>/)
  assert.match(user, /会话提纲/)
  assert.match(user, /<session_terms>/)
  assert.match(user, /- 旋涂/)

  const invalid = await routes.reoptimize.fetch(post({
    text: '文本', sessionPrompt: { prompt: '提示' },
  }))
  assert.equal(invalid.status, 400)
  assert.deepEqual(await invalid.json(), { ok: false, code: 'invalid' })
})
