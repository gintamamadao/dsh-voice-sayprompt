// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'

import {
  SAMPLE_GLOSSARY_CACHE_KEY,
  SESSION_GLOSSARY_CACHE_KEY,
  clearSampleGlossaryMemory,
  emptySampleGlossaryMemory,
  loadSampleGlossaryMemory,
  loadSessionGlossaryCache,
  mergeGlossarySuggestions,
  mergeSessionGlossaryCache,
  saveSampleGlossaryMemory,
  toSessionCacheRecords,
} from '../src/analysis-cache.js'
import { fingerprintSample, fingerprintSessionMessages } from '../src/fingerprint.js'

beforeEach(() => {
  localStorage.clear()
})

describe('content fingerprints', () => {
  it('is stable for identical content and changes when analyzed content changes', () => {
    const messages = [{ role: 'user', text: '讨论 SayPrompt' }, { role: 'assistant', text: '好的' }]
    expect(fingerprintSessionMessages(messages)).toBe(fingerprintSessionMessages([...messages]))
    expect(fingerprintSessionMessages(messages)).toMatch(/^sg1:/)
    expect(fingerprintSessionMessages(messages)).not.toBe(
      fingerprintSessionMessages([{ role: 'assistant', text: '讨论 SayPrompt' }, { role: 'assistant', text: '好的' }]),
    )
    expect(fingerprintSessionMessages(messages)).not.toBe(
      fingerprintSessionMessages([...messages, { role: 'user', text: '新消息' }]),
    )

    const sample = { raw: '旋图', optimized: '旋涂' }
    expect(fingerprintSample(sample)).toBe(fingerprintSample({ ...sample }))
    expect(fingerprintSample(sample)).toMatch(/^sf1:/)
    expect(fingerprintSample(sample)).not.toBe(fingerprintSample({ ...sample, finalText: '旋涂方案' }))
    expect(fingerprintSample(sample)).not.toBe(fingerprintSample({ raw: '旋图', optimized: '别的' }))
  })
})

describe('session glossary cache', () => {
  it('stores, updates, and returns Host request records', () => {
    const record = {
      sessionId: 's1',
      fingerprint: 'sg1:a',
      summary: '第一条摘要',
      entries: [{ from: '赛普特', to: 'SayPrompt' }],
    }
    const saved = mergeSessionGlossaryCache([record], new Date('2026-12-30T12:00:00.000Z'))
    expect(saved).toHaveLength(1)
    expect(saved[0]).toMatchObject(record)
    expect(saved[0].analyzedAt).toBe('2026-12-30T12:00:00.000Z')
    expect(loadSessionGlossaryCache()).toEqual(saved)
    expect(toSessionCacheRecords(saved)).toEqual([record])
    expect(JSON.parse(localStorage.getItem(SESSION_GLOSSARY_CACHE_KEY)!)).toHaveLength(1)

    const updated = mergeSessionGlossaryCache([
      { ...record, fingerprint: 'sg1:b', entries: [] },
      { sessionId: 's2', fingerprint: 'sg1:c', summary: '', entries: [{ from: '旋图', to: '旋涂' }] },
    ], new Date('2026-12-30T12:01:00.000Z'))
    expect(updated.map(item => item.sessionId).sort()).toEqual(['s1', 's2'])
    expect(updated.find(item => item.sessionId === 's1')).toMatchObject({
      fingerprint: 'sg1:b', entries: [], analyzedAt: '2026-12-30T12:01:00.000Z',
    })
  })

  it('drops malformed records and sanitizes stored entries', () => {
    localStorage.setItem(SESSION_GLOSSARY_CACHE_KEY, 'not json')
    expect(loadSessionGlossaryCache()).toEqual([])
    localStorage.setItem(SESSION_GLOSSARY_CACHE_KEY, JSON.stringify([
      { sessionId: '', fingerprint: 'sg1:x', summary: '', entries: [] },
      { sessionId: 's1', fingerprint: 'sg1:x', summary: 42, entries: [] },
      {
        sessionId: 's2',
        fingerprint: 'sg1:y',
        summary: 'ok',
        entries: [
          { from: '错', to: '对' },
          { from: '', to: '对' },
          { from: '相同', to: '相同' },
          { from: '错', to: '重复' },
        ],
      },
    ]))
    const loaded = loadSessionGlossaryCache()
    expect(loaded.map(item => item.sessionId)).toEqual(['s2'])
    expect(loaded[0].entries).toEqual([{ from: '错', to: '对' }])
  })

  it('keeps at most 100 sessions, evicting the least recently handled', () => {
    for (let index = 0; index < 105; index += 1) {
      mergeSessionGlossaryCache([{
        sessionId: `s-${index}`,
        fingerprint: `sg1:${index}`,
        summary: '',
        entries: [],
      }], new Date(Date.UTC(2026, 11, 30, 12, 0, index)))
    }
    const loaded = loadSessionGlossaryCache()
    expect(loaded).toHaveLength(100)
    expect(loaded.some(item => item.sessionId === 's-0')).toBe(false)
    expect(loaded.some(item => item.sessionId === 's-104')).toBe(true)
  })
})

describe('sample glossary memory', () => {
  it('stores analyzed fingerprints and merges pending suggestions without duplicates', () => {
    const memory = {
      analyzed: {
        a: { fingerprint: 'sf1:a', analyzedAt: '2026-12-30T12:00:00.000Z' },
        b: { fingerprint: 'sf1:b', analyzedAt: '2026-12-30T12:00:01.000Z' },
      },
      summary: '第一批',
      entries: [{ from: '旋图', to: '旋涂' }, { from: '旧误', to: '旧正' }],
      updatedAt: '2026-12-30T12:00:01.000Z',
    }
    expect(saveSampleGlossaryMemory(memory)).toBe(true)
    expect(loadSampleGlossaryMemory()).toEqual(memory)
    expect(JSON.parse(localStorage.getItem(SAMPLE_GLOSSARY_CACHE_KEY)!)).toEqual(memory)

    expect(mergeGlossarySuggestions(memory.entries, [
      { from: '旋图', to: '旋涂' },
      { from: '新误', to: '新正' },
    ])).toEqual([
      { from: '旧误', to: '旧正' },
      { from: '旋图', to: '旋涂' },
      { from: '新误', to: '新正' },
    ])

    clearSampleGlossaryMemory()
    expect(loadSampleGlossaryMemory()).toEqual(emptySampleGlossaryMemory())
    expect(localStorage.getItem(SAMPLE_GLOSSARY_CACHE_KEY)).toBeNull()
  })

  it('ignores malformed storage and caps stored suggestions', () => {
    localStorage.setItem(SAMPLE_GLOSSARY_CACHE_KEY, '{broken')
    expect(loadSampleGlossaryMemory()).toEqual(emptySampleGlossaryMemory())
    const entries = Array.from({ length: 250 }, (_, index) => ({ from: `错${index}`, to: `对${index}` }))
    expect(mergeGlossarySuggestions([], entries)).toHaveLength(200)
    expect(mergeGlossarySuggestions([], entries).at(-1)).toEqual({ from: '错249', to: '对249' })
  })
})
