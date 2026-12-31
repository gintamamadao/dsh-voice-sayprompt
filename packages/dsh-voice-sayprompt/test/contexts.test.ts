import { test } from 'vitest'
import assert from 'node:assert/strict'

import {
  GLOSSARY_SESSIONS_ROUTE,
  LEARN_ROUTE,
  MAX_SESSION_CONTEXT_QUEUE,
  MAX_SESSION_MESSAGE_CHARS,
  MAX_SESSION_MESSAGES,
  MAX_SESSION_TOTAL_CHARS,
  REOPTIMIZE_ROUTE,
  SESSION_CONTEXT_TTL_MS,
  SESSION_CONTEXT_ROUTE,
  SESSION_PROMPT_ROUTE,
  STATUS_ROUTE,
  enqueueSessionContext,
  extractAllSessionMessages,
  extractFullSessionMessages,
  extractSentUserMessages,
  takeSessionContext,
} from '../src/contexts.js'
import { createVoiceContextsApi } from '../src/context-api.js'

function userEvent(seq: number, text: string, sourceKind = 'user') {
  return {
    type: 'event',
    event: {
      type: 'user/message',
      seq,
      time: 100 + seq,
      surfaceOp: 'append',
      data: {
        id: `u-${seq}`,
        source: { kind: sourceKind },
        content: [{ type: 'text', text }],
      },
    },
  }
}

function assistantEvent(seq: number, text: string) {
  return {
    type: 'event',
    event: {
      type: 'assistant/message',
      seq,
      time: 100 + seq,
      surfaceOp: 'append',
      data: {
        message: {
          id: `a-${seq}`,
          content: [
            { type: 'reasoning', text: '不应进入上下文' },
            { type: 'text', text },
            { type: 'tool-call', id: 'call-1', name: 'bash', arguments: '{}' },
          ],
        },
      },
    },
  }
}

test('extractFullSessionMessages keeps human/assistant text and ignores injected or transient rows', () => {
  const messages = extractFullSessionMessages([
    userEvent(1, '上一句用户消息'),
    userEvent(2, '系统注入的内容', 'injected'),
    assistantEvent(3, '上一条助手回复'),
    { type: 'transient', event: { type: 'assistant/live-chunk', seq: 4, time: 104, data: {} } },
    { type: 'event', event: { type: 'tool/call', seq: 5, time: 105, data: {} } },
    userEvent(6, '   '),
  ])
  assert.deepEqual(messages, [
    { id: 'msg-1', seq: 1, role: 'user', text: '上一句用户消息', time: 101 },
    { id: 'msg-3', seq: 3, role: 'assistant', text: '上一条助手回复', time: 103 },
  ])
})

test('extractAllSessionMessages keeps every valid turn without the session-prompt truncation limits', () => {
  const long = '长'.repeat(MAX_SESSION_MESSAGE_CHARS + 100)
  const entries = Array.from({ length: MAX_SESSION_MESSAGES + 5 }, (_, index) =>
    userEvent(index + 1, `消息 ${index + 1}`))
  entries.push(userEvent(MAX_SESSION_MESSAGES + 6, long))
  const all = extractAllSessionMessages(entries)
  assert.equal(all.length, MAX_SESSION_MESSAGES + 6)
  assert.equal(all[0].seq, 1)
  assert.equal(all.at(-1)?.seq, MAX_SESSION_MESSAGES + 6)
  assert.equal(all.at(-1)?.text.length, long.length)
})

test('extractSentUserMessages returns only full direct human messages from appended entries', () => {
  const long = '长'.repeat(MAX_SESSION_MESSAGE_CHARS + 100)
  const messages = extractSentUserMessages([
    userEvent(1, '实际发送的用户消息'),
    userEvent(2, '系统注入', 'injected'),
    assistantEvent(3, '助手回复'),
    userEvent(4, long),
    { type: 'transient', event: { type: 'assistant/live-chunk', seq: 5, time: 105, data: {} } },
  ])
  assert.deepEqual(messages, [
    { seq: 1, text: '实际发送的用户消息' },
    { seq: 4, text: long },
  ])
  assert.equal(messages[1].text.length, MAX_SESSION_MESSAGE_CHARS + 100)
})

