// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'

import {
  SESSION_PROMPTS_STORAGE_KEY,
  clearAllSessionPromptProfiles,
  getSessionPromptProfile,
  loadSessionPromptProfiles,
  profileContext,
  saveSessionPromptProfile,
} from '../src/session-profiles.js'

beforeEach(() => {
  localStorage.clear()
})

describe('session prompt profiles', () => {
  it('saves, loads, overwrites and clears per-session profiles', () => {
    const first = {
      sessionId: 's1',
      updatedAt: '2026-12-29T15:00:00.000Z',
      summary: '会话摘要',
      outline: '1. 目标\n2. 待办',
      terms: ['旋涂', 'SayPrompt'],
      prompt: '仅用于 s1 的提示',
    }
    expect(saveSessionPromptProfile(first)).toBe(true)
    expect(getSessionPromptProfile('s1')).toEqual(first)
    expect(getSessionPromptProfile('s2')).toBeUndefined()
    expect(profileContext(getSessionPromptProfile('s1'))).toEqual({
      outline: '1. 目标\n2. 待办', terms: ['旋涂', 'SayPrompt'], prompt: '仅用于 s1 的提示',
    })

    const second = {
      ...first,
      sessionId: 's2',
      prompt: '仅用于 s2 的提示',
      terms: ['其他术语'],
      updatedAt: '2026-12-29T15:01:00.000Z',
    }
    expect(saveSessionPromptProfile(second)).toBe(true)
    expect(loadSessionPromptProfiles()).toHaveProperty('s1')
    expect(loadSessionPromptProfiles()).toHaveProperty('s2')

    expect(saveSessionPromptProfile({ ...first, prompt: '更新后的 s1 提示' })).toBe(true)
    expect(getSessionPromptProfile('s1')?.prompt).toBe('更新后的 s1 提示')
    expect(getSessionPromptProfile('s2')?.prompt).toBe('仅用于 s2 的提示')

    expect(clearAllSessionPromptProfiles()).toBe(true)
    expect(getSessionPromptProfile('s1')).toBeUndefined()
    expect(getSessionPromptProfile('s2')).toBeUndefined()
  })

  it('rejects invalid profiles and ignores malformed storage', () => {
    expect(saveSessionPromptProfile({
      sessionId: 's1', updatedAt: '2026-12-29T15:00:00.000Z', outline: '提纲', terms: [], prompt: '',
    })).toBe(false)
    expect(saveSessionPromptProfile({
      sessionId: '', updatedAt: '2026-12-29T15:00:00.000Z', outline: '提纲', terms: [], prompt: '提示',
    })).toBe(false)
    expect(getSessionPromptProfile('s1')).toBeUndefined()
    localStorage.setItem(SESSION_PROMPTS_STORAGE_KEY, 'not json')
    expect(loadSessionPromptProfiles()).toEqual({})
    localStorage.setItem(SESSION_PROMPTS_STORAGE_KEY, JSON.stringify({
      s1: { sessionId: 's1', updatedAt: 'bad date', outline: 'o', terms: [], prompt: 'p' },
    }))
    expect(loadSessionPromptProfiles()).toEqual({})
  })

  it('keeps at most 50 session profiles, evicting the oldest', () => {
    for (let index = 0; index < 55; index += 1) {
      const minute = String(index).padStart(2, '0')
      expect(saveSessionPromptProfile({
        sessionId: `s-${index}`,
        updatedAt: `2026-12-29T15:${minute}:00.000Z`,
        outline: `提纲 ${index}`,
        terms: [],
        prompt: `提示 ${index}`,
      })).toBe(true)
    }
    const profiles = loadSessionPromptProfiles()
    expect(Object.keys(profiles)).toHaveLength(50)
    expect(profiles['s-0']).toBeUndefined()
    expect(profiles['s-54']).toBeDefined()
  })
})
