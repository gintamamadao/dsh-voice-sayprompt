/** Pure output-size policy shared by the optimizer and its tests. */

export const MIN_REWRITE_CHARS = 200
export const MAX_REWRITE_RATIO = 2.5

/**
 * Accept at most the absolute output cap and a relative ceiling, so a short
 * spoken request cannot silently turn into a long specification.
 */
export function rewriteCharLimit(sourceLength: number, maxOutputChars: number): number {
  return Math.min(maxOutputChars, Math.max(MIN_REWRITE_CHARS, Math.ceil(sourceLength * MAX_REWRITE_RATIO)))
}
