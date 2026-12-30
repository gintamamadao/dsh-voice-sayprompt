// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  SAMPLE_FINAL_WINDOW_MS,
  SAMPLE_FORMAT,
  SAMPLE_STORAGE_KEY,
  serializeVoiceSamples,
} from '../src/samples.js'
import {
  addVoiceSample,
  clearVoiceSamples,
  countVoiceSamples,
  exportVoiceSamples,
  loadVoiceSamples,
  markVoiceSamplesFinal,
  subscribeVoiceSamples,
} from '../src/records.js'

beforeEach(() => {
  localStorage.clear()
})

describe('local voice sample records', () => {
  it('appends records, notifies subscribers, and exports JSON', () => {
    const listener = vi.fn()
    const unsubscribe = subscribeVoiceSamples(listener)
    const first = addVoiceSample({
      sessionId: 's1', raw: '原始', optimized: '优化后', optimization: { optimized: true },
    })
    expect(first).toBeDefined()
    expect(countVoiceSamples()).toBe(1)
    expect(listener).toHaveBeenCalledTimes(1)
    const second = addVoiceSample({
      sessionId: 's2', raw: '原文2', optimized: '优化2', optimization: { optimized: false, code: 'fidelity' },
    })
    expect(second).toBeDefined()
    const stored = loadVoiceSamples()
    expect(stored).toHaveLength(2)
    const exported = JSON.parse(exportVoiceSamples())
    expect(exported.format).toBe(SAMPLE_FORMAT)
    expect(exported.count).toBe(2)
    expect(exported.samples[0]).toMatchObject({
      raw: '原始', optimized: '优化后', optimization: { optimized: true },
    })
    unsubscribe()
    addVoiceSample({ raw: '3', optimized: '3', optimization: { optimized: true } })
    expect(listener).toHaveBeenCalledTimes(2)
  })

  it('marks matching recent unfinalized samples as sent for the same session only', () => {
    const now = Date.now()
    const listener = vi.fn()
    const unsubscribe = subscribeVoiceSamples(listener)
    const a = addVoiceSample({
      sessionId: 's1', raw: 'a', optimized: 'a', optimization: { optimized: true },
    })!
    const b = addVoiceSample({
      sessionId: 's2', raw: 'b', optimized: 'b', optimization: { optimized: true },
    })!
    const old = addVoiceSample({
      sessionId: 's1', raw: 'old', optimized: 'old', optimization: { optimized: true },
    })!
    localStorage.setItem(SAMPLE_STORAGE_KEY, JSON.stringify(loadVoiceSamples().map(sample =>
      sample.id === old.id
        ? { ...sample, createdAt: new Date(now - SAMPLE_FINAL_WINDOW_MS - 1000).toISOString() }
        : sample)))

    const callsBeforeFinal = listener.mock.calls.length
    expect(markVoiceSamplesFinal('s1', '最终发送', 'message')).toBe(true)
    expect(listener).toHaveBeenCalledTimes(callsBeforeFinal + 1)
    const stored = loadVoiceSamples()
    expect(stored.find(sample => sample.id === a.id)).toMatchObject({
      finalText: '最终发送', finalSource: 'message',
    })
    expect(stored.find(sample => sample.id === b.id)!.finalText).toBeUndefined()
    expect(stored.find(sample => sample.id === old.id)!.finalText).toBeUndefined()

    // Already-finalized records are not overwritten by a later message.
    expect(markVoiceSamplesFinal('s1', '第二次发送', 'panel')).toBe(false)
    expect(markVoiceSamplesFinal('s2', '第二个会话', 'panel')).toBe(true)
    expect(loadVoiceSamples().find(sample => sample.id === b.id)).toMatchObject({
      finalText: '第二个会话', finalSource: 'panel',
    })
    unsubscribe()
  })

  it('clears records and trims to the maximum count', () => {
    for (let index = 0; index < 305; index += 1) {
      addVoiceSample({
        sessionId: 's1', raw: `raw-${index}`, optimized: `opt-${index}`, optimization: { optimized: true },
      })
    }
    const stored = loadVoiceSamples()
    expect(stored).toHaveLength(300)
    expect(stored[0].raw).toBe('raw-5')
    expect(stored[stored.length - 1].raw).toBe('raw-304')
    expect(clearVoiceSamples()).toBe(true)
    expect(countVoiceSamples()).toBe(0)
    expect(loadVoiceSamples()).toEqual([])
  })

  it('serializes records with an export envelope', () => {
    const json = serializeVoiceSamples([{
      id: 'x',
      createdAt: '2026-12-29T00:00:00.000Z',
      raw: 'r',
      optimized: 'o',
      optimization: { optimized: true },
    }], new Date('2026-12-29T01:02:03.000Z'))
    expect(JSON.parse(json)).toMatchObject({
      format: SAMPLE_FORMAT,
      exportedAt: '2026-12-29T01:02:03.000Z',
      count: 1,
    })
  })
})
