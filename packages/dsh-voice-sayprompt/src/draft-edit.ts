/**
 * Pure draft-editing policies for the completion bridge.
 *
 * The official composer draft is a clipboard projection in which each
 * reference chip expands to its clipboard text, while the official
 * `insertText` range uses detect coordinates in which every chip counts as
 * one character. These helpers keep that coordinate conversion and the strict
 * "only edit when the before/after drafts prove the range" policy outside the
 * stateful bridge.
 */

import type {
  InputOccurrenceLike,
  InputTokenSpanLike,
  SessionInputStateLike,
} from './publish-contract.js'

type EditPlan =
  | { mode: 'plain' }
  | { mode: 'replace-span'; span: InputTokenSpanLike }
  | { mode: 'read-only' }

export type { EditPlan }

/** The official draft contains something a whole-draft plain-text replacement would destroy. */
export function hasStructuredDraft(snapshot: SessionInputStateLike | undefined): boolean {
  if (snapshot === undefined) return false
  if ((snapshot.attachmentIds?.length ?? 0) > 0) return true
  if ((snapshot.occurrences?.length ?? 0) > 0) return true
  // Command chips expose their claim in the official InputState. Plain text
  // starting with "/" (for example a path) is not a structured draft.
  return snapshot.claim !== undefined
}

function validOccurrences(
  occurrences: readonly InputOccurrenceLike[] | undefined,
): occurrences is readonly InputOccurrenceLike[] {
  if (!Array.isArray(occurrences)) return false
  return occurrences.every(occ => occ !== null && typeof occ === 'object'
    && Number.isInteger(occ.offset) && occ.offset >= 0
    && Number.isInteger(occ.length) && occ.length >= 1)
}

/** Map a clipboard-projection boundary to the editor's detect coordinates. */
function detectOffsetFromClipboard(
  clipboardOffset: number,
  occurrences: readonly InputOccurrenceLike[] | undefined,
): number | undefined {
  if (!Number.isInteger(clipboardOffset) || clipboardOffset < 0 || !validOccurrences(occurrences)) return undefined
  let shift = 0
  for (const occ of occurrences) {
    if (clipboardOffset <= occ.offset) break
    if (clipboardOffset < occ.offset + occ.length) return undefined
    shift += occ.length - 1
  }
  const detect = clipboardOffset - shift
  return detect >= 0 ? detect : undefined
}

/** Map a detect-coordinate boundary to the clipboard projection (chips expand to clipboardText). */
function clipboardOffsetFromDetect(
  detectOffset: number,
  occurrences: readonly InputOccurrenceLike[] | undefined,
): number | undefined {
  if (!Number.isInteger(detectOffset) || detectOffset < 0 || !validOccurrences(occurrences)) return undefined
  let shift = 0
  for (const occ of occurrences) {
    const detectStart = occ.offset - shift
    if (detectStart < 0) return undefined
    if (detectOffset <= detectStart) return detectOffset + shift
    if (detectOffset < detectStart + 1) return undefined
    shift += occ.length - 1
  }
  return detectOffset + shift
}

/**
 * Build the exact range of the just-inserted transcript inside a structured
 * draft. The check is deliberately strict: if the before/after drafts, captured
 * selection or reference layout disagree in any way, the caller falls back to
 * read-only instead of risking an edit at the wrong place.
 */
export function resolveStructuredSpan(
  before: SessionInputStateLike | undefined,
  insertion: InputTokenSpanLike | undefined,
  after: SessionInputStateLike | undefined,
  insertedText: string,
): InputTokenSpanLike | undefined {
  if (before === undefined || insertion === undefined || after === undefined || insertedText === '') return undefined
  if (typeof before.draft !== 'string' || typeof after.draft !== 'string') return undefined
  if (after.draftRev === undefined || !Number.isInteger(after.draftRev)) return undefined
  if (!Array.isArray(before.occurrences) || !Array.isArray(after.occurrences)) return undefined
  const clipStart = clipboardOffsetFromDetect(insertion.start, before.occurrences)
  const clipEnd = clipboardOffsetFromDetect(insertion.end, before.occurrences)
  if (clipStart === undefined || clipEnd === undefined || clipStart > clipEnd || clipEnd > before.draft.length) return undefined
  const expectedAfter = before.draft.slice(0, clipStart) + insertedText + before.draft.slice(clipEnd)
  if (expectedAfter !== after.draft) return undefined
  const start = detectOffsetFromClipboard(clipStart, after.occurrences)
  if (start === undefined) return undefined
  return { start, end: start + insertedText.length, draftRev: after.draftRev }
}