test('extractFullSessionMessages honors surface replacement ranges', () => {
  const messages = extractFullSessionMessages([
    userEvent(1, '旧用户消息'),
    assistantEvent(2, '旧助手回复'),
    {
      type: 'event',
      event: {
        type: 'user/message',
        seq: 3,
        time: 103,
        surfaceOp: { op: 'replace', startSeq: 1, endSeq: 2 },
        data: { id: 'u-3', source: { kind: 'compact-checkpoint' }, content: [{ type: 'text', text: '压缩摘要' }] },
      },
    },
    userEvent(4, '新用户消息'),
  ])
  assert.deepEqual(messages, [
    { id: 'msg-4', seq: 4, role: 'user', text: '新用户消息', time: 104 },
  ])
})

test('extractFullSessionMessages bounds counts, message length and total length', () => {
  const entries = Array.from({ length: MAX_SESSION_MESSAGES + 5 }, (_, index) =>
    userEvent(index + 1, `消息 ${index + 1}`))
  const recent = extractFullSessionMessages(entries)
  assert.equal(recent.length, MAX_SESSION_MESSAGES)
  assert.equal(recent[0].seq, 6)
  assert.equal(recent.at(-1)?.seq, MAX_SESSION_MESSAGES + 5)

  const long = extractFullSessionMessages([
    userEvent(1, '长'.repeat(MAX_SESSION_MESSAGE_CHARS + 100)),
    assistantEvent(2, '回复'),
  ])
  assert.equal(long.length, 2)
  assert.equal(long[0].text.length, MAX_SESSION_MESSAGE_CHARS)
  assert.ok(long[0].text.endsWith('…'))

  const quoted = extractFullSessionMessages(entries.slice(0, 20).map((entry, index) =>
    userEvent(index + 1, '字'.repeat(MAX_SESSION_MESSAGE_CHARS))))
  const total = quoted.reduce((sum, message) => sum + message.text.length, 0)
  assert.ok(total <= MAX_SESSION_TOTAL_CHARS)
  assert.equal(quoted.at(-1)?.seq, 20)
  assert.ok(quoted.length < 20)
})

test('context API calls status and the re-optimize route without selected messages', async () => {
  const seen: Array<{ input: unknown; init: RequestInit | undefined }> = []
  const api = createVoiceContextsApi({
    fetcher: async (input, init) => {
      seen.push({ input, init })
      if (input === STATUS_ROUTE) {
        return new Response(JSON.stringify({ enabled: true, providerId: 'voice-prompt-optimizer' }), { status: 200 })
      }
      return new Response(JSON.stringify({ ok: true, text: '重新优化后的文本' }), { status: 200 })
    },
  })
  assert.deepEqual(await api.status(), { enabled: true, providerId: 'voice-prompt-optimizer' })
  assert.deepEqual(await api.reoptimize({ text: '原文' }), { ok: true, text: '重新优化后的文本' })
  assert.equal(seen[0].input, STATUS_ROUTE)
  assert.equal(seen[1].input, REOPTIMIZE_ROUTE)
  assert.equal(seen[1].init?.method, 'POST')
  assert.deepEqual(JSON.parse(String(seen[1].init?.body)), { text: '原文' })

  const offline = createVoiceContextsApi({ fetcher: async () => { throw new Error('offline') } })
  assert.equal(await offline.status(), undefined)
  assert.deepEqual(await offline.reoptimize({ text: '原文' }), { ok: false, code: 'network' })
})

