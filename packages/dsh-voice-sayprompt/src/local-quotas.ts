/**
 * Fixed localStorage quotas for this plugin, measured as serialized JSON
 * string length (UTF-16 code units). The per-key quotas add up to the total
 * budget, so one store can never starve another on the same origin.
 */

export const MAX_SAMPLE_STORAGE_CHARS = 800_000
export const MAX_SESSION_PROFILE_STORAGE_CHARS = 400_000
export const MAX_SESSION_GLOSSARY_CACHE_CHARS = 200_000
export const MAX_SAMPLE_GLOSSARY_CACHE_CHARS = 100_000
export const MAX_DEBUG_LOG_STORAGE_CHARS = 100_000

export const MAX_SESSION_PROFILE_SUMMARY_CHARS = 600

export const LOCAL_STORAGE_TOTAL_CHARS =
  MAX_SAMPLE_STORAGE_CHARS
  + MAX_SESSION_PROFILE_STORAGE_CHARS
  + MAX_SESSION_GLOSSARY_CACHE_CHARS
  + MAX_SAMPLE_GLOSSARY_CACHE_CHARS
  + MAX_DEBUG_LOG_STORAGE_CHARS
