import { test } from 'vitest'
import assert from 'node:assert/strict'

import { extractProtectedTokens, missingProtectedTokens } from '../src/fidelity.js'
import { applyGlossary, glossaryHint, parseGlossary } from '../src/glossary.js'

test('glossary parser accepts wrong => preferred lines and ignores junk', () => {
  const entries = parseGlossary([
    '# this is a comment',
    '',
    'Deep Seek => DeepSeek',
    '旋图 => 旋涂',
    'missing separator',
    'same => same',
    ' => nope',
  ].join('\n'))
  assert.deepEqual(entries, [['Deep Seek', 'DeepSeek'], ['旋图', '旋涂']])
})

test('glossary replacement is literal and keeps unmatched text', () => {
  assert.equal(applyGlossary('打开 Deep Seek 看 a.b 和 axb', 'Deep Seek => DeepSeek\na.b => 文件'), '打开 DeepSeek 看 文件 和 axb')
  assert.equal(applyGlossary('没有术语', ''), '没有术语')
  assert.match(glossaryHint('旋图 => 旋涂'), /旋图 → 旋涂/)
  assert.equal(glossaryHint(''), '')
})

test('protected tokens include numbers, URLs, e-mail, paths, and filenames', () => {
  const source = '请在 2026-12-20 前把 /Users/a/报告/report-v2.pdf 和 config.json 发到 test@example.com，也看 https://example.com/a?q=1，预算 1,000 元。'
  const tokens = extractProtectedTokens(source)
  assert.ok(tokens.includes('https://example.com/a?q=1'))
  assert.ok(tokens.includes('test@example.com'))
  assert.ok(tokens.includes('/Users/a/报告/report-v2.pdf'))
  assert.ok(tokens.includes('config.json'))
  assert.ok(tokens.includes('1,000'))
  assert.ok(tokens.includes('2026'))
})

test('fidelity check accepts spacing and thousands-separator normalization', () => {
  assert.deepEqual(missingProtectedTokens('预算 1,000 元，版本 0.3.0', '预算 1000 元，版本 0.3.0'), [])
  assert.deepEqual(missingProtectedTokens('看 https://example.com/a?q=1。', '看 https://example.com/a?q=1 。'), [])
})

test('fidelity check reports protected tokens that disappeared', () => {
  const missing = missingProtectedTokens(
    '把 report-v2.pdf 在 2026-12-20 前发到 test@example.com。',
    '把报告在 2026 前发到 test@example.com。',
  )
  assert.ok(missing.includes('report-v2.pdf'))
  assert.ok(missing.includes('12'))
  assert.deepEqual(missingProtectedTokens('今天天气不错。', '今天天气真好。'), [])
})
