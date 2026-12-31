import { describe, expect, it, vi } from 'vitest'

import { createPublishBridge } from '../src/publish.js'
import { hasStructuredDraft, resolveStructuredSpan } from '../src/draft-edit.js'
import type {
  InputTokenSpanLike,
  SessionInputLike,
  SessionInputStateLike,
} from '../src/publish.js'

const BEFORE: SessionInputStateLike = {
  draft: '看 @a.md 写',
  occurrences: [{ offset: 2, length: 5 }],
  attachmentIds: [],
  draftRev: 1,
  phase: 'plain',
}

const INSERTION: InputTokenSpanLike = { start: 5, end: 5, draftRev: 1 }
const INSERTED = '优化后的文本'

function afterSnapshot(draft = `看 @a.md 写${INSERTED}`): SessionInputStateLike {
  return {
    draft,
    occurrences: [{ offset: 2, length: 5 }],
    attachmentIds: [],
    draftRev: 2,
    phase: 'plain',
  }
}

describe('structured draft helpers', () => {
  it('detects reference chips, attachments and command claims without flagging plain slash text', () => {
    expect(hasStructuredDraft({ draft: '普通文字' })).toBe(false)
    expect(hasStructuredDraft({ draft: '普通文字', occurrences: [] })).toBe(false)
    expect(hasStructuredDraft({ draft: '看 @a.md', occurrences: [{ offset: 2, length: 5 }] })).toBe(true)
    expect(hasStructuredDraft({ draft: '草稿', attachmentIds: ['att-1'] })).toBe(true)
    expect(hasStructuredDraft({ draft: '/goal 做某事' })).toBe(false)
    expect(hasStructuredDraft({ draft: '/Users/me/file.txt' })).toBe(false)
    expect(hasStructuredDraft({ draft: '/goal 做某事', claim: { name: 'goal' } })).toBe(true)
    expect(hasStructuredDraft(undefined)).toBe(false)
  })

  it('maps the inserted transcript range through the reference chip layout', () => {
    expect(resolveStructuredSpan(BEFORE, INSERTION, afterSnapshot(), INSERTED)).toEqual({
      start: 5,
      end: 11,
      draftRev: 2,
    })
  })

  it('refuses to guess when the draft changed beyond the captured insertion', () => {
    expect(resolveStructuredSpan(BEFORE, INSERTION, afterSnapshot('看 @a.md 改写了优化后的文本'), INSERTED))
      .toBeUndefined()
    expect(resolveStructuredSpan(BEFORE, undefined, afterSnapshot(), INSERTED)).toBeUndefined()
    expect(resolveStructuredSpan(BEFORE, INSERTION, { ...afterSnapshot(), draftRev: undefined }, INSERTED))
      .toBeUndefined()
  })
})

function makeScheduler() {
  let id = 0
  const tasks = new Map<number, () => void>()
  return {
    schedule(callback: () => void) {
      id += 1
      tasks.set(id, callback)
      return id
    },
    cancel(handle: unknown) { tasks.delete(handle as number) },
    runAll() {
      for (const [key, callback] of [...tasks]) {
        tasks.delete(key)
        callback()
      }
    },
  }
}

function makeStructuredHarness(options: { withActions?: boolean } = {}) {
  let snapshot: SessionInputStateLike = { ...BEFORE, occurrences: [...(BEFORE.occurrences ?? [])] }
  const calls: string[] = []
  const insertText = vi.fn((text: string, span: InputTokenSpanLike) => {
    calls.push(`insertText:${text}`)
    if (span.draftRev !== snapshot.draftRev) return false
    snapshot = {
      ...snapshot,
      draft: snapshot.draft.replace(INSERTED, text),
      draftRev: (snapshot.draftRev ?? 0) + 1,
    }
    return true
  })
  const setDraft = vi.fn((text: string) => {
    calls.push(`setDraft:${text}`)
    snapshot = { ...snapshot, draft: text, occurrences: [], draftRev: (snapshot.draftRev ?? 0) + 1 }
  })
  const submit = vi.fn(() => { calls.push('submit') })
  const input: SessionInputLike = {
    state: { getSnapshot: () => snapshot },
    ...(options.withActions === false
      ? {}
      : { actions: { captureInsertion: () => ({ ...INSERTION }), insertText } }),
    setDraft,
    submit,
  }
  const scheduler = makeScheduler()
  const speech = {
    transcribe: vi.fn(async (_request: unknown, _signal: AbortSignal) => ({
      ok: true as const,
      value: { text: INSERTED },
    })),
  }
  const bridge = createPublishBridge({
    speech,
    sessions: { scope: () => ({ token: 's1' }) },
    conversation: { input: { for: () => input } },
    currentSessionId: () => 's1',
    schedule: scheduler.schedule,
    cancelSchedule: scheduler.cancel,
  })
  return {
    bridge,
    speech,
    input,
    calls,
    scheduler,
    insertText,
    setDraft,
    submit,
    setSnapshot(next: SessionInputStateLike) { snapshot = next },
    complete() { snapshot = afterSnapshot() },
  }
}

