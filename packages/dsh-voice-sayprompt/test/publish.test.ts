import { describe, expect, it, vi } from 'vitest'

import { createPublishBridge } from '../src/publish.js'
import type {
  PublishBridge,
  PublishState,
  SessionInputLike,
  SpeechTranscribeResult,
} from '../src/publish.js'

function makeScheduler() {
  let id = 0
  const tasks = new Map<number, () => void>()
  return {
    schedule(callback: () => void) {
      id += 1
      tasks.set(id, callback)
      return id
    },
    cancel(handle: unknown) {
      tasks.delete(handle as number)
    },
    runAll() {
      for (const [key, callback] of [...tasks]) {
        tasks.delete(key)
        callback()
      }
    },
    get pending() {
      return tasks.size
    },
  }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

function makeHarness(initialDraft = '你好', options: Record<string, unknown> = {}) {
  let draft = initialDraft
  const calls: string[] = []
  const draftListeners = new Set<() => void>()
  const notifyDraft = (): void => {
    for (const listener of [...draftListeners]) listener()
  }
  const input: SessionInputLike = {
    state: {
      getSnapshot: () => ({ draft }),
      subscribe(listener: () => void) {
        draftListeners.add(listener)
        return () => { draftListeners.delete(listener) }
      },
    },
    setDraft(text: string) {
      calls.push(`setDraft:${text}`)
      draft = text
      notifyDraft()
    },
    submit() {
      calls.push('submit')
    },
  }
  const scopeToken = { session: 's1' }
  const scope = vi.fn((sessionId: string) => (sessionId === 's1' ? scopeToken : undefined))
  const forInput = vi.fn(() => input)
  const scheduler = makeScheduler()
  let current = 's1'
  let nextResult: SpeechTranscribeResult = { ok: true, value: { text: '你好，世界' } }
  let nextImpl: ((request: unknown, signal: AbortSignal) => Promise<SpeechTranscribeResult>) | undefined
  const originalTranscribe = vi.fn(async (request: unknown, signal: AbortSignal) => {
    // Let tests configure the next result right after starting the call.
    await Promise.resolve()
    return nextImpl ? await nextImpl(request, signal) : nextResult
  })
  const speech = { transcribe: originalTranscribe }
  const bridge = createPublishBridge({
    speech,
    sessions: { scope },
    conversation: { input: { for: forInput } },
    currentSessionId: () => current || undefined,
    schedule: scheduler.schedule,
    cancelSchedule: scheduler.cancel,
    ...options,
  })
  return {
    bridge,
    speech,
    input,
    calls,
    scope,
    scopeToken,
    forInput,
    scheduler,
    originalTranscribe,
    setCurrent(value: string) { current = value },
    setResult(result: SpeechTranscribeResult) { nextResult = result },
    setImpl(impl: ((request: unknown, signal: AbortSignal) => Promise<SpeechTranscribeResult>) | undefined) { nextImpl = impl },
    setDraft(value: string) { draft = value; notifyDraft() },
  }
}

async function flushReady(h: ReturnType<typeof makeHarness>, text = '你好，世界'): Promise<void> {
  const pending = h.speech.transcribe({ audioBase64: 'x' }, new AbortController().signal)
  expect((h.bridge.controller.getSnapshot() as PublishState).phase).toBe('transcribing')
  h.setResult({ ok: true, value: { text } })
  await pending
  h.scheduler.runAll()
}

describe('createPublishBridge', () => {
  it('publishes transcribing immediately and ready after the official insertion turn', async () => {
    const h = makeHarness()
    const seen: PublishState[] = []
    h.bridge.controller.subscribe(() => { seen.push(h.bridge.controller.getSnapshot()) })

    const pending = h.speech.transcribe({ audioBase64: 'x' }, new AbortController().signal)
    expect(h.bridge.controller.getSnapshot()).toMatchObject({
      phase: 'transcribing', hidden: false, sessionId: 's1',
    })
    expect(h.scheduler.pending).toBe(0)

    h.setResult({ ok: true, value: { text: '优化后的文本' } })
    await pending
    expect(h.bridge.controller.getSnapshot().phase).toBe('transcribing')
    expect(h.scheduler.pending).toBe(1)

    h.scheduler.runAll()
    expect(h.bridge.controller.getSnapshot()).toEqual({
      phase: 'ready', hidden: false, text: '优化后的文本', sessionId: 's1',
    })
    expect(seen.map((state) => state.phase)).toEqual(['transcribing', 'ready'])
    expect(h.originalTranscribe).toHaveBeenCalledTimes(1)
  })

  it('returns the original result unchanged to the official Voice input caller', async () => {
    const h = makeHarness()
    const result = { ok: true as const, value: { text: 'Résumé', extra: 'kept' } }
    h.setImpl(async () => result)
    const pending = h.speech.transcribe({}, new AbortController().signal)
    await expect(pending).resolves.toBe(result)
    expect(h.scheduler.pending).toBe(1)
  })

  it('skips the popup when shouldTrack declines a transcription', async () => {
    const seen: unknown[] = []
    const h = makeHarness('你好', {
      shouldTrack: async (request: unknown) => {
        seen.push(request)
        return false
      },
    })
    const result = { ok: true as const, value: { text: '官方转写' } }
    h.setImpl(async () => result)
    await expect(h.speech.transcribe({ providerId: 'deepseek-asr' }, new AbortController().signal)).resolves.toBe(result)
    expect(seen).toEqual([{ providerId: 'deepseek-asr' }])
    expect(h.bridge.controller.getSnapshot()).toEqual({ phase: 'idle', hidden: false })
    expect(h.scheduler.pending).toBe(0)
  })

  it('tracks a transcription when shouldTrack accepts it', async () => {
    const h = makeHarness('你好', { shouldTrack: () => true })
    const pending = h.speech.transcribe({ providerId: 'voice-prompt-optimizer' }, new AbortController().signal)
    await Promise.resolve()
    expect(h.bridge.controller.getSnapshot()).toMatchObject({ phase: 'transcribing' })
    h.setResult({ ok: true, value: { text: '优化后的文本' } })
    await pending
    h.scheduler.runAll()
    expect(h.bridge.controller.getSnapshot()).toMatchObject({ phase: 'ready', text: '优化后的文本' })
  })

  it('clears a stale ready popup when a later transcription is not tracked', async () => {
    let track = true
    const h = makeHarness('优化后的文本', { shouldTrack: () => track })
    const pending = h.speech.transcribe({ audioBase64: 'x' }, new AbortController().signal)
    await Promise.resolve()
    h.setResult({ ok: true, value: { text: '优化后的文本' } })
    await pending
    h.scheduler.runAll()
    expect(h.bridge.controller.getSnapshot()).toMatchObject({ phase: 'ready', hidden: false })
    track = false
    h.setResult({ ok: true, value: { text: '官方转写' } })
    await h.speech.transcribe({ providerId: 'deepseek-asr' }, new AbortController().signal)
    expect(h.bridge.controller.getSnapshot()).toEqual({ phase: 'idle', hidden: false })
    expect(h.scheduler.pending).toBe(0)
  })

  it('matches the combined draft after official placeholder sanitization', async () => {
    const h = makeHarness('前缀：')
    const pending = h.speech.transcribe({}, new AbortController().signal)
    h.setResult({ ok: true, value: { text: '原\uFFFC文' } })
    await pending
    h.setDraft('前缀：原文（完）')
    h.scheduler.runAll()
    expect(h.bridge.controller.getSnapshot()).toMatchObject({
      phase: 'ready',
      text: '前缀：原文（完）',
      fullDraft: true,
    })
  })

  it('closes idle on an empty/failed result and propagates thrown errors', async () => {
    const h = makeHarness()
    const empty = h.speech.transcribe({}, new AbortController().signal)
    h.setResult({ ok: true, value: { text: '   ' } })
    await empty
    expect(h.bridge.controller.getSnapshot()).toMatchObject({ phase: 'idle', hidden: false })

    const failed = h.speech.transcribe({}, new AbortController().signal)
    h.setResult({ ok: false, error: { code: 'x' } })
    await failed
    expect(h.bridge.controller.getSnapshot()).toMatchObject({ phase: 'idle', hidden: false })

    h.setImpl(async () => { throw new Error('bridge boom') })
    await expect(h.speech.transcribe({}, new AbortController().signal)).rejects.toThrow('bridge boom')
    expect(h.bridge.controller.getSnapshot()).toMatchObject({ phase: 'idle', hidden: false })
  })

  it('confirms by submitting the current draft without replacing it when it already contains the text', async () => {
    const h = makeHarness('优化后的文本')
    await flushReady(h, '优化后的文本')
    h.bridge.controller.confirm()
    expect(h.scope).toHaveBeenCalledWith('s1')
    expect(h.forInput).toHaveBeenCalledWith(h.scopeToken)
    expect(h.calls).toEqual(['submit'])
    expect(h.bridge.controller.getSnapshot()).toMatchObject({ phase: 'idle', hidden: false })
  })

  it('repairs an empty or changed-away draft by setting the displayed text before submitting', async () => {
    const h = makeHarness('')
    await flushReady(h, '优化后的文本')
    h.bridge.controller.confirm()
    expect(h.calls).toEqual(['setDraft:优化后的文本', 'submit'])
  })

  it('sends the user-edited text instead of the original transcript', async () => {
    const h = makeHarness('优化后的文本')
    await flushReady(h, '优化后的文本')
    h.bridge.controller.confirm('修改后的文本')
    expect(h.calls).toEqual(['setDraft:修改后的文本', 'submit'])
    expect(h.bridge.controller.getSnapshot()).toMatchObject({ phase: 'idle', hidden: false })
  })

  it('shows the combined existing draft and transcript, then submits the edited full draft', async () => {
    const h = makeHarness('前缀：')
    const pending = h.speech.transcribe({ audioBase64: 'x' }, new AbortController().signal)
    h.setResult({ ok: true, value: { text: '优化后的文本' } })
    await pending
    // Simulate the official Voice input inserting the transcript into the existing draft.
    h.setDraft('前缀：优化后的文本（完）')
    h.scheduler.runAll()
    expect(h.bridge.controller.getSnapshot()).toMatchObject({
      phase: 'ready',
      hidden: false,
      text: '前缀：优化后的文本（完）',
      fullDraft: true,
      sessionId: 's1',
    })
    h.bridge.controller.confirm('前缀：编辑后的文本（完）')
    expect(h.calls).toEqual(['setDraft:前缀：编辑后的文本（完）', 'submit'])
  })

  it('uses the edited text as the draft when the draft no longer contains the transcript', async () => {
    const h = makeHarness('其他内容')
    await flushReady(h, '优化后的文本')
    h.bridge.controller.confirm('最终内容')
    expect(h.calls).toEqual(['setDraft:最终内容', 'submit'])
  })

  it('refuses to send when the edited text is blank', async () => {
    const h = makeHarness('优化后的文本')
    await flushReady(h, '优化后的文本')
    h.bridge.controller.confirm('   \n  ')
    expect(h.calls).toEqual([])
    expect(h.bridge.controller.getSnapshot()).toMatchObject({ phase: 'ready', hidden: false })
  })

  it('treats replacement-pattern characters in the edited text literally', async () => {
    const h = makeHarness('前原$&文后')
    await flushReady(h, '原$&文')
    h.bridge.controller.confirm('新$$$&内容')
    expect(h.calls).toEqual(['setDraft:新$$$&内容', 'submit'])
  })

  it('rejects confirmation with a localized error code after a session switch or missing scope', async () => {
    const h = makeHarness('优化后的文本')
    await flushReady(h, '优化后的文本')
    h.setCurrent('s2')
    h.bridge.controller.confirm()
    expect(h.bridge.controller.getSnapshot()).toMatchObject({ phase: 'ready', error: 'session-changed' })
    expect(h.calls).toEqual([])

    h.setCurrent('s1')
    h.scope.mockReturnValueOnce(undefined)
    h.bridge.controller.confirm()
    expect(h.bridge.controller.getSnapshot()).toMatchObject({ phase: 'ready', error: 'no-session' })
    expect(h.calls).toEqual([])

    h.setCurrent('')
    h.bridge.controller.confirm()
    expect(h.bridge.controller.getSnapshot()).toMatchObject({ phase: 'ready', error: 'no-session' })
  })

  it('reports send-failed if the official input facade throws', async () => {
    const h = makeHarness('优化后的文本')
    await flushReady(h, '优化后的文本')
    h.forInput.mockImplementationOnce(() => { throw new Error('facade gone') })
    h.bridge.controller.confirm()
    expect(h.bridge.controller.getSnapshot()).toMatchObject({ phase: 'ready', error: 'send-failed' })
  })

  it('keeps the dialog hidden when dismissed while transcription is still running', async () => {
    const h = makeHarness()
    const pending = h.speech.transcribe({}, new AbortController().signal)
    h.bridge.controller.dismiss()
    expect(h.bridge.controller.getSnapshot()).toMatchObject({ phase: 'transcribing', hidden: true })
    h.setResult({ ok: true, value: { text: '完成' } })
    await pending
    h.scheduler.runAll()
    expect(h.bridge.controller.getSnapshot()).toMatchObject({ phase: 'ready', hidden: true, text: '完成' })
  })

  it('dismissing a ready dialog leaves the draft untouched', async () => {
    const h = makeHarness('完成')
    await flushReady(h, '完成')
    h.bridge.controller.dismiss()
    expect(h.bridge.controller.getSnapshot()).toMatchObject({ phase: 'ready', hidden: true, text: '完成' })
    expect(h.calls).toEqual([])
  })

  it('writes edited popup text back to the draft on dismiss without submitting', async () => {
    const h = makeHarness('前缀：优化后的文本（完）')
    await flushReady(h, '优化后的文本')
    h.bridge.controller.dismiss('前缀：编辑后的文本（完）')
    expect(h.calls).toEqual(['setDraft:前缀：编辑后的文本（完）'])
    expect(h.bridge.controller.getSnapshot()).toMatchObject({ phase: 'ready', hidden: true })

    const blank = makeHarness('优化后的文本')
    await flushReady(blank, '优化后的文本')
    blank.bridge.controller.dismiss('   ')
    expect(blank.calls).toEqual([])
    expect(blank.bridge.controller.getSnapshot()).toMatchObject({ phase: 'ready', hidden: true })
  })

  it('uses the edited text as the draft on dismiss when the transcript is no longer present', async () => {
    const h = makeHarness('其他内容')
    await flushReady(h, '优化后的文本')
    h.bridge.controller.dismiss('最终内容')
    expect(h.calls).toEqual(['setDraft:最终内容'])
    expect(h.bridge.controller.getSnapshot()).toMatchObject({ phase: 'ready', hidden: true })
  })

  it('does not write popup edits to a different session when dismissing', async () => {
    const h = makeHarness('优化后的文本')
    await flushReady(h, '优化后的文本')
    h.setCurrent('s2')
    h.bridge.controller.dismiss('编辑后的文本')
    expect(h.calls).toEqual([])
    expect(h.bridge.controller.getSnapshot()).toMatchObject({ phase: 'ready', hidden: true })
  })

  it('reads and syncs the composer draft in full-draft and fallback modes without submitting', async () => {
    const full = makeHarness('前缀：')
    const pending = full.speech.transcribe({}, new AbortController().signal)
    full.setResult({ ok: true, value: { text: '优化后的文本' } })
    await pending
    full.setDraft('前缀：优化后的文本（完）')
    full.scheduler.runAll()
    expect(full.bridge.controller.getSnapshot()).toMatchObject({ phase: 'ready', fullDraft: true })
    full.calls.length = 0
    full.bridge.controller.syncDraft('前缀：编辑后的文本（完）')
    expect(full.calls).toEqual(['setDraft:前缀：编辑后的文本（完）'])
    expect(full.input.state.getSnapshot().draft).toBe('前缀：编辑后的文本（完）')
    expect(full.bridge.controller.getSnapshot()).toMatchObject({ phase: 'ready', hidden: false })

    const fallback = makeHarness('其他内容')
    await flushReady(fallback, '优化后的文本')
    expect(fallback.bridge.controller.getSnapshot()).toMatchObject({ phase: 'ready', text: '优化后的文本' })
    expect(fallback.bridge.controller.getSnapshot().fullDraft).toBeUndefined()
    fallback.setDraft('前缀：优化后的文本（完）')
    fallback.calls.length = 0
    fallback.bridge.controller.syncDraft('编辑后的文本')
    expect(fallback.calls).toEqual(['setDraft:前缀：编辑后的文本（完）'])
    // The transcript occurrence is gone and the fallback sync is skipped.
    fallback.setDraft('完全不同的草稿')
    fallback.calls.length = 0
    fallback.bridge.controller.syncDraft('不写入')
    expect(fallback.calls).toEqual([])
  })

  it('does not sync or subscribe to the draft after a session switch or while not ready', async () => {
    const h = makeHarness('优化后的文本')
    const early = h.bridge.controller.subscribeDraft(() => {})
    h.bridge.controller.syncDraft('尚未完成')
    expect(h.calls).toEqual([])
    early()

    await flushReady(h, '优化后的文本')
    h.setCurrent('s2')
    const seen: Array<string | undefined> = []
    const unsubscribe = h.bridge.controller.subscribeDraft((draft) => seen.push(draft))
    h.setDraft('切到其他会话后的草稿')
    h.bridge.controller.syncDraft('不应写入')
    expect(h.calls).toEqual([])
    expect(seen).toEqual([])
    unsubscribe()
  })

  it('notifies draft subscribers for the ready session and stops after unsubscribe', async () => {
    const h = makeHarness('优化后的文本')
    await flushReady(h, '优化后的文本')
    const seen: Array<string | undefined> = []
    const unsubscribe = h.bridge.controller.subscribeDraft((draft) => seen.push(draft))
    h.setDraft('官方输入框的新草稿')
    expect(seen).toEqual(['官方输入框的新草稿'])
    unsubscribe()
    h.setDraft('再次修改')
    expect(seen).toEqual(['官方输入框的新草稿'])
  })

  it('records sample metadata from an opted-in Host result and strips it before returning to official Voice input', async () => {
    const record = vi.fn(() => 'sample-1')
    const markFinal = vi.fn()
    const unsubscribe = vi.fn()
    let onMessage: ((text: string) => void) | undefined
    const subscribeUserMessages = vi.fn((sessionId: string, listener: (text: string) => void) => {
      expect(sessionId).toBe('s1')
      onMessage = listener
      return unsubscribe
    })
    const h = makeHarness('优化后的文本', {
      sampleRecorder: { record, markFinal },
      subscribeUserMessages,
    })
    const pending = h.speech.transcribe({}, new AbortController().signal)
    h.setResult({
      ok: true,
      value: {
        text: '优化后的文本',
        extra: 'kept',
        saypromptSample: { raw: '原始转写', optimized: true },
      },
    })
    const returned = await pending
    expect(returned).toEqual({ ok: true, value: { text: '优化后的文本', extra: 'kept' } })
    expect(record).toHaveBeenCalledWith({
      sessionId: 's1',
      raw: '原始转写',
      optimized: '优化后的文本',
      optimization: { optimized: true },
    })
    expect(subscribeUserMessages).toHaveBeenCalledWith('s1', expect.any(Function))
    expect(h.bridge.controller.getSnapshot().phase).toBe('transcribing')

    onMessage?.('真正发送的用户消息')
    expect(markFinal).toHaveBeenCalledWith('s1', '真正发送的用户消息', 'message')
    expect(unsubscribe).toHaveBeenCalledTimes(1)
    h.scheduler.runAll()
    expect(h.bridge.controller.getSnapshot()).toMatchObject({ phase: 'ready', text: '优化后的文本' })
  })

  it('records confirm-time sent text as a panel fallback and stops watching the session', async () => {
    const record = vi.fn(() => 'sample-1')
    const markFinal = vi.fn()
    const unsubscribe = vi.fn()
    const subscribeUserMessages = vi.fn(() => unsubscribe)
    const h = makeHarness('优化后的文本', {
      sampleRecorder: { record, markFinal },
      subscribeUserMessages,
    })
    const pending = h.speech.transcribe({}, new AbortController().signal)
    h.setResult({
      ok: true,
      value: {
        text: '优化后的文本',
        saypromptSample: { raw: '原始转写', optimized: false, code: 'fidelity' },
      },
    })
    await pending
    h.scheduler.runAll()
    expect(record).toHaveBeenCalledWith({
      sessionId: 's1',
      raw: '原始转写',
      optimized: '优化后的文本',
      optimization: { optimized: false, code: 'fidelity' },
    })
    h.bridge.controller.confirm('编辑后的文本')
    expect(markFinal).toHaveBeenCalledWith('s1', '编辑后的文本', 'panel')
    expect(unsubscribe).toHaveBeenCalledTimes(1)
    expect(h.calls).toEqual(['setDraft:编辑后的文本', 'submit'])
  })

  it('never records when the Host result has no sample metadata', async () => {
    const record = vi.fn(() => 'sample-1')
    const markFinal = vi.fn()
    const subscribeUserMessages = vi.fn(() => () => {})
    const h = makeHarness('优化后的文本', {
      sampleRecorder: { record, markFinal },
      subscribeUserMessages,
    })
    await flushReady(h, '优化后的文本')
    expect(record).not.toHaveBeenCalled()
    expect(subscribeUserMessages).not.toHaveBeenCalled()
    expect(markFinal).not.toHaveBeenCalled()
  })

  it('strips internal sample metadata on early pass-through paths', async () => {
    const h = makeHarness('你好', { shouldTrack: async () => false })
    h.setImpl(async () => ({
      ok: true,
      value: {
        text: '原文',
        saypromptSample: { raw: '原始转写', optimized: false, code: 'fidelity' },
      },
    }))
    const result = await h.speech.transcribe({}, new AbortController().signal)
    expect(result).toEqual({ ok: true, value: { text: '原文' } })
  })

  it('strips completion metadata and exposes before text and repair counts to the panel', async () => {
    const h = makeHarness('前缀：')
    const pending = h.speech.transcribe({}, new AbortController().signal)
    h.setResult({
      ok: true,
      value: {
        text: '优化后的文本',
        saypromptCompletion: { before: '优化前的文本', repaired: 2 },
      },
    })
    const result = await pending
    expect(result).toEqual({ ok: true, value: { text: '优化后的文本' } })
    h.setDraft('前缀：优化后的文本')
    h.scheduler.runAll()
    expect(h.bridge.controller.getSnapshot()).toMatchObject({
      phase: 'ready',
      text: '前缀：优化后的文本',
      beforeText: '前缀：优化前的文本',
      repaired: 2,
      fullDraft: true,
    })
  })

  it('records debug stages from opted-in Host metadata, strips it, and appends panel and confirm stages', async () => {
    const recorded: Array<{ payload: any; sessionId?: string }> = []
    const appended: Array<{ traceId: string; stage: any }> = []
    const h = makeHarness('前缀：', {
      debugRecorder: {
        record(payload: any, sessionId?: string) { recorded.push({ payload, sessionId }); return payload.traceId },
        append(traceId: string, stage: any) { appended.push({ traceId, stage }) },
      },
    })
    const at = new Date().toISOString()
    const pending = h.speech.transcribe({}, new AbortController().signal)
    h.setResult({
      ok: true,
      value: {
        text: '优化后的文本',
        saypromptDebug: {
          traceId: 'trace-1',
          at,
          stages: [
            { name: 'recognize', ok: true, ms: 12, detail: 'provider=deepseek-asr, chars=4' },
            { name: 'optimize', ok: true, ms: 30, detail: 'style=prompt, route=p/m, chars=4->6' },
          ],
        },
      },
    })
    const result = await pending
    expect(result).toEqual({ ok: true, value: { text: '优化后的文本' } })
    expect(recorded).toHaveLength(1)
    expect(recorded[0].sessionId).toBe('s1')
    expect(recorded[0].payload.traceId).toBe('trace-1')

    h.setDraft('前缀：优化后的文本')
    h.scheduler.runAll()
    expect(h.bridge.controller.getSnapshot().traceId).toBe('trace-1')
    expect(appended.some(entry => entry.stage.name === 'panel')).toBe(true)

    h.bridge.controller.confirm('前缀：优化后的文本')
    expect(appended.some(entry => entry.stage.name === 'confirm' && entry.stage.ok === true)).toBe(true)
    expect(appended.every(entry => entry.traceId === 'trace-1')).toBe(true)
  })

  it('records a client-side debug failure when the official transcription throws', async () => {
    const recorded: Array<{ payload: any; sessionId?: string }> = []
    const h = makeHarness('你好', {
      debugEnabled: () => true,
      debugRecorder: {
        record(payload: any, sessionId?: string) { recorded.push({ payload, sessionId }); return payload.traceId },
        append() {},
      },
    })
    h.setImpl(async () => { throw new Error('recognition unavailable') })
    await expect(h.speech.transcribe({}, new AbortController().signal)).rejects.toThrow('recognition unavailable')
    expect(recorded).toHaveLength(1)
    expect(recorded[0].payload.stages).toEqual([
      { name: 'transcribe', ok: false, code: 'transcribe-error' },
    ])
    expect(h.bridge.controller.getSnapshot()).toEqual({ phase: 'idle', hidden: false })
  })

  it('keeps a fidelity fallback missing count visible even when the text is unchanged', async () => {
    const h = makeHarness('原文')
    const result = await (async () => {
      const pending = h.speech.transcribe({}, new AbortController().signal)
      h.setResult({
        ok: true,
        value: { text: '原文', saypromptCompletion: { missing: 1 } },
      })
      const settled = await pending
      h.scheduler.runAll()
      return settled
    })()
    expect(result).toEqual({ ok: true, value: { text: '原文' } })
    expect(h.bridge.controller.getSnapshot()).toMatchObject({
      phase: 'ready',
      text: '原文',
      missing: 1,
    })
  })

  it('syncs the current session context before calling the official transcription', async () => {
    const order: string[] = []
    const h = makeHarness('优化后的文本', {
      beforeTranscribe: async (sessionId: string | undefined) => {
        order.push(`before:${sessionId}`)
        await Promise.resolve()
      },
    })
    h.originalTranscribe.mockImplementationOnce(async () => {
      order.push('transcribe')
      return { ok: true, value: { text: '优化后的文本' } }
    })
    await h.speech.transcribe({}, new AbortController().signal)
    expect(order).toEqual(['before:s1', 'transcribe'])
  })

  it('ignores an older transcription when a newer one starts', async () => {
    const h = makeHarness()
    const first = deferred<SpeechTranscribeResult>()
    h.setImpl(() => first.promise)
    const firstCall = h.speech.transcribe({ request: 1 }, new AbortController().signal)
    h.setImpl(async () => ({ ok: true, value: { text: '第二次' } }))
    const secondCall = h.speech.transcribe({ request: 2 }, new AbortController().signal)
    expect(h.scheduler.pending).toBe(0)
    first.resolve({ ok: true, value: { text: '第一次' } })
    await firstCall
    expect(h.scheduler.pending).toBe(1)
    await secondCall
    h.scheduler.runAll()
    expect(h.bridge.controller.getSnapshot()).toMatchObject({ phase: 'ready', text: '第二次' })
  })

  it('restores the original method on dispose and ignores late settlement', async () => {
    const h = makeHarness()
    const original = h.speech.transcribe
    expect(original).not.toBe(h.originalTranscribe)
    const pending = h.speech.transcribe({}, new AbortController().signal)
    h.bridge.dispose()
    expect(h.speech.transcribe).toBe(h.originalTranscribe)
    expect(h.scheduler.pending).toBe(0)
    h.setResult({ ok: true, value: { text: '迟到' } })
    await pending
    expect(h.bridge.controller.getSnapshot()).toMatchObject({ phase: 'transcribing' })
    // The restored original method is used for subsequent calls.
    await h.speech.transcribe({}, new AbortController().signal)
    expect(h.originalTranscribe).toHaveBeenCalledTimes(2)
  })
})
