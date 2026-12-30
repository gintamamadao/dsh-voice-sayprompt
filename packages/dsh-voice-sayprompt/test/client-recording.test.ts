// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'

import { apply } from '../src/client.js'
import { countVoiceSamples, loadVoiceSamples } from '../src/records.js'

function makeUserEntry(seq: number, text: string) {
  return {
    type: 'event',
    event: {
      type: 'user/message',
      seq,
      time: 100 + seq,
      data: {
        id: `u-${seq}`,
        source: { kind: 'user' },
        content: [{ type: 'text', text }],
      },
    },
  }
}

describe('client sample recording wiring', () => {
  it('records metadata from the wrapped speech call, strips it, and captures a sent user message', async () => {
    localStorage.clear()
    const cleanups: Array<() => unknown> = []
    const subscriptions = new Set<() => void>()
    let change: { kind: string; entries: unknown[] } = { kind: 'append', entries: [] }
    const eventSource = {
      getSnapshot: () => ({ entries: change.entries, change }),
      subscribe(listener: () => void) {
        subscriptions.add(listener)
        return () => { subscriptions.delete(listener) }
      },
    }
    const binding = { eventSource }
    const fakeInput = {
      state: { getSnapshot: () => ({ draft: '' }) },
      setDraft: vi.fn(),
      submit: vi.fn(),
    }
    const fakeSpeech = {
      transcribe: vi.fn(async (_request: unknown, _signal: AbortSignal) => ({
        ok: true as const,
        value: {
          text: '优化后的文本',
          saypromptSample: { raw: '原始转写', optimized: true },
        },
      })),
    }
    const scope: any = {
      get(name: string) { return name === 'remote:speech' ? fakeSpeech : undefined },
      remote: { speech: fakeSpeech },
      uiSession: { adapter: { current: { getSnapshot: () => ({ props: { sessionId: 's1' } }) } } },
      sessions: {
        scope: vi.fn(() => ({ token: 's1-scope' })),
        binding: vi.fn((sessionId: string) => (sessionId === 's1' ? binding : undefined)),
      },
      conversation: { input: { for: vi.fn(() => fakeInput) } },
      slots: {
        inject(_name: string, callback: () => any) { return callback() },
        register() { return () => {} },
      },
      effect(fn: () => any) {
        const cleanup = fn()
        if (typeof cleanup === 'function') cleanups.push(cleanup)
        return () => {}
      },
    }
    const ctx: any = {
      effect(fn: () => any) {
        const cleanup = fn()
        if (typeof cleanup === 'function') cleanups.push(cleanup)
        return () => {}
      },
      locale: { register: () => () => {}, bind: () => (key: string) => key },
      configForms: { whileServed: () => () => {}, get: () => ({}) },
      slots: { inject: () => () => {}, register: () => () => {} },
      inject(_deps: string[], callback: (scope: any) => any) { return callback(scope) },
    }
    apply(ctx)
    const returned = await fakeSpeech.transcribe({ providerId: 'voice-prompt-optimizer' }, new AbortController().signal)
    expect(returned).toEqual({ ok: true, value: { text: '优化后的文本' } })
    expect(countVoiceSamples()).toBe(1)
    const saved = loadVoiceSamples()[0]
    expect(saved).toMatchObject({
      sessionId: 's1',
      raw: '原始转写',
      optimized: '优化后的文本',
      optimization: { optimized: true },
    })
    expect(saved.finalText).toBeUndefined()
    expect(scope.sessions.binding).toHaveBeenCalledWith('s1')

    change = { kind: 'append', entries: [makeUserEntry(1, '真正发出去的消息')] }
    for (const listener of [...subscriptions]) listener()
    expect(loadVoiceSamples()[0]).toMatchObject({
      finalText: '真正发出去的消息',
      finalSource: 'message',
    })
    expect(subscriptions.size).toBe(0)

    for (const cleanup of cleanups.reverse()) await cleanup()
    localStorage.clear()
  })
})
