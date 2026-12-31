// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  SAMPLE_GLOSSARY_CACHE_KEY,
  SESSION_GLOSSARY_CACHE_KEY,
  loadSampleGlossaryMemory,
  loadSessionGlossaryCache,
  mergeSessionGlossaryCache,
  saveSampleGlossaryMemory,
} from '../src/analysis-cache.js'
import {
  LOCAL_STORAGE_TOTAL_CHARS,
  MAX_DEBUG_LOG_STORAGE_CHARS,
  MAX_SAMPLE_GLOSSARY_CACHE_CHARS,
  MAX_SAMPLE_STORAGE_CHARS,
  MAX_SESSION_GLOSSARY_CACHE_CHARS,
  MAX_SESSION_PROFILE_STORAGE_CHARS,
  MAX_SESSION_PROFILE_SUMMARY_CHARS,
} from '../src/local-quotas.js'
import { normalizeLocalStorage } from '../src/local-normalize.js'
import { addVoiceSample, loadVoiceSamples } from '../src/records.js'
import { SAMPLE_STORAGE_KEY } from '../src/samples.js'
import {
  SESSION_PROMPTS_STORAGE_KEY,
  loadSessionPromptProfiles,
  saveSessionPromptProfile,
} from '../src/session-profiles.js'

beforeEach(() => {
  localStorage.clear()
})

afterEach(() => {
  vi.restoreAllMocks()
})

function longTerm(prefix: string, index: number): string {
  const head = `${prefix}${index}-`
  return head + '字'.repeat(200 - head.length)
}

function longEntries(count: number): Array<{ from: string; to: string }> {
  return Array.from({ length: count }, (_, index) => ({
    from: longTerm('错', index),
    to: longTerm('对', index),
  }))
}

function bigProfile(index: number, updatedAt: string) {
  return {
    sessionId: `s-${index}`,
    updatedAt,
    summary: '摘'.repeat(1000),
    outline: '纲'.repeat(8000),
    terms: Array.from({ length: 50 }, (_, term) => `术语${term}-` + 'x'.repeat(290)),
    prompt: '提'.repeat(4000),
  }
}

function minutes(index: number): string {
  return new Date(Date.UTC(2026, 11, 30, 12, 0, index)).toISOString()
}

