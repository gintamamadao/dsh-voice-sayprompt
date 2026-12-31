/**
 * Client-side degradation state shown on the settings page.
 *
 * `bridge` tracks whether the completion panel was able to wrap the official
 * speech remote. `routes` tracks whether the authenticated Host routes answer;
 * an unanswered route leaves transcription usable but breaks re-optimization,
 * session notes and glossary analysis.
 */

export type BridgeState = 'pending' | 'ready' | 'unavailable'
export type RoutesState = 'unknown' | 'ok' | 'unavailable'

export interface RuntimeStatus {
  bridge: BridgeState
  bridgeSince: number
  routes: RoutesState
}

let status: RuntimeStatus = {
  bridge: 'pending',
  bridgeSince: Date.now(),
  routes: 'unknown',
}

const listeners = new Set<() => void>()

function notify(): void {
  for (const listener of [...listeners]) {
    try { listener() } catch { /* a broken UI subscriber must not break status reporting */ }
  }
}

export function setBridgeState(state: BridgeState): void {
  if (status.bridge === state) return
  status = {
    ...status,
    bridge: state,
    bridgeSince: Date.now(),
  }
  notify()
}

export function setRoutesState(state: RoutesState): void {
  if (status.routes === state) return
  status = { ...status, routes: state }
  notify()
}

export function getRuntimeStatus(): RuntimeStatus {
  return status
}

export function subscribeRuntimeStatus(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
