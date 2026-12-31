/**
 * Trim existing local data to the current per-key quotas once when the plugin
 * loads. Idempotent and best-effort: storage failures are ignored and the
 * existing data is left untouched.
 */

import { compactSampleGlossaryMemory, compactSessionGlossaryCache } from './analysis-cache.js'
import { compactDebugLog } from './debug-log.js'
import { compactVoiceSamples } from './records.js'
import { compactSessionPromptProfiles } from './session-profiles.js'

export function normalizeLocalStorage(): void {
  const tasks = [
    compactVoiceSamples,
    compactSessionPromptProfiles,
    compactSampleGlossaryMemory,
    compactSessionGlossaryCache,
    compactDebugLog,
  ]
  for (const task of tasks) {
    try { task() } catch { /* local storage is best-effort */ }
  }
}