describe('local storage quotas', () => {
  it('keeps the per-key quotas summing to the total budget', () => {
    expect(LOCAL_STORAGE_TOTAL_CHARS).toBe(1_600_000)
    expect(
      MAX_SAMPLE_STORAGE_CHARS
      + MAX_SESSION_PROFILE_STORAGE_CHARS
      + MAX_SESSION_GLOSSARY_CACHE_CHARS
      + MAX_SAMPLE_GLOSSARY_CACHE_CHARS
      + MAX_DEBUG_LOG_STORAGE_CHARS,
    ).toBe(LOCAL_STORAGE_TOTAL_CHARS)
  })

  it('trims voice samples to the new character cap while keeping the newest records', () => {
    for (let index = 0; index < 40; index += 1) {
      addVoiceSample({
        sessionId: 's1',
        raw: `raw${index}-` + 'a'.repeat(11000),
        optimized: 'b'.repeat(11000),
        optimization: { optimized: true },
      })
    }
    const raw = localStorage.getItem(SAMPLE_STORAGE_KEY)!
    expect(raw.length).toBeLessThanOrEqual(MAX_SAMPLE_STORAGE_CHARS)
    const stored = loadVoiceSamples()
    expect(stored.length).toBeLessThan(40)
    expect(stored.at(-1)!.raw.startsWith('raw39-')).toBe(true)
    expect(stored[0].raw.startsWith('raw0-')).toBe(false)
  })

  it('trims session profiles by summary, total characters, and recency', () => {
    for (let index = 0; index < 18; index += 1) {
      expect(saveSessionPromptProfile(bigProfile(index, minutes(index)))).toBe(true)
    }
    const raw = localStorage.getItem(SESSION_PROMPTS_STORAGE_KEY)!
    expect(raw.length).toBeLessThanOrEqual(MAX_SESSION_PROFILE_STORAGE_CHARS)
    const profiles = loadSessionPromptProfiles()
    expect(Object.keys(profiles).length).toBeLessThan(18)
    expect(profiles['s-17']).toBeDefined()
    expect(profiles['s-0']).toBeUndefined()
    expect(profiles['s-17'].summary!.length).toBe(MAX_SESSION_PROFILE_SUMMARY_CHARS)
  })

  it('trims session glossary cache records to the character cap, keeping recent sessions', () => {
    for (const [index, sessionId] of ['a', 'b', 'c'].entries()) {
      mergeSessionGlossaryCache([{
        sessionId,
        fingerprint: `sg1:${sessionId}`,
        summary: '摘要',
        entries: longEntries(200),
      }], new Date(minutes(index + 10)))
    }
    const raw = localStorage.getItem(SESSION_GLOSSARY_CACHE_KEY)!
    expect(raw.length).toBeLessThanOrEqual(MAX_SESSION_GLOSSARY_CACHE_CHARS)
    const cached = loadSessionGlossaryCache()
    expect(cached.some(record => record.sessionId === 'c')).toBe(true)
    expect(cached.some(record => record.sessionId === 'a')).toBe(false)
  })

  it('trims sample glossary memory to the character cap, keeping newest suggestions', () => {
    const entries = longEntries(200)
    const analyzed = Object.fromEntries(Array.from({ length: 300 }, (_, index) => [
      `sample-${index}`,
      { fingerprint: `sf1:${index}`, analyzedAt: minutes(index) },
    ]))
    expect(saveSampleGlossaryMemory({
      analyzed,
      summary: '摘要',
      entries,
      updatedAt: minutes(1),
    })).toBe(true)
    const raw = localStorage.getItem(SAMPLE_GLOSSARY_CACHE_KEY)!
    expect(raw.length).toBeLessThanOrEqual(MAX_SAMPLE_GLOSSARY_CACHE_CHARS)
    const memory = loadSampleGlossaryMemory()
    expect(memory.entries.at(-1)).toEqual(entries.at(-1))
    expect(memory.entries.length).toBeLessThanOrEqual(200)
    expect(memory.analyzed['sample-299']).toBeDefined()
  })

  it('normalizes legacy oversized data across all keys on load', () => {
    localStorage.setItem(SAMPLE_STORAGE_KEY, JSON.stringify(
      Array.from({ length: 90 }, (_, index) => ({
        id: `sample-${index}`,
        createdAt: minutes(index),
        raw: `raw${index}-` + 'a'.repeat(5000),
        optimized: 'b'.repeat(5000),
        optimization: { optimized: true },
      })),
    ))
    localStorage.setItem(SESSION_PROMPTS_STORAGE_KEY, JSON.stringify(
      Object.fromEntries(Array.from({ length: 30 }, (_, index) => {
        const profile = bigProfile(index, minutes(index))
        return [profile.sessionId, profile]
      })),
    ))
    localStorage.setItem(SESSION_GLOSSARY_CACHE_KEY, JSON.stringify(
      Array.from({ length: 6 }, (_, index) => ({
        sessionId: `cache-${index}`,
        fingerprint: `sg1:${index}`,
        summary: '摘要',
        entries: longEntries(200),
        analyzedAt: minutes(index),
      })),
    ))
    localStorage.setItem(SAMPLE_GLOSSARY_CACHE_KEY, JSON.stringify({
      analyzed: Object.fromEntries(Array.from({ length: 300 }, (_, index) => [
        `sample-${index}`,
        { fingerprint: `sf1:${index}`, analyzedAt: minutes(index) },
      ])),
      summary: '摘要',
      entries: longEntries(200),
      updatedAt: minutes(1),
    }))
    expect(localStorage.getItem(SAMPLE_STORAGE_KEY)!.length).toBeGreaterThan(MAX_SAMPLE_STORAGE_CHARS)
    expect(localStorage.getItem(SESSION_PROMPTS_STORAGE_KEY)!.length).toBeGreaterThan(MAX_SESSION_PROFILE_STORAGE_CHARS)
    expect(localStorage.getItem(SESSION_GLOSSARY_CACHE_KEY)!.length).toBeGreaterThan(MAX_SESSION_GLOSSARY_CACHE_CHARS)
    expect(localStorage.getItem(SAMPLE_GLOSSARY_CACHE_KEY)!.length).toBeGreaterThan(MAX_SAMPLE_GLOSSARY_CACHE_CHARS)

    normalizeLocalStorage()

    const samplesRaw = localStorage.getItem(SAMPLE_STORAGE_KEY)!
    const profilesRaw = localStorage.getItem(SESSION_PROMPTS_STORAGE_KEY)!
    const sessionCacheRaw = localStorage.getItem(SESSION_GLOSSARY_CACHE_KEY)!
    const sampleCacheRaw = localStorage.getItem(SAMPLE_GLOSSARY_CACHE_KEY)!
    expect(samplesRaw.length).toBeLessThanOrEqual(MAX_SAMPLE_STORAGE_CHARS)
    expect(profilesRaw.length).toBeLessThanOrEqual(MAX_SESSION_PROFILE_STORAGE_CHARS)
    expect(sessionCacheRaw.length).toBeLessThanOrEqual(MAX_SESSION_GLOSSARY_CACHE_CHARS)
    expect(sampleCacheRaw.length).toBeLessThanOrEqual(MAX_SAMPLE_GLOSSARY_CACHE_CHARS)
    expect(samplesRaw.length + profilesRaw.length + sessionCacheRaw.length + sampleCacheRaw.length)
      .toBeLessThanOrEqual(LOCAL_STORAGE_TOTAL_CHARS)

    const samples = loadVoiceSamples()
    expect(samples.length).toBeLessThan(90)
    expect(samples.at(-1)!.raw.startsWith('raw89-')).toBe(true)
    const profiles = loadSessionPromptProfiles()
    expect(Object.keys(profiles).length).toBeLessThan(30)
    expect(profiles['s-29']).toBeDefined()
    expect(profiles['s-29'].summary!.length).toBe(MAX_SESSION_PROFILE_SUMMARY_CHARS)
    const cached = loadSessionGlossaryCache()
    expect(cached.some(record => record.sessionId === 'cache-5')).toBe(true)
    expect(cached.some(record => record.sessionId === 'cache-0')).toBe(false)
    const memory = loadSampleGlossaryMemory()
    expect(memory.entries.at(-1)).toEqual(longEntries(200).at(-1))
    expect(memory.analyzed['sample-299']).toBeDefined()

    // A second normalization is a no-op and never grows the stored data.
    normalizeLocalStorage()
    expect(localStorage.getItem(SAMPLE_STORAGE_KEY)).toBe(samplesRaw)
    expect(localStorage.getItem(SESSION_PROMPTS_STORAGE_KEY)).toBe(profilesRaw)
    expect(localStorage.getItem(SESSION_GLOSSARY_CACHE_KEY)).toBe(sessionCacheRaw)
    expect(localStorage.getItem(SAMPLE_GLOSSARY_CACHE_KEY)).toBe(sampleCacheRaw)
  })

  it('handles storage quota failures without throwing', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError')
    })
    expect(saveSessionPromptProfile(bigProfile(0, minutes(0)))).toBe(false)
    expect(saveSampleGlossaryMemory({
      analyzed: {},
      summary: '',
      entries: [],
      updatedAt: minutes(0),
    })).toBe(false)
    expect(addVoiceSample({
      raw: '原文', optimized: '优化', optimization: { optimized: true },
    })).toBeUndefined()
    expect(() => normalizeLocalStorage()).not.toThrow()
    setItem.mockRestore()
  })
})
