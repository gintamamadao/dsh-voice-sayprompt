import { expect, test } from 'vitest'

import { cleanFillerWords } from '../src/fillers.js'

test('removes standalone Chinese filler words at the start and after punctuation', () => {
  expect(cleanFillerWords('嗯，呃，帮我看一下旋涂的方案。')).toBe('帮我看一下旋涂的方案。')
  expect(cleanFillerWords('你好。嗯，帮我看一下方案。')).toBe('你好。帮我看一下方案。')
  expect(cleanFillerWords('嗯嗯 帮我看一下方案。')).toBe('帮我看一下方案。')
  expect(cleanFillerWords('  呃、帮我检查一下。')).toBe('帮我检查一下。')
})

test('keeps mid-sentence words that could carry meaning', () => {
  expect(cleanFillerWords('我觉得嗯这个方案不错。')).toBe('我觉得嗯这个方案不错。')
  expect(cleanFillerWords('那个文件我看过了。')).toBe('那个文件我看过了。')
})

test('removes standalone English fillers and preserves the opening capital', () => {
  expect(cleanFillerWords('Um, uh, please check this path.')).toBe('Please check this path.')
  expect(cleanFillerWords('The plan is um, fine.')).toBe('The plan is fine.')
  expect(cleanFillerWords('Summary: uh, done.')).toBe('Summary: done.')
})

test('never returns an empty string when the text is only fillers or not a string', () => {
  expect(cleanFillerWords('嗯')).toBe('嗯')
  expect(cleanFillerWords('嗯，')).toBe('嗯，')
  expect(cleanFillerWords('   ')).toBe('')
  expect(cleanFillerWords(undefined)).toBe('')
  expect(cleanFillerWords(42)).toBe('')
})

import { rewriteCharLimit } from '../src/rewrite-policy.js'

test('relative rewrite limit keeps a 200-char floor and caps at the absolute maximum', () => {
  expect(rewriteCharLimit(10, 8000)).toBe(200)
  expect(rewriteCharLimit(100, 8000)).toBe(250)
  expect(rewriteCharLimit(4000, 8000)).toBe(8000)
  expect(rewriteCharLimit(100, 120)).toBe(120)
})
