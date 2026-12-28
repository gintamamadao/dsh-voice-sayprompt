/**
 * Pure helpers that describe the wrapper's readiness in terms of the official
 * recognition providers it delegates to.
 */

export interface SpeechPreparation {
  phase?: string
  message?: string
  reason?: string
  [key: string]: unknown
}

export interface SpeechProviderView {
  id: string
  name?: string
  location?: string
  languages?: readonly string[]
  preparation?: SpeechPreparation
  setupEstimate?: unknown
  downloadSources?: unknown
  [key: string]: unknown
}

const RECORDABLE: ReadonlySet<string> = new Set(['ready', 'standby', 'waking'])
const REFUSING: ReadonlySet<string> = new Set(['unavailable', 'failed'])

function others(providers: readonly SpeechProviderView[] | undefined, selfId: string): SpeechProviderView[] {
  return (Array.isArray(providers) ? providers : []).filter((provider) => provider.id !== selfId)
}

/** Prefer the speech service's autoOrder, then any other registered provider. */
export function orderedCandidates(
  providers: readonly SpeechProviderView[] | undefined,
  autoOrder: readonly unknown[] | undefined,
  selfId: string,
): SpeechProviderView[] {
  const candidates = others(providers, selfId)
  const byId = new Map(candidates.map((provider) => [provider.id, provider]))
  const ordered: SpeechProviderView[] = []
  const seen = new Set<string>()
  for (const id of Array.isArray(autoOrder) ? autoOrder : []) {
    if (typeof id !== 'string' || id === selfId || seen.has(id)) continue
    const provider = byId.get(id)
    if (provider !== undefined) {
      ordered.push(provider)
      seen.add(id)
    }
  }
  for (const provider of candidates) if (!seen.has(provider.id)) ordered.push(provider)
  return ordered
}

/**
 * Resolve the official recognizer to wrap. `baseProvider: 'auto'` mirrors the
 * speech service's own order: first recordable, else first not refusing, else
 * the first registered provider so its readiness explains the problem.
 */
export function resolveBase(
  providers: readonly SpeechProviderView[] | undefined,
  autoOrder: readonly unknown[] | undefined,
  selfId: string,
  baseProvider = 'auto',
): { provider?: SpeechProviderView; error?: string } {
  const candidates = others(providers, selfId)
  if (baseProvider !== 'auto') {
    const chosen = candidates.find((provider) => provider.id === baseProvider)
    if (chosen === undefined) return { error: `Official speech recognizer unavailable: ${baseProvider}` }
    return { provider: chosen }
  }
  const ordered = orderedCandidates(providers, autoOrder, selfId)
  if (ordered.length === 0) return { error: 'No official speech recognizer is available. Enable and configure Voice input first.' }
  const chosen = ordered.find((provider) => RECORDABLE.has(provider.preparation?.phase ?? ''))
    ?? ordered.find((provider) => !REFUSING.has(provider.preparation?.phase ?? ''))
    ?? ordered[0]
  return { provider: chosen }
}

/** The state the wrapper reports: exactly what its chosen recognizer reports. */
export function effectivePreparation(
  providers: readonly SpeechProviderView[] | undefined,
  autoOrder: readonly unknown[] | undefined,
  selfId: string,
  baseProvider = 'auto',
): SpeechPreparation {
  const base = resolveBase(providers, autoOrder, selfId, baseProvider)
  if (base.provider === undefined) return { phase: 'failed', message: base.error }
  return base.provider.preparation ?? { phase: 'ready' }
}

function phaseOf(state: unknown): string {
  if (state !== null && typeof state === 'object') {
    const phase = (state as { phase?: unknown }).phase
    if (typeof phase === 'string') return phase
  }
  return ''
}

/** Stable comparison for deciding whether readiness listeners must be notified. */
export function preparationKey(state: unknown): string {
  try {
    const key = JSON.stringify(state)
    return key === undefined ? phaseOf(state) : key
  } catch {
    return phaseOf(state)
  }
}

/**
 * Languages offered by the wrapper: the union of all other providers' hints.
 * `auto` is always present, as the speech registry requires.
 */
export function availableLanguages(
  providers: readonly SpeechProviderView[] | undefined,
  selfId: string,
): string[] {
  const languages = new Set<string>(['auto'])
  for (const provider of others(providers, selfId)) {
    for (const language of provider.languages ?? []) languages.add(language)
  }
  return [...languages]
}

/** Whether the current choice can begin recording without preparation. */
export function isRecordable(state: SpeechPreparation | undefined): boolean {
  return typeof state?.phase === 'string' && RECORDABLE.has(state.phase)
}
