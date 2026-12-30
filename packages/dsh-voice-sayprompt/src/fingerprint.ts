/**
 * Content fingerprints shared by the Host routes and the browser cache.
 * Pure functions only; no storage or network access.
 */

export const SESSION_GLOSSARY_FINGERPRINT_PREFIX = 'sg1:'
export const SAMPLE_GLOSSARY_FINGERPRINT_PREFIX = 'sf1:'

/** cyrb53-style 53-bit hash, stable across browsers and Node. */
function hashChunks(chunks: readonly string[]): string {
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  let length = 0
  for (const chunk of chunks) {
    for (let index = 0; index < chunk.length; index += 1) {
      const code = chunk.charCodeAt(index)
      h1 = Math.imul(h1 ^ code, 2654435761)
      h2 = Math.imul(h2 ^ code, 1597334677)
    }
    length += chunk.length
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  const hash = (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0')
  return `${length.toString(36)}-${hash}`
}

/** Fingerprint of the exact valid turns sent for conversation glossary analysis. */
export function fingerprintSessionMessages(
  messages: readonly { role: string; text: string }[],
): string {
  const chunks: string[] = []
  for (const message of messages) {
    chunks.push(message.role, '\u0000', message.text, '\u0001')
  }
  return SESSION_GLOSSARY_FINGERPRINT_PREFIX + hashChunks(chunks)
}

/** Fingerprint of one voice sample as sent for glossary analysis. */
export function fingerprintSample(sample: {
  raw: string
  optimized: string
  finalText?: string
}): string {
  return SAMPLE_GLOSSARY_FINGERPRINT_PREFIX
    + hashChunks([sample.raw, '\u0000', sample.optimized, '\u0000', sample.finalText ?? '', '\u0001'])
}