test('context API keeps the optional debugLog flag from the status route', async () => {
  const api = createVoiceContextsApi({
    fetcher: async () => new Response(JSON.stringify({
      enabled: true, providerId: 'voice-prompt-optimizer', debugLog: true,
    }), { status: 200 }),
  })
  assert.deepEqual(await api.status(), {
    enabled: true, providerId: 'voice-prompt-optimizer', debugLog: true,
  })
})

test('session context queue pairs entries in order, drops stale ones and stays bounded', () => {
  const context = { prompt: '会话提示', outline: '会话提纲', terms: ['旋涂'] }
  const registry: Parameters<typeof enqueueSessionContext>[0] = { entries: [] }

  enqueueSessionContext(registry, 's1', context, 1000)
  enqueueSessionContext(registry, 's2', null, 1001)
  assert.equal(takeSessionContext(registry, 1002)?.sessionId, 's1')
  assert.deepEqual(takeSessionContext(registry, 1003)?.context, null)
  assert.equal(takeSessionContext(registry, 1004), undefined)

  enqueueSessionContext(registry, 'stale', context, 0)
  enqueueSessionContext(registry, 'fresh', context, SESSION_CONTEXT_TTL_MS + 1000)
  assert.equal(takeSessionContext(registry, SESSION_CONTEXT_TTL_MS + 1001)?.sessionId, 'fresh')

  for (let index = 0; index < MAX_SESSION_CONTEXT_QUEUE + 5; index += 1) {
    enqueueSessionContext(registry, `s${index}`, context, 2000 + index)
  }
  assert.equal(registry.entries.length, MAX_SESSION_CONTEXT_QUEUE)
  assert.equal(registry.entries[0].sessionId, 's5')
})

test('context API maps HTTP failures and unknown responses safely', async () => {
  const invalid = createVoiceContextsApi({
    fetcher: async () => new Response(JSON.stringify({ ok: false, code: 'invalid' }), { status: 400 }),
  })
  assert.deepEqual(await invalid.reoptimize({ text: '原文' }), { ok: false, code: 'invalid' })
  const broken = createVoiceContextsApi({
    fetcher: async () => new Response('not json', { status: 500 }),
  })
  assert.deepEqual(await broken.reoptimize({ text: '原文' }), { ok: false, code: 'network' })
})

test('context API posts glossary, session prompt and session context requests', async () => {
  const seen: Array<{ input: unknown; method: string | undefined; body: unknown }> = []
  const api = createVoiceContextsApi({
    fetcher: async (input, init) => {
      const body = init?.body === undefined ? undefined : JSON.parse(String(init.body))
      seen.push({ input, method: init?.method, body })
      if (input === LEARN_ROUTE) {
        return new Response(JSON.stringify({
          ok: true, mode: 'glossary', summary: '术语', entries: [{ from: '旋图', to: '旋涂' }],
        }), { status: 200 })
      }
      if (input === GLOSSARY_SESSIONS_ROUTE) {
        return new Response(JSON.stringify({
          ok: true, mode: 'glossary', summary: '来自最近对话', entries: [{ from: '赛普特', to: 'SayPrompt' }],
        }), { status: 200 })
      }
      if (input === SESSION_PROMPT_ROUTE) {
        return new Response(JSON.stringify({
          ok: true, summary: '会话结构清晰', outline: '1. 目标；2. 待办',
          terms: ['旋涂', 'SayPrompt'], prompt: '仅当前会话使用的提示',
        }), { status: 200 })
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 })
    },
  })
  const samples = [{ raw: '原文', optimized: '优化', finalText: '最终' }]
  assert.deepEqual(await api.learn({ mode: 'glossary', samples }), {
    ok: true, mode: 'glossary', summary: '术语', entries: [{ from: '旋图', to: '旋涂' }],
  })
  assert.deepEqual(await api.glossaryFromSessions(), {
    ok: true, mode: 'glossary', summary: '来自最近对话', entries: [{ from: '赛普特', to: 'SayPrompt' }],
  })
  assert.deepEqual(await api.sessionPrompt({ sessionId: 's1' }), {
    ok: true,
    summary: '会话结构清晰',
    outline: '1. 目标；2. 待办',
    terms: ['旋涂', 'SayPrompt'],
    prompt: '仅当前会话使用的提示',
  })
  assert.deepEqual(await api.syncSessionContext({
    sessionId: 's1',
    context: { prompt: '提示', outline: '提纲', terms: ['术语'] },
  }), { ok: true })
  assert.equal(seen[0].input, LEARN_ROUTE)
  assert.equal(seen[1].input, GLOSSARY_SESSIONS_ROUTE)
  assert.equal(seen[2].input, SESSION_PROMPT_ROUTE)
  assert.equal(seen[3].input, SESSION_CONTEXT_ROUTE)
  assert.deepEqual(seen[3].body, {
    sessionId: 's1',
    context: { prompt: '提示', outline: '提纲', terms: ['术语'] },
  })

  const offline = createVoiceContextsApi({
    fetcher: async () => { throw new Error('offline') },
  })
  assert.deepEqual(await offline.learn({ mode: 'glossary', samples }), { ok: false, code: 'network' })
  assert.deepEqual(await offline.glossaryFromSessions(), { ok: false, code: 'network' })
  assert.deepEqual(await offline.sessionPrompt({ sessionId: 's1' }), { ok: false, code: 'network' })
  assert.deepEqual(await offline.syncSessionContext({
    sessionId: 's1', context: null,
  }), {
    ok: false, code: 'network',
  })
})

