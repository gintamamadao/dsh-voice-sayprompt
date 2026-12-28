/**
 * Deterministic guards for a model rewrite. If a number, URL, e-mail address,
 * path, or filename from the transcript disappears, keep the transcript.
 */

const URL = /\bhttps?:\/\/[^\s<>"'，。；！？、）】》]+/gu
const EMAIL = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g
const WINDOWS_PATH = /\b[A-Za-z]:\\[^\s，。；！？、）】》]+/gu
const UNIX_PATH = /(?:~|\.{1,2})?(?:\/[\p{L}\p{N}_.-]+){2,}\/?/gu
const FILENAME = /\b[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*\.[A-Za-z]{1,8}\b/g
const NUMBER = /\d+(?:[.,]\d+)*/g
const PATTERNS = [URL, EMAIL, WINDOWS_PATH, UNIX_PATH, FILENAME, NUMBER]

const trimTrailingPunctuation = (value: string): string => value.replace(/[.,;:!?)\]}]+$/u, '')

/** Compare loosely enough for punctuation and spacing differences. */
function canonical(value: string): string {
  return value.normalize('NFKC').toLowerCase().replace(/[\s\u00a0,，]/gu, '')
}

/** Return the data the optimized text must not lose (deduplicated). */
export function extractProtectedTokens(value: unknown): string[] {
  let rest = String(value ?? '')
  const found = new Set<string>()
  for (const pattern of PATTERNS) {
    for (const match of rest.matchAll(pattern)) {
      const token = trimTrailingPunctuation(match[0])
      if (token !== '') found.add(token)
    }
    // Do not let a URL also contribute an inner path or filename token.
    rest = rest.replace(pattern, ' ')
  }
  return [...found]
}

/**
 * Check all protected tokens from the source appear in the candidate.
 * @returns missing original tokens; an empty array means the check passed.
 */
export function missingProtectedTokens(source: unknown, candidate: unknown): string[] {
  const haystack = canonical(String(candidate ?? ''))
  return extractProtectedTokens(source).filter(token => !haystack.includes(canonical(token)))
}
