/**
 * Conservative local-only cleanup for obvious filler words.
 *
 * The model still owns rewriting; this helper only removes standalone
 * hesitation sounds so the model sees fewer tokens and a model fallback is
 * still a little cleaner. It never touches content words.
 */

const CJK_FILLER = /(^|[\s，。！？；：、,.!?;:])(?:(?:嗯|呃|唔)+(?:[，,、]?\s*))+/gu
const LATIN_FILLER = /(^|[\s，。！？；：、,.!?;:])(?:(?:um+|uh+|erm+)(?:[，,、]\s*|\s+))+/gi

/** Remove only standalone Chinese/English hesitation fillers; never turn non-empty text into an empty string. */
export function cleanFillerWords(value: unknown): string {
  if (typeof value !== 'string') return ''
  const original = value
  let cleaned = original.replace(CJK_FILLER, '$1').replace(LATIN_FILLER, '$1').trim()
  if (cleaned === '') return original.trim()
  if (/^[a-z]/.test(cleaned) && /^[A-Z]/.test(original.trim())) {
    cleaned = cleaned[0].toUpperCase() + cleaned.slice(1)
  }
  return cleaned
}
