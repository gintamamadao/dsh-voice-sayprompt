import { test } from 'vitest'
import assert from 'node:assert/strict'

import {
  availableLanguages,
  effectivePreparation,
  orderedCandidates,
  preparationKey,
  resolveBase,
} from '../src/selection.js'

const SELF = 'voice-prompt-optimizer'

function provider(id, phase, extra = {}) {
  return {
    id,
    name: id,
    location: 'host-local',
    languages: ['auto', 'zh'],
    preparation: { phase },
    ...extra,
  }
}

test('auto mode mirrors the official autoOrder and skips the wrapper itself', () => {
  const providers = [
    provider(SELF, 'ready'),
    provider('sensevoice-local', 'ready'),
    provider('deepseek-asr', 'available-in-name-only', { preparation: { phase: 'ready' } }),
  ]
  assert.deepEqual(
    orderedCandidates(providers, ['deepseek-asr', SELF, 'sensevoice-local'], SELF).map(item => item.id),
    ['deepseek-asr', 'sensevoice-local'],
  )
  const chosen = resolveBase(providers, ['deepseek-asr', 'sensevoice-local'], SELF)
  assert.equal(chosen.provider!.id, 'deepseek-asr')
})

test('auto mode prefers a recordable provider over an unavailable one', () => {
  const providers = [
    provider('deepseek-asr', 'unavailable', { preparation: { phase: 'unavailable', reason: 'sign-in-required' } }),
    provider('sensevoice-local', 'ready'),
  ]
  const chosen = resolveBase(providers, ['deepseek-asr', 'sensevoice-local'], SELF)
  assert.equal(chosen.provider!.id, 'sensevoice-local')
})

test('auto mode reports the first non-refusing provider when none is recordable', () => {
  const providers = [
    provider('deepseek-asr', 'failed', { preparation: { phase: 'failed', message: 'nope' } }),
    provider('sensevoice-local', 'unprepared'),
  ]
  const chosen = resolveBase(providers, ['deepseek-asr', 'sensevoice-local'], SELF)
  assert.equal(chosen.provider!.id, 'sensevoice-local')
  assert.deepEqual(
    effectivePreparation(providers, ['deepseek-asr', 'sensevoice-local'], SELF),
    { phase: 'unprepared' },
  )
})

test('an explicit baseProvider is selected by id and missing choices fail clearly', () => {
  const providers = [provider('deepseek-asr', 'ready'), provider('sensevoice-local', 'unprepared')]
  assert.equal(resolveBase(providers, [], SELF, 'sensevoice-local').provider!.id, 'sensevoice-local')
  const missing = resolveBase(providers, [], SELF, 'not-installed')
  assert.match(String(missing.error), /not-installed/)
  const effective = effectivePreparation(providers, [], SELF, 'not-installed')
  assert.equal(effective.phase, 'failed')
  assert.match(String(effective.message), /not-installed/)
})

test('no official recognizer gives a failed state instead of a false ready state', () => {
  const state = effectivePreparation([provider(SELF, 'ready')], [], SELF)
  assert.equal(state.phase, 'failed')
  assert.match(String(state.message), /Voice input/)
})

test('languages are the union of the official providers and always include auto', () => {
  const providers = [
    provider(SELF, 'ready', { languages: ['auto'] }),
    provider('deepseek-asr', 'ready', { languages: ['auto'] }),
    provider('sensevoice-local', 'ready', { languages: ['auto', 'zh', 'en', 'yue', 'ja', 'ko'] }),
  ]
  assert.deepEqual(availableLanguages(providers, SELF), ['auto', 'zh', 'en', 'yue', 'ja', 'ko'])
})

test('preparationKey notices meaningful readiness changes', () => {
  assert.equal(preparationKey({ phase: 'ready' }), preparationKey({ phase: 'ready' }))
  assert.notEqual(preparationKey({ phase: 'ready' }), preparationKey({ phase: 'failed', message: 'x' }))
  assert.equal(preparationKey(undefined), '')
})
