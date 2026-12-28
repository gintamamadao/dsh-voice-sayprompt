/** User-supplied wording fixes: `wrong => right`, one per line. */

const MAX_ENTRIES = 100

/** Parse the glossary textarea, ignoring blanks, comments, and bad lines. */
export function parseGlossary(value: unknown): [string, string][] {
  const entries: [string, string][] = []
  for (const line of String(value ?? '').split(/\r?\n/)) {
    const trimmed = line.trim()
    if (trimmed === '' || trimmed.startsWith('#')) continue
    const separator = trimmed.indexOf('=>')
    if (separator <= 0) continue
    const from = trimmed.slice(0, separator).trim()
    const to = trimmed.slice(separator + 2).trim()
    if (from === '' || to === '' || from === to) continue
    entries.push([from, to])
    if (entries.length >= MAX_ENTRIES) break
  }
  return entries
}

/** Apply literal replacements before the model sees the transcript. */
export function applyGlossary(text: unknown, glossary: unknown): string {
  let result = String(text ?? '')
  for (const [from, to] of parseGlossary(glossary)) result = result.split(from).join(to)
  return result
}

/** A short system-prompt hint so the model also sees the preferred wording. */
export function glossaryHint(glossary: unknown): string {
  const entries = parseGlossary(glossary)
  if (entries.length === 0) return ''
  return [
    '术语表（仅用于同音误识别时纠正；不要凭空添加这些词）：',
    ...entries.map(([from, to]) => `- ${from} → ${to}`),
  ].join('\n')
}
