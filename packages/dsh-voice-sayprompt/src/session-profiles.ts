/**
 * Browser-local, per-session voice optimization profiles.
 *
 * A profile contains the session outline, professional terms and session-only
 * prompt generated from the conversation. It never changes the global
 * `globalPrompt` config; the active profile is sent to the Host only when the
 * user explicitly applies it or when the current session transcribes.
 */

import {
  MAX_SESSION_OUTLINE_CHARS,
  MAX_SESSION_PROMPT_CHARS,
  MAX_SESSION_TERMS,
  MAX_SESSION_TERM_CHARS,
} from './contexts.js'
import type { SessionPromptContext, SessionPromptProfile } from './contexts.js'

export const SESSION_PROMPTS_STORAGE_KEY = 'voice-prompt-optimizer:session-prompts:v1'
export const MAX_STORED_SESSION_PROFILES = 50

function storage(): Storage | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage
  } catch {
    return undefined
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function sanitizeContext(value: unknown): SessionPromptContext | undefined {
  if (!isRecord(value)) return undefined
  if (typeof value.prompt !== 'string' || typeof value.outline !== 'string' || !Array.isArray(value.terms)) {
    return undefined
  }
  const prompt = value.prompt.trim()
  const outline = value.outline.trim()
  if (prompt === '' || prompt.length > MAX_SESSION_PROMPT_CHARS) return undefined
  if (outline === '' || outline.length > MAX_SESSION_OUTLINE_CHARS) return undefined
  const terms: string[] = []
  for (const item of value.terms) {
    if (typeof item !== 'string') return undefined
    const term = item.trim()
    if (term === '' || term.length > MAX_SESSION_TERM_CHARS) return undefined
    if (!terms.includes(term)) terms.push(term)
    if (terms.length > MAX_SESSION_TERMS) return undefined
  }
  return { prompt, outline, terms }
}

function readProfile(value: unknown): SessionPromptProfile | undefined {
  if (!isRecord(value)) return undefined
  if (typeof value.sessionId !== 'string' || value.sessionId === '') return undefined
  if (typeof value.updatedAt !== 'string' || Number.isNaN(Date.parse(value.updatedAt))) return undefined
  if (value.summary !== undefined && typeof value.summary !== 'string') return undefined
  const context = sanitizeContext(value)
  if (context === undefined) return undefined
  return {
    sessionId: value.sessionId,
    updatedAt: value.updatedAt,
    ...(typeof value.summary === 'string' ? { summary: value.summary } : {}),
    ...context,
  }
}

export function loadSessionPromptProfiles(): Record<string, SessionPromptProfile> {
  const store = storage()
  if (store === undefined) return {}
  try {
    const raw = store.getItem(SESSION_PROMPTS_STORAGE_KEY)
    if (raw === null || raw === '') return {}
    const parsed: unknown = JSON.parse(raw)
    if (!isRecord(parsed)) return {}
    const profiles: Record<string, SessionPromptProfile> = {}
    for (const [key, value] of Object.entries(parsed)) {
      const profile = readProfile(value)
      if (profile !== undefined && profile.sessionId === key) profiles[key] = profile
    }
    return profiles
  } catch {
    return {}
  }
}

export function getSessionPromptProfile(sessionId: string | undefined): SessionPromptProfile | undefined {
  if (sessionId === undefined || sessionId === '') return undefined
  return loadSessionPromptProfiles()[sessionId]
}

export function saveSessionPromptProfile(profile: SessionPromptProfile): boolean {
  const store = storage()
  if (store === undefined) return false
  const context = sanitizeContext(profile)
  if (context === undefined || profile.sessionId === '') return false
  const clean: SessionPromptProfile = {
    sessionId: profile.sessionId,
    updatedAt: Number.isNaN(Date.parse(profile.updatedAt)) ? new Date().toISOString() : profile.updatedAt,
    ...(profile.summary === undefined ? {} : { summary: profile.summary }),
    ...context,
  }
  const profiles = loadSessionPromptProfiles()
  profiles[clean.sessionId] = clean
  const entries = Object.entries(profiles)
    .sort(([, left], [, right]) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt))
    .slice(0, MAX_STORED_SESSION_PROFILES)
  try {
    store.setItem(SESSION_PROMPTS_STORAGE_KEY, JSON.stringify(Object.fromEntries(entries)))
    return true
  } catch {
    return false
  }
}

export function clearSessionPromptProfile(sessionId: string): boolean {
  const store = storage()
  if (store === undefined) return false
  const profiles = loadSessionPromptProfiles()
  if (!(sessionId in profiles)) return true
  delete profiles[sessionId]
  try {
    store.setItem(SESSION_PROMPTS_STORAGE_KEY, JSON.stringify(profiles))
    return true
  } catch {
    return false
  }
}

/** Context object sent to the Host for one optimization or transcription. */
export function profileContext(profile: SessionPromptProfile | undefined): SessionPromptContext | null {
  if (profile === undefined) return null
  return { prompt: profile.prompt, outline: profile.outline, terms: profile.terms }
}