test('context API preserves the partial glossary flag from batched analysis', async () => {
  const api = createVoiceContextsApi({
    fetcher: async (input) => {
      if (input === GLOSSARY_SESSIONS_ROUTE) {
        return new Response(JSON.stringify({
          ok: true,
          mode: 'glossary',
          summary: '部分批次完成',
          entries: [{ from: '赛普特', to: 'SayPrompt' }],
          partial: true,
        }), { status: 200 })
      }
      return new Response('{}', { status: 500 })
    },
  })
  assert.deepEqual(await api.glossaryFromSessions(), {
    ok: true,
    mode: 'glossary',
    summary: '部分批次完成',
    entries: [{ from: '赛普特', to: 'SayPrompt' }],
    partial: true,
  })
})

test('context API sends the session cache request and preserves cache metadata', async () => {
  const seen: Array<{ input: unknown; body: unknown }> = []
  const api = createVoiceContextsApi({
    fetcher: async (input, init) => {
      seen.push({ input, body: init?.body === undefined ? undefined : JSON.parse(String(init.body)) })
      return new Response(JSON.stringify({
        ok: true,
        mode: 'glossary',
        summary: '复用缓存',
        entries: [{ from: '赛普特', to: 'SayPrompt' }],
        reused: 2,
        analyzed: 1,
        sessions: [
          { sessionId: 's1', fingerprint: 'sg1:x', summary: '摘要', entries: [{ from: '赛普特', to: 'SayPrompt' }] },
        ],
      }), { status: 200 })
    },
  })
  const request = {
    cache: [
      { sessionId: 's1', fingerprint: 'sg1:x', summary: '摘要', entries: [{ from: '赛普特', to: 'SayPrompt' }] },
    ],
  }
  assert.deepEqual(await api.glossaryFromSessions(request), {
    ok: true,
    mode: 'glossary',
    summary: '复用缓存',
    entries: [{ from: '赛普特', to: 'SayPrompt' }],
    reused: 2,
    analyzed: 1,
    sessions: [
      { sessionId: 's1', fingerprint: 'sg1:x', summary: '摘要', entries: [{ from: '赛普特', to: 'SayPrompt' }] },
    ],
  })
  assert.deepEqual(seen[0], { input: GLOSSARY_SESSIONS_ROUTE, body: request })
})
