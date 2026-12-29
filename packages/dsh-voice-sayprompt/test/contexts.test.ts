import { test } from 'vitest'
import assert from 'node:assert/strict'

import {
  MAX_CONTEXT_MESSAGE_CHARS,
  MAX_CONTEXT_MESSAGES,
  MAX_CONTEXT_TOTAL_CHARS,
  REOPTIMIZE_ROUTE,
  STATUS_ROUTE,
  extractConversationMessages,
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

test('extractConversationMessages keeps human/assistant text and ignores injected or transient rows', () => {
  const messages = extractConversationMessages([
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

test('extractConversationMessages honors surface replacement ranges', () => {
  const messages = extractConversationMessages([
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

test('extractConversationMessages bounds counts, message length and total length', () => {
  const entries = Array.from({ length: MAX_CONTEXT_MESSAGES + 5 }, (_, index) =>
    userEvent(index + 1, `消息 ${index + 1}`))
  const recent = extractConversationMessages(entries)
  assert.equal(recent.length, MAX_CONTEXT_MESSAGES)
  assert.equal(recent[0].seq, 6)
  assert.equal(recent.at(-1)?.seq, MAX_CONTEXT_MESSAGES + 5)

  const long = extractConversationMessages([
    userEvent(1, '长'.repeat(MAX_CONTEXT_MESSAGE_CHARS + 100)),
    assistantEvent(2, '回复'),
  ])
  assert.equal(long.length, 2)
  assert.equal(long[0].text.length, MAX_CONTEXT_MESSAGE_CHARS)
  assert.ok(long[0].text.endsWith('…'))

  const quoted = extractConversationMessages(entries.slice(0, 20).map((entry, index) =>
    userEvent(index + 1, '字'.repeat(MAX_CONTEXT_MESSAGE_CHARS))))
  const total = quoted.reduce((sum, message) => sum + message.text.length, 0)
  assert.ok(total <= MAX_CONTEXT_TOTAL_CHARS)
  assert.equal(quoted.at(-1)?.seq, 20)
})

test('context API reads current session messages and calls the re-optimize route', async () => {
  const entries = [userEvent(1, '上一条用户消息'), assistantEvent(2, '上一条助手回复')]
  const seen: Array<{ input: unknown; init: RequestInit | undefined }> = []
  const api = createVoiceContextsApi({
    sessions: {
      binding(sessionId: string) {
        return sessionId === 's1' ? { eventSource: { getSnapshot: () => ({ entries }) } } : undefined
      },
    },
    currentSessionId: () => 's1',
    fetcher: async (input, init) => {
      seen.push({ input, init })
      if (input === STATUS_ROUTE) {
        return new Response(JSON.stringify({ enabled: true, providerId: 'voice-prompt-optimizer' }), { status: 200 })
      }
      return new Response(JSON.stringify({ ok: true, text: '结合历史消息重新优化后的文本' }), { status: 200 })
    },
  })

  const listed = await api.list()
  assert.equal(listed.ok, true)
  assert.deepEqual(listed.ok ? listed.messages.map(message => [message.role, message.text]) : [], [
    ['user', '上一条用户消息'],
    ['assistant', '上一条助手回复'],
  ])
  assert.deepEqual(await api.list('missing'), { ok: false, code: 'no-session' })
  assert.deepEqual(await api.status(), { enabled: true, providerId: 'voice-prompt-optimizer' })

  assert.deepEqual(
    await api.reoptimize({
      text: '原文',
      messages: [{ role: 'assistant', text: '上一条助手回复' }],
    }),
    { ok: true, text: '结合历史消息重新优化后的文本' },
  )
  assert.equal(seen[0].input, STATUS_ROUTE)
  assert.equal(seen[1].input, REOPTIMIZE_ROUTE)
  assert.equal(seen[1].init?.method, 'POST')
  assert.deepEqual(JSON.parse(String(seen[1].init?.body)), {
    text: '原文',
    messages: [{ role: 'assistant', text: '上一条助手回复' }],
  })

  const failed = createVoiceContextsApi({
    sessions: { binding: () => ({ eventSource: { getSnapshot: () => ({ entries: 'bad' }) } }) },
    fetcher: async () => { throw new Error('offline') },
  })
  assert.deepEqual(await failed.list('s1'), { ok: false, code: 'unavailable' })
  assert.deepEqual(
    await failed.reoptimize({ text: '原文', messages: [{ role: 'user', text: '历史' }] }),
    { ok: false, code: 'network' },
  )
  assert.equal(await failed.status(), undefined)
})

test('context API maps HTTP failures and unknown responses safely', async () => {
  const invalid = createVoiceContextsApi({
    fetcher: async () => new Response(JSON.stringify({ ok: false, code: 'invalid' }), { status: 400 }),
  })
  assert.deepEqual(
    await invalid.reoptimize({ text: '原文', messages: [{ role: 'user', text: '历史' }] }),
    { ok: false, code: 'invalid' },
  )
  const broken = createVoiceContextsApi({
    fetcher: async () => new Response('not json', { status: 500 }),
  })
  assert.deepEqual(
    await broken.reoptimize({ text: '原文', messages: [{ role: 'user', text: '历史' }] }),
    { ok: false, code: 'network' },
  )
})
