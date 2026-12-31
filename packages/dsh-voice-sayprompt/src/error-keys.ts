/** Pure mapping from host/publish error codes to localized dictionary keys. */

import type { LearnErrorCode, ReoptimizeErrorCode } from './contexts.js'
import type { PublishError } from './publish-contract.js'

export function publishErrorKey(error: PublishError): string {
  if (error === 'session-changed') return 'publishErrorSessionChanged'
  if (error === 'send-failed') return 'publishErrorSendFailed'
  if (error === 'draft-changed') return 'publishErrorDraftChanged'
  return 'publishErrorNoSession'
}

export function reoptErrorKey(code: ReoptimizeErrorCode): string {
  switch (code) {
    case 'invalid': return 'reoptErrorInvalid'
    case 'disabled': return 'reoptErrorDisabled'
    case 'no-route': return 'reoptErrorNoRoute'
    case 'timeout': return 'reoptErrorTimeout'
    case 'model-error': return 'reoptErrorModel'
    case 'empty-output': return 'reoptErrorEmptyOutput'
    case 'too-long': return 'reoptErrorTooLong'
    case 'fidelity': return 'reoptErrorFidelity'
    case 'short': return 'reoptErrorShort'
    case 'network': return 'reoptErrorNetwork'
    default: return 'reoptErrorModel'
  }
}

export function learnErrorKey(code: LearnErrorCode): string {
  switch (code) {
    case 'invalid': return 'publishLearnFailedInvalid'
    case 'no-route': return 'publishLearnFailedNoRoute'
    case 'timeout': return 'publishLearnFailedTimeout'
    case 'model-error': return 'publishLearnFailedModel'
    case 'empty-output':
    case 'bad-output': return 'publishLearnFailedOutput'
    case 'too-long': return 'publishLearnFailedTooLong'
    case 'config-unavailable':
    case 'save-failed': return 'publishLearnFailedConfig'
    case 'no-conversation': return 'publishLearnNoConversation'
    case 'network': return 'publishLearnFailedNetwork'
    default: return 'publishLearnFailedModel'
  }
}
