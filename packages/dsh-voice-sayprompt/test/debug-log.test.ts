// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  DEBUG_LOG_FORMAT,
  DEBUG_LOG_STORAGE_KEY,
  MAX_STORED_DEBUG_RECORDS,
  appendDebugStage,
  clearDebugLog,
  countDebugLog,
  exportDebugLog,
  loadDebugLog,
  recordDebugPayload,
  subscribeDebugLog,
} from '../src/debug-log.js'
import { newTraceId, readDebugPayload, readDebugStage } from '../src/debug-trace.js'
import { MAX_DEBUG_LOG_STORAGE_CHARS } from '../src/local-quotas.js'
import { normalizeLocalStorage } from '../src/local-normalize.js'

function payload(index = 1) {
  return {
    traceId: `trace-${index}`,
    at: new Date(Date.UTC(2026, 11, 31, 10, 0, index)).toISOString(),
    stages: [
      { name: 'recognize', ok: true, ms: 12, detail: 'provider=deepseek-asr, chars=8' },
      { name: 'optimize', ok: true, ms: 30, detail: 'style=prompt, route=p/m, chars=8->10' },
    ],
  }
}

beforeEach(() => { localStorage.clear() })
afterEach(() => { localStorage.clear() })

describe('debug trace validation', () => {
  it('accepts safe metadata stages and rejects malformed payloads', () => {
    expect(readDebugStage({ name: 'panel', ok: true, ms: 2.4, detail: 'mode=plain' }))
      .toEqual({ name: 'panel', ok: true, ms: 2, detail: 'mode=plain' })
    expect(readDebugStage({ name: 'panel', ok: 'yes' })).toBeUndefined()
    expect(readDebugStage({ name: '', ok: true })).toBeUndefined()
    expect(readDebugPayload(payload())?.stages).toHaveLength(2)
    expect(readDebugPayload({ ...payload(), at: 'not-a-date' })).toBeUndefined()
    expect(readDebugPayload({ ...payload(), stages: [] })).toBeUndefined()
    expect(readDebugPayload({ ...payload(), stages: [{ name: 'x', ok: true, detail: 'x'.repeat(500) }] })?.stages[0].detail)
      .toHaveLength(300)
  })
})

describe('local debug log', () => {
  it('records, appends, exports and clears metadata records', () => {
    let notified = 0
    const unsubscribe = subscribeDebugLog(() => { notified += 1 })
    expect(recordDebugPayload(payload(1), 'session-1')).toBe('trace-1')
    expect(countDebugLog()).toBe(1)
    expect(loadDebugLog()[0]).toMatchObject({ traceId: 'trace-1', sessionId: 'session-1' })
    expect(appendDebugStage('trace-1', { name: 'panel', ok: true, detail: 'mode=plain' })).toBe(true)
    expect(loadDebugLog()[0].stages.map(stage => stage.name)).toEqual(['recognize', 'optimize', 'panel'])
    expect(appendDebugStage('missing', { name: 'panel', ok: true })).toBe(false)
    expect(recordDebugPayload(payload(1))).toBe('trace-1')
    expect(countDebugLog()).toBe(1)

    const exported = JSON.parse(exportDebugLog(new Date('2026-12-31T10:00:00Z')))
    expect(exported.format).toBe(DEBUG_LOG_FORMAT)
    expect(exported.count).toBe(1)
    expect(JSON.stringify(exported)).not.toMatch(/我说|优化后的|转写原文/)

    expect(clearDebugLog()).toBe(true)
    expect(localStorage.getItem(DEBUG_LOG_STORAGE_KEY)).toBeNull()
    expect(countDebugLog()).toBe(0)
    expect(notified).toBeGreaterThanOrEqual(3)
    unsubscribe()
  })

  it('records a client-observed failure payload as its own trace', () => {
    const traceId = recordDebugPayload({
      traceId: newTraceId(),
      at: new Date().toISOString(),
      stages: [{ name: 'transcribe', ok: false, code: 'transcribe-error' }],
    }, 'session-2')
    expect(typeof traceId).toBe('string')
    expect(loadDebugLog()[0]).toMatchObject({
      sessionId: 'session-2',
      stages: [{ name: 'transcribe', ok: false, code: 'transcribe-error' }],
    })
  })

  it('keeps only valid records and drops the oldest beyond the count cap', () => {
    localStorage.setItem(DEBUG_LOG_STORAGE_KEY, JSON.stringify([
      { traceId: 'bad' },
      ...Array.from({ length: MAX_STORED_DEBUG_RECORDS + 5 }, (_, index) => payload(index + 1)),
    ]))
    const records = loadDebugLog()
    expect(records).toHaveLength(MAX_STORED_DEBUG_RECORDS + 5)
    normalizeLocalStorage()
    const trimmed = loadDebugLog()
    expect(trimmed).toHaveLength(MAX_STORED_DEBUG_RECORDS)
    expect(trimmed[0].traceId).toBe('trace-6')
    expect(trimmed.at(-1)?.traceId).toBe(`trace-${MAX_STORED_DEBUG_RECORDS + 5}`)
  })

  it('caps serialized length by dropping the oldest records', () => {
    const bigPayload = (index: number) => ({
      ...payload(index + 1),
      stages: Array.from({ length: 4 }, (_, stage) => ({
        name: `stage-${stage}`,
        ok: true,
        ms: stage,
        detail: 'x'.repeat(300),
      })),
    })
    const many = Array.from({ length: MAX_STORED_DEBUG_RECORDS }, (_, index) => bigPayload(index))
    localStorage.setItem(DEBUG_LOG_STORAGE_KEY, JSON.stringify(many))
    expect(localStorage.getItem(DEBUG_LOG_STORAGE_KEY)!.length).toBeGreaterThan(MAX_DEBUG_LOG_STORAGE_CHARS)
    normalizeLocalStorage()
    const raw = localStorage.getItem(DEBUG_LOG_STORAGE_KEY) ?? ''
    const records = loadDebugLog()
    expect(records.length).toBeGreaterThan(0)
    expect(records.length).toBeLessThanOrEqual(MAX_STORED_DEBUG_RECORDS)
    expect(raw.length).toBeLessThanOrEqual(MAX_DEBUG_LOG_STORAGE_CHARS)
    expect(records.at(-1)?.traceId).toBe(`trace-${MAX_STORED_DEBUG_RECORDS}`)
  })
})