describe('structured draft bridge', () => {
  it('shows only the transcript, replaces its exact range and submits without setDraft', async () => {
    const h = makeStructuredHarness()
    const pending = h.speech.transcribe({}, new AbortController().signal)
    expect(h.bridge.controller.getSnapshot()).toMatchObject({ phase: 'transcribing' })
    await pending
    h.complete()
    h.scheduler.runAll()
    expect(h.bridge.controller.getSnapshot()).toMatchObject({
      phase: 'ready',
      text: INSERTED,
      fullDraft: false,
      structured: true,
      sessionId: 's1',
    })
    expect(h.bridge.controller.getSnapshot().readOnly).toBeUndefined()

    h.bridge.controller.confirm('编辑后的文本')
    expect(h.insertText).toHaveBeenCalledWith('编辑后的文本', { start: 5, end: 11, draftRev: 2 })
    expect(h.setDraft).not.toHaveBeenCalled()
    expect(h.submit).toHaveBeenCalledTimes(1)
    expect(h.calls).toEqual(['insertText:编辑后的文本', 'submit'])
    expect(h.bridge.controller.getSnapshot()).toMatchObject({ phase: 'idle' })
  })

  it('dismisses with the edited transcript using the same range replacement', async () => {
    const h = makeStructuredHarness()
    const pending = h.speech.transcribe({}, new AbortController().signal)
    await pending
    h.complete()
    h.scheduler.runAll()
    h.bridge.controller.dismiss('暂存编辑')
    expect(h.insertText).toHaveBeenCalledWith('暂存编辑', { start: 5, end: 11, draftRev: 2 })
    expect(h.setDraft).not.toHaveBeenCalled()
    expect(h.submit).not.toHaveBeenCalled()
    expect(h.bridge.controller.getSnapshot()).toMatchObject({ phase: 'ready', hidden: true })
  })

  it('does not sync structured drafts on blur to keep the captured range valid', async () => {
    const h = makeStructuredHarness()
    const pending = h.speech.transcribe({}, new AbortController().signal)
    await pending
    h.complete()
    h.scheduler.runAll()
    h.bridge.controller.syncDraft('失焦编辑')
    expect(h.insertText).not.toHaveBeenCalled()
    expect(h.setDraft).not.toHaveBeenCalled()
  })

  it('falls back to read-only when the host exposes no in-place replace action', async () => {
    const h = makeStructuredHarness({ withActions: false })
    const pending = h.speech.transcribe({}, new AbortController().signal)
    await pending
    h.complete()
    h.scheduler.runAll()
    expect(h.bridge.controller.getSnapshot()).toMatchObject({
      phase: 'ready',
      text: INSERTED,
      structured: true,
      readOnly: true,
    })
    h.bridge.controller.confirm('ignored')
    expect(h.setDraft).not.toHaveBeenCalled()
    expect(h.submit).toHaveBeenCalledTimes(1)
  })

  it('falls back to read-only when the draft changed during transcription', async () => {
    const h = makeStructuredHarness()
    const pending = h.speech.transcribe({}, new AbortController().signal)
    await pending
    h.setSnapshot(afterSnapshot(`看 @a.md 改写${INSERTED}`))
    h.scheduler.runAll()
    expect(h.bridge.controller.getSnapshot()).toMatchObject({
      structured: true,
      readOnly: true,
    })
    expect(h.bridge.controller.getSnapshot().text).toBe(INSERTED)
  })

  it('reports a distinct error when the captured range is stale at confirm time', async () => {
    const h = makeStructuredHarness()
    const pending = h.speech.transcribe({}, new AbortController().signal)
    await pending
    h.complete()
    h.scheduler.runAll()
    h.setSnapshot({ ...afterSnapshot(), draftRev: 9 })
    h.bridge.controller.confirm('编辑后的文本')
    expect(h.bridge.controller.getSnapshot()).toMatchObject({ error: 'draft-changed' })
    expect(h.insertText).toHaveBeenCalledWith('编辑后的文本', { start: 5, end: 11, draftRev: 2 })
    expect(h.setDraft).not.toHaveBeenCalled()
    expect(h.submit).not.toHaveBeenCalled()
  })
})
