/**
 * Settings page for dsh-voice-sayprompt.
 *
 * The Host exports a schemastery Config whose fields are volatile. DSH's
 * configForms service reads that schema and writes only the volatile fields
 * through the normal settings document (no hand-written profile file edits).
 */
import React from 'react'
import { createPortal } from 'react-dom'

import type { VoiceConfig } from './config.js'
import { createVoiceContextsApi, defaultVoiceContextsApi } from './context-api.js'
import type { VoiceContextsApi } from './context-api.js'
import type { ConversationContextMessage, ReoptimizeErrorCode } from './contexts.js'
import { createPublishBridge } from './publish.js'
import type {
  PublishBridge,
  PublishController,
  PublishError,
  SessionInputLike,
  SpeechRemoteLike,
} from './publish.js'

type Translate = (key: string) => string
type Dictionary = Record<string, string>

interface SettingsSnapshot {
  status: string
  value?: VoiceConfig
  writable?: boolean
  revision?: unknown
}

interface SettingsForm {
  subscribe(listener: () => void): () => void
  getSnapshot(): SettingsSnapshot
  set(field: string, next: unknown): Promise<boolean> | boolean
}

interface SettingsProps {
  t: Translate
  form: SettingsForm
}

interface LocaleService {
  register(ns: string, dictionaries: { zh: Dictionary; en: Dictionary }): () => void
  bind(ns: string): Translate
}

interface SlotOptions {
  name: string
  id: string
  order?: number
  label?: () => string
  locale?: string
  inject?: () => Record<string, unknown>
}

interface SlotsService {
  inject(name: string, callback: () => (() => void) | void): () => void
  register(options: SlotOptions, component: React.ComponentType<any>): () => void
}

interface ConfigFormsService {
  whileServed(
    names: string[],
    callback: (served: Set<string>) => () => void,
  ): () => void
  get(ns: string): SettingsForm
}

interface InjectedPublishScope {
  get(name: string): unknown
  remote?: { speech?: unknown }
  uiSession?: {
    adapter?: {
      current?: { getSnapshot(): { props?: Record<string, unknown> } }
    }
  }
  sessions?: {
    scope(sessionId: string): unknown
    binding?(sessionId: string): {
      eventSource?: {
        getSnapshot(): { entries?: unknown } | undefined
      }
    } | undefined
  }
  conversation?: { input: { for(sessionScope: unknown): SessionInputLike } }
  slots?: SlotsService
  effect(callback: () => (() => void) | void, label?: string): unknown
}

interface VoiceClientContext {
  effect(callback: () => (() => void) | void, label?: string): void
  locale: LocaleService
  configForms: ConfigFormsService
  slots: SlotsService
  inject?: (deps: string[], callback: (scope: InjectedPublishScope) => unknown) => unknown
}

interface VoicePublishDialogProps {
  t: Translate
  publish: PublishController
  contextsApi?: VoiceContextsApi
}

const NS = 'voice-prompt-optimizer-settings'
const h = React.createElement

    const ZH: Dictionary = {
      title: 'SayPrompt 设置',
      lead: '在官方语音输入完成转写后，用已配置的 DSH 模型把文字整理成更清晰的 Prompt。改动会立即生效，影响下一次口述。',
      loading: '正在读取设置…',
      unavailable: '暂时找不到这份设置。请确认插件已启用，然后重新打开设置页。',
      readOnly: '当前配置是只读的。',
      enabled: '启用 Prompt 优化',
      enabledHint: '关闭后，官方语音输入只做转写。',
      style: '优化风格',
      stylePrompt: 'Prompt：整理成清晰、可执行的请求',
      stylePolish: '轻量整理：去口头禅、补标点，不扩写',
      modelTitle: '模型',
      modelHint: 'provider 和 model 都留空时，使用当前默认 Agent 模型。',
      provider: '模型 provider',
      model: '模型 id',
      reasoningEffort: 'Reasoning effort',
      emptyUsesDefault: '留空 = 默认模型',
      emptyUsesModelDefault: '留空 = 模型默认',
      rangeTitle: '范围与超时',
      timeoutMs: '超时（毫秒）',
      timeoutHint: '1000–180000。超时后回退到原文。',
      minChars: '最短优化字数',
      minCharsHint: '短于这个长度时不调用模型。',
      maxOutputChars: '最大输出字数',
      maxOutputCharsHint: '50–30000。超过后回退到原文。',
      baseProvider: '底层识别器',
      baseProviderHint: 'auto 按官方自动顺序；也可填 deepseek-asr 或 sensevoice-local。',
      glossary: '术语表',
      glossaryHint: '每行一条：错词 => 正确写法。发送给模型前先做本地替换。',
      extraInstructions: '额外要求',
      extraInstructionsHint: '可选。例如：用简体中文，保留英文产品名。',
      promptTitle: '提示词与术语',
      globalPrompt: '全局优化 Prompt',
      globalPromptHint: '可选，最多 4000 字符。统一描述希望优化器扮演的角色、领域和风格；每次优化和结合上下文重新优化都会应用。',
      fidelityCheck: '保真校验',
      fidelityCheckHint: '数字、网址、路径或文件名从结果里消失时，改用原文。',
      saved: '已保存',
      saveFailed: '保存失败，请重试。',
      invalidNumber: '请输入范围内的整数。',
      publishWorkingTitle: '正在完成转录…',
      publishWorkingHint: '正在识别并优化语音内容，请稍候…',
      publishHide: '隐藏',
      publishReadyTitle: '转录已完成',
      publishReadyHint: '可以直接修改下面的文本；按 Enter 直接发送，Shift+Enter 换行。弹窗打开时仍可继续使用官方输入框和麦克风，再次录音会自动合并更新这里的文本。',
      publishEditLabel: '转录文本（可编辑）',
      publishConfirm: '确认发送',
      publishLater: '暂不发送',
      publishErrorNoSession: '找不到当前会话，请在输入框中手动发送。',
      publishErrorSessionChanged: '当前会话已切换，请回到原会话手动发送。',
      publishErrorSendFailed: '发送失败，请在输入框中重试。',
      publishContextsTitle: '会话上下文',
      publishContextsHint: '选择当前会话中的历史消息（例如你上一条消息或我上一条回复）作为参考，然后重新优化上面的文本；不选择不会改动。',
      publishContextsLoading: '正在读取会话消息…',
      publishContextsEmpty: '当前会话还没有可用的历史消息。',
      publishContextsFailed: '无法读取当前会话的历史消息。',
      publishContextsRetry: '重试',
      publishContextRoleUser: '你',
      publishContextRoleAssistant: '助手',
      publishReoptimizeDirect: '重新优化当前文本',
      publishReoptimize: '结合所选上下文重新优化',
      publishReoptimizing: '正在重新优化…',
      publishReoptimizeDone: '已重新优化。',
      reoptErrorInvalid: '请求无效，请重试。',
      reoptErrorDisabled: 'Prompt 优化已关闭，请在 SayPrompt 设置中启用。',
      reoptErrorNoRoute: '当前没有可用的优化模型，请检查模型设置。',
      reoptErrorTimeout: '重新优化超时，已保留当前文本。',
      reoptErrorModel: '重新优化失败，已保留当前文本。',
      reoptErrorEmptyOutput: '模型没有返回可用文本，已保留当前文本。',
      reoptErrorTooLong: '模型结果过长，已保留当前文本。',
      reoptErrorFidelity: '模型结果未通过保真校验，已保留当前文本。',
      reoptErrorShort: '文本太短，未重新优化。',
      reoptErrorNetwork: '无法连接优化服务，请稍后重试。',
    }

    const EN: Dictionary = {
      title: 'SayPrompt settings',
      lead: 'After the official Voice input transcribes, a configured DSH model turns the text into a clearer prompt. Changes apply immediately to the next recording.',
      loading: 'Loading settings…',
      unavailable: 'These settings are not available. Check that the plugin is enabled, then reopen Settings.',
      readOnly: 'This configuration is read-only.',
      enabled: 'Enable prompt optimization',
      enabledHint: 'When off, official Voice input transcribes only.',
      style: 'Optimization style',
      stylePrompt: 'Prompt: turn speech into a clear, actionable request',
      stylePolish: 'Light edit: remove fillers, add punctuation, no expansion',
      modelTitle: 'Model',
      modelHint: 'Leave both provider and model empty to use the current default Agent model.',
      provider: 'Model provider',
      model: 'Model id',
      reasoningEffort: 'Reasoning effort',
      emptyUsesDefault: 'Empty = default model',
      emptyUsesModelDefault: 'Empty = model default',
      rangeTitle: 'Limits and timeout',
      timeoutMs: 'Timeout (ms)',
      timeoutHint: '1000–180000. On timeout, the original transcript is kept.',
      minChars: 'Minimum characters to optimize',
      minCharsHint: 'Shorter transcripts do not call the model.',
      maxOutputChars: 'Maximum output characters',
      maxOutputCharsHint: '50–30000. Longer answers keep the original transcript.',
      baseProvider: 'Underlying recognizer',
      baseProviderHint: 'auto follows the official automatic order; deepseek-asr or sensevoice-local also work.',
      glossary: 'Glossary',
      glossaryHint: 'One per line: wrong => preferred. Literal replacement runs before the model.',
      extraInstructions: 'Extra instructions',
      extraInstructionsHint: 'Optional. For example: use Simplified Chinese and keep English product names.',
      promptTitle: 'Prompt and glossary',
      globalPrompt: 'Global optimization prompt',
      globalPromptHint: 'Optional, up to 4000 characters. Set the optimizer’s role, domain and style for every pass, including re-optimization with context.',
      fidelityCheck: 'Fidelity check',
      fidelityCheckHint: 'Keep the source transcript if a number, URL, path, or filename disappears.',
      saved: 'Saved',
      saveFailed: 'Save failed. Try again.',
      invalidNumber: 'Enter an integer in the allowed range.',
      publishWorkingTitle: 'Finishing transcription…',
      publishWorkingHint: 'Recognizing and optimizing your speech. This may take a moment…',
      publishHide: 'Hide',
      publishReadyTitle: 'Transcription ready',
      publishReadyHint: 'You can edit the text below. Press Enter to send, Shift+Enter for a new line. The official composer and microphone stay usable while this panel is open; recording again updates this text automatically.',
      publishEditLabel: 'Transcript (editable)',
      publishConfirm: 'Confirm & send',
      publishLater: 'Not now',
      publishErrorNoSession: 'No active session. Please send from the composer.',
      publishErrorSessionChanged: 'The active session changed. Please send from the original session.',
      publishErrorSendFailed: 'Sending failed. Please retry from the composer.',
      publishContextsTitle: 'Conversation context',
      publishContextsHint: 'Select earlier messages from this conversation (for example your last message or my previous reply) as reference, then re-optimize the text above. Nothing changes unless you choose at least one.',
      publishContextsLoading: 'Loading conversation messages…',
      publishContextsEmpty: 'No earlier messages in this conversation yet.',
      publishContextsFailed: 'Could not read messages from this conversation.',
      publishContextsRetry: 'Retry',
      publishContextRoleUser: 'You',
      publishContextRoleAssistant: 'Assistant',
      publishReoptimizeDirect: 'Re-optimize text',
      publishReoptimize: 'Re-optimize with selected context',
      publishReoptimizing: 'Re-optimizing…',
      publishReoptimizeDone: 'Re-optimized.',
      reoptErrorInvalid: 'The request was invalid. Try again.',
      reoptErrorDisabled: 'Prompt optimization is off. Enable it in SayPrompt settings.',
      reoptErrorNoRoute: 'No optimization model is available. Check the model settings.',
      reoptErrorTimeout: 'Re-optimization timed out. The current text was kept.',
      reoptErrorModel: 'Re-optimization failed. The current text was kept.',
      reoptErrorEmptyOutput: 'The model returned no usable text. The current text was kept.',
      reoptErrorTooLong: 'The model answer was too long. The current text was kept.',
      reoptErrorFidelity: 'The model answer failed the fidelity check. The current text was kept.',
      reoptErrorShort: 'The text is too short to re-optimize.',
      reoptErrorNetwork: 'Could not reach the optimization service. Try again.',
    }

    const CSS = `
.vpo-settings { color: var(--dsw-alias-label-primary); max-width: 760px; padding-bottom: 24px; font-size: 13px; line-height: 1.55; }
.vpo-settings h2 { font-size: 18px; line-height: 1.3; margin: 0 0 6px; font-weight: 600; }
.vpo-lead { color: var(--dsw-alias-label-secondary); margin: 0 0 16px; }
.vpo-card { background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; padding: 14px 16px; margin: 12px 0; }
.vpo-card h3 { font-size: 14px; margin: 0 0 4px; font-weight: 600; }
.vpo-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
@media (max-width: 620px) { .vpo-grid { grid-template-columns: 1fr; } }
.vpo-field { display: flex; flex-direction: column; gap: 5px; margin: 8px 0 12px; }
.vpo-label { font-weight: 500; }
.vpo-hint { color: var(--dsw-alias-label-secondary); font-size: 12px; }
.vpo-input, .vpo-textarea, .vpo-select { width: 100%; box-sizing: border-box; font: inherit; color: inherit; background: var(--dsw-alias-bg-base); border: 1px solid var(--dsw-alias-border-l2); border-radius: 6px; padding: 6px 8px; }
.vpo-textarea { min-height: 72px; resize: vertical; }
.vpo-check { display: flex; align-items: flex-start; gap: 8px; margin: 8px 0 12px; }
.vpo-check input { accent-color: var(--dsw-alias-brand-primary); width: 16px; height: 16px; margin: 2px 0 0; flex: none; }
.vpo-notice { border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-2); border-radius: 8px; padding: 8px 10px; margin: 8px 0; }
.vpo-settings .vpo-notice { position: sticky; top: 8px; z-index: 2; }
.vpo-ok { color: var(--dsw-alias-state-success-primary); }
.vpo-err { color: var(--dsw-alias-state-error-primary); }
.vpo-muted { color: var(--dsw-alias-state-idle-primary); }
.vpo-publish-root { position: fixed; inset: 0; z-index: 1000; pointer-events: none; }
.vpo-publish-dialog { position: absolute; top: 64px; right: 16px; z-index: 1; display: flex; flex-direction: column; gap: 12px; width: min(540px, calc(100vw - 32px)); max-height: min(52vh, calc(100vh - 88px)); overflow: hidden; box-sizing: border-box; padding: 22px 24px 16px; border-radius: var(--dsw-radius-panel, 16px); background: var(--dsw-alias-bg-layer-2, #ffffff); box-shadow: var(--dsw-elevation-prominent, 0 12px 40px rgba(0,0,0,0.24)); color: var(--dsw-alias-label-primary); font-size: 14px; line-height: 1.55; outline: none; pointer-events: auto; }
.vpo-publish-body { display: flex; flex-direction: column; gap: 12px; min-height: 0; flex: 0 1 auto; overflow-y: auto; padding-right: 2px; }
.vpo-publish-title { margin: 0; font-size: 16px; line-height: 24px; font-weight: 600; }
.vpo-publish-hint { margin: 0; color: var(--dsw-alias-label-secondary); }
.vpo-publish-progress { position: relative; height: 4px; overflow: hidden; border-radius: 999px; background: var(--dsw-alias-bg-layer-1, rgba(0,0,0,0.06)); }
.vpo-publish-progress::after { content: ''; position: absolute; top: 0; bottom: 0; left: -40%; width: 38%; border-radius: 999px; background: var(--dsw-alias-brand-primary, #2563eb); animation: vpo-publish-slide 1.1s ease-in-out infinite; }
@keyframes vpo-publish-slide { from { left: -40%; } to { left: 100%; } }
@media (prefers-reduced-motion: reduce) { .vpo-publish-progress::after { animation: none; left: 31%; } }
.vpo-publish-editor { box-sizing: border-box; width: 100%; min-height: 96px; max-height: 200px; resize: vertical; font: inherit; font-size: 14px; line-height: 1.55; color: var(--dsw-alias-label-primary); padding: 10px 12px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-base, transparent); }
.vpo-publish-editor:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary, #2563eb); outline-offset: 1px; border-color: var(--dsw-alias-brand-primary, #2563eb); }
.vpo-publish-error { margin: 0; color: var(--dsw-alias-state-error-primary); font-size: 13px; }
.vpo-publish-success { margin: 0; color: var(--dsw-alias-state-success-primary); font-size: 13px; }
.vpo-publish-contexts { display: flex; flex-direction: column; gap: 6px; }
.vpo-publish-contexts-head { display: flex; flex-direction: column; gap: 2px; }
.vpo-publish-contexts-head .vpo-label { font-size: 12px; font-weight: 500; }
.vpo-publish-contexts-head .vpo-hint { font-size: 12px; line-height: 1.4; }
.vpo-publish-context-list { display: flex; flex-direction: column; gap: 4px; max-height: 88px; overflow: auto; padding: 6px 8px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-base, transparent); }
.vpo-context-option { display: flex; align-items: flex-start; gap: 8px; cursor: pointer; font-size: 13px; line-height: 1.45; }
.vpo-context-option input { accent-color: var(--dsw-alias-brand-primary, #2563eb); width: 16px; height: 16px; margin: 1px 0 0; flex: none; }
.vpo-context-option input:disabled { cursor: not-allowed; }
.vpo-context-text { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.vpo-context-title { font-weight: 500; line-height: 1.35; }
.vpo-context-preview { color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.35; overflow-wrap: anywhere; }
.vpo-publish-context-error { display: flex; align-items: center; gap: 8px; }
.vpo-publish-context-actions { display: flex; justify-content: flex-start; }
.vpo-publish-text-actions { display: flex; justify-content: flex-start; }
.vpo-publish-actions { display: flex; flex: none; justify-content: flex-end; gap: 8px; padding-top: 10px; border-top: 1px solid var(--dsw-alias-border-l1); background: inherit; }
.vpo-publish-btn { font: inherit; font-size: 13px; line-height: 20px; padding: 6px 14px; border-radius: 8px; cursor: pointer; border: 1px solid var(--dsw-alias-border-l2); background: transparent; color: var(--dsw-alias-label-primary); }
.vpo-publish-btn:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(0,0,0,0.06)); }
.vpo-publish-btn-primary { border-color: var(--dsw-alias-brand-primary, #2563eb); background: var(--dsw-alias-brand-primary, #2563eb); color: #ffffff; }
.vpo-publish-btn-primary:hover { background: var(--dsw-alias-brand-primary, #2563eb); filter: brightness(0.95); }
.vpo-publish-btn:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary, #2563eb); outline-offset: 2px; }
.vpo-publish-btn:disabled { cursor: not-allowed; opacity: 0.45; filter: none; }
`

    function Settings(props: SettingsProps): React.ReactElement {
      const { t, form } = props
      const subscribe = React.useCallback((listener: () => void) => form.subscribe(listener), [form])
      const read = React.useCallback(() => form.getSnapshot(), [form])
      const snap = React.useSyncExternalStore(subscribe, read, read)
      const [notice, setNotice] = React.useState<{ ok: boolean; text: string } | null>(null)
      const [busy, setBusy] = React.useState(false)

      const style = h('style', { dangerouslySetInnerHTML: { __html: CSS } })

      if (snap.status === 'loading') {
        return h('div', { className: 'vpo-settings' }, style, h('p', { className: 'vpo-lead' }, t('loading')))
      }
      const value = snap.value
      if (snap.status !== 'ready' || value === undefined) {
        return h('div', { className: 'vpo-settings' }, style, h('h2', null, t('title')), h('p', { className: 'vpo-lead' }, t('unavailable')))
      }

      const disabled = busy || !snap.writable
      const rev = String(snap.revision ?? '')
      const key = (field: keyof VoiceConfig) => field + ':' + rev

      const commit = async (field: keyof VoiceConfig, next: unknown): Promise<void> => {
        if (busy) return
        if (JSON.stringify(value[field]) === JSON.stringify(next)) return
        setBusy(true)
        setNotice(null)
        try {
          const ok = await form.set(field, next)
          setNotice({ ok, text: t(ok ? 'saved' : 'saveFailed') })
        } catch (_error) {
          setNotice({ ok: false, text: t('saveFailed') })
        } finally {
          setBusy(false)
        }
      }

      const commitNumber = (field: keyof VoiceConfig, raw: string, min: number, max: number): void => {
        const number = Number(String(raw).trim())
        if (String(raw).trim() === '' || !Number.isInteger(number) || number < min || number > max) {
          setNotice({ ok: false, text: t('invalidNumber') })
          return
        }
        void commit(field, number)
      }

      const enterBlur = (event: React.KeyboardEvent<HTMLElement>): void => {
        if (event.key === 'Enter') event.currentTarget.blur()
      }

      const field = (
        label: React.ReactNode,
        input: React.ReactNode,
        hint?: React.ReactNode,
        wide?: boolean,
      ): React.ReactElement =>
        h('label', { className: 'vpo-field', style: wide ? { gridColumn: '1 / -1' } : undefined },
          h('span', { className: 'vpo-label' }, label),
          input,
          hint ? h('span', { className: 'vpo-hint' }, hint) : null)

      const textInput = (fieldName: keyof VoiceConfig, placeholder: string): React.ReactElement =>
        h('input', {
          className: 'vpo-input', type: 'text', key: key(fieldName), defaultValue: String(value[fieldName] ?? ''),
          placeholder: placeholder ?? '', disabled, onBlur: event => { void commit(fieldName, event.currentTarget.value.trim()) }, onKeyDown: enterBlur,
        })

      return h('div', { className: 'vpo-settings' },
        style,
        h('h2', null, t('title')),
        h('p', { className: 'vpo-lead' }, t('lead')),
        notice ? h('div', { className: 'vpo-notice ' + (notice.ok ? 'vpo-ok' : 'vpo-err'), role: 'status' }, notice.text) : null,
        !snap.writable ? h('p', { className: 'vpo-lead vpo-err' }, t('readOnly')) : null,

        h('section', { className: 'vpo-card' },
          h('h3', null, t('style')),
          h('div', { className: 'vpo-check' },
            h('input', {
              id: 'vpo-enabled', type: 'checkbox', checked: value.enabled !== false, disabled,
              onChange: event => { void commit('enabled', event.target.checked) },
            }),
            h('div', null,
              h('label', { htmlFor: 'vpo-enabled', className: 'vpo-label' }, t('enabled')),
              h('div', { className: 'vpo-hint' }, t('enabledHint'))
            )
          ),
          field(t('style'), h('select', {
            className: 'vpo-select', value: value.style === 'polish' ? 'polish' : 'prompt', disabled,
            onChange: event => { void commit('style', (event.target as HTMLSelectElement).value) },
          },
            h('option', { value: 'prompt' }, t('stylePrompt')),
            h('option', { value: 'polish' }, t('stylePolish'))
          )),
          h('div', { className: 'vpo-check' },
            h('input', {
              id: 'vpo-fidelity', type: 'checkbox', checked: value.fidelityCheck !== false, disabled,
              onChange: event => { void commit('fidelityCheck', event.target.checked) },
            }),
            h('div', null,
              h('label', { htmlFor: 'vpo-fidelity', className: 'vpo-label' }, t('fidelityCheck')),
              h('div', { className: 'vpo-hint' }, t('fidelityCheckHint'))
            )
          )
        ),

        h('section', { className: 'vpo-card' },
          h('h3', null, t('modelTitle')),
          h('p', { className: 'vpo-hint' }, t('modelHint')),
          h('div', { className: 'vpo-grid' },
            field(t('provider'), textInput('provider', t('emptyUsesDefault'))),
            field(t('model'), textInput('model', t('emptyUsesDefault'))),
            field(t('reasoningEffort'), textInput('reasoningEffort', t('emptyUsesModelDefault'))),
            field(t('baseProvider'), textInput('baseProvider', 'auto'), t('baseProviderHint'))
          )
        ),

        h('section', { className: 'vpo-card' },
          h('h3', null, t('rangeTitle')),
          h('div', { className: 'vpo-grid' },
            field(t('timeoutMs'),
              h('input', {
                className: 'vpo-input', type: 'number', min: '1000', max: '180000', key: key('timeoutMs'),
                defaultValue: String(value.timeoutMs ?? 20000), disabled,
                onBlur: event => commitNumber('timeoutMs', event.currentTarget.value, 1000, 180000), onKeyDown: enterBlur,
              }), t('timeoutHint')),
            field(t('minChars'),
              h('input', {
                className: 'vpo-input', type: 'number', min: '0', max: '200', key: key('minChars'),
                defaultValue: String(value.minChars ?? 4), disabled,
                onBlur: event => commitNumber('minChars', event.currentTarget.value, 0, 200), onKeyDown: enterBlur,
              }), t('minCharsHint')),
            field(t('maxOutputChars'),
              h('input', {
                className: 'vpo-input', type: 'number', min: '50', max: '30000', key: key('maxOutputChars'),
                defaultValue: String(value.maxOutputChars ?? 8000), disabled,
                onBlur: event => commitNumber('maxOutputChars', event.currentTarget.value, 50, 30000), onKeyDown: enterBlur,
              }), t('maxOutputCharsHint'))
          )
        ),

        h('section', { className: 'vpo-card' },
          h('h3', null, t('promptTitle')),
          field(t('globalPrompt'),
            h('textarea', {
              id: 'vpo-global-prompt',
              className: 'vpo-textarea', key: key('globalPrompt'), defaultValue: value.globalPrompt ?? '', disabled,
              rows: 4,
              onBlur: event => { void commit('globalPrompt', (event.currentTarget as HTMLTextAreaElement).value) },
            }), t('globalPromptHint'), true),
          field(t('extraInstructions'),
            h('textarea', {
              id: 'vpo-extra-instructions',
              className: 'vpo-textarea', key: key('extraInstructions'), defaultValue: value.extraInstructions ?? '', disabled,
              onBlur: event => { void commit('extraInstructions', (event.currentTarget as HTMLTextAreaElement).value) },
            }), t('extraInstructionsHint'), true),
          field(t('glossary'),
            h('textarea', {
              id: 'vpo-glossary',
              className: 'vpo-textarea', key: key('glossary'), defaultValue: value.glossary ?? '', disabled,
              onBlur: event => { void commit('glossary', (event.currentTarget as HTMLTextAreaElement).value) },
            }), t('glossaryHint'), true)
        )
      )
    }

    function publishErrorKey(error: PublishError): string {
      if (error === 'session-changed') return 'publishErrorSessionChanged'
      if (error === 'send-failed') return 'publishErrorSendFailed'
      return 'publishErrorNoSession'
    }

    function reoptErrorKey(code: ReoptimizeErrorCode): string {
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

    function contextPreview(content: string): string {
      const compact = content.replace(/\s+/g, ' ').trim()
      return compact.length > 120 ? `${compact.slice(0, 117)}…` : compact
    }

    function VoicePublishDialog(props: VoicePublishDialogProps): React.ReactElement | null {
      const { t, publish } = props
      const api = props.contextsApi ?? defaultVoiceContextsApi
      const state = React.useSyncExternalStore(publish.subscribe, publish.getSnapshot, publish.getSnapshot)
      const visible = state.phase !== 'idle' && !state.hidden
      const dialogRef = React.useRef<HTMLDivElement | null>(null)
      const editorRef = React.useRef<HTMLTextAreaElement | null>(null)
      const [editedText, setEditedText] = React.useState('')
      const [contextMessages, setContextMessages] = React.useState<ConversationContextMessage[]>([])
      const [contextsStatus, setContextsStatus] = React.useState<'idle' | 'loading' | 'ready' | 'error'>('idle')
      const [contextsReload, setContextsReload] = React.useState(0)
      const [selectedContexts, setSelectedContexts] = React.useState<Set<string>>(() => new Set())
      const [reoptMode, setReoptMode] = React.useState<'direct' | 'context' | null>(null)
      const [reoptNotice, setReoptNotice] = React.useState<{ ok: boolean; key: string } | null>(null)
      const [panelLayout, setPanelLayout] = React.useState<{ top: number; bottom: number; maxHeight: number } | null>(null)
      const reoptAbortRef = React.useRef<AbortController | null>(null)
      const reoptimizing = reoptMode !== null

      React.useEffect(() => {
        if (state.phase !== 'ready') return
        setEditedText(state.text ?? '')
        setSelectedContexts(new Set())
        setReoptNotice(null)
      }, [state.phase, state.text])

      React.useEffect(() => {
        if (!visible || state.phase !== 'ready') return undefined
        const controller = new AbortController()
        setContextsStatus('loading')
        void api.list(state.sessionId, controller.signal).then((result) => {
          if (controller.signal.aborted) return
          if (result.ok) {
            setContextMessages(result.messages)
            setSelectedContexts((previous) => {
              const available = new Set(result.messages.map(message => message.id))
              return new Set([...previous].filter(id => available.has(id)))
            })
            setContextsStatus('ready')
          } else {
            setContextMessages([])
            setContextsStatus('error')
          }
        })
        return () => controller.abort()
      }, [visible, state.phase, state.sessionId, api, contextsReload])

      React.useEffect(() => {
        if (visible && state.phase === 'ready') return
        reoptAbortRef.current?.abort()
        reoptAbortRef.current = null
        setReoptMode(null)
      }, [visible, state.phase])

      React.useEffect(() => () => { reoptAbortRef.current?.abort() }, [])

      React.useEffect(() => {
        if (!visible) return undefined
        type Layout = { top: number; bottom: number; maxHeight: number }
        const apply = (next: Layout | null): void => {
          setPanelLayout((previous) => {
            if (previous === null && next === null) return previous
            if (previous !== null && next !== null
              && previous.top === next.top
              && previous.bottom === next.bottom
              && previous.maxHeight === next.maxHeight) return previous
            return next
          })
        }
        const isUsableCard = (card: HTMLElement): boolean => {
          const rect = card.getBoundingClientRect()
          return rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.top < window.innerHeight
        }
        const findComposerCard = (): HTMLElement | null => {
          const cards = Array.from(document.querySelectorAll<HTMLElement>('[data-composer-card]'))
          if (state.sessionId !== undefined) {
            const exact = cards.find(card => card.getAttribute('data-composer-session') === state.sessionId && isUsableCard(card))
            if (exact !== undefined) return exact
          }
          return cards.find(isUsableCard) ?? null
        }
        let observedTarget: Element | null = null
        let resizeObserver: ResizeObserver | undefined
        const measure = (): void => {
          const card = findComposerCard()
          const target = card?.parentElement ?? card
          if (target !== observedTarget) {
            resizeObserver?.disconnect()
            resizeObserver = undefined
            observedTarget = target
            if (target !== null && typeof ResizeObserver !== 'undefined') {
              resizeObserver = new ResizeObserver(() => measure())
              resizeObserver.observe(target)
            }
          }
          if (card === null) {
            apply(null)
            return
          }
          const rect = card.getBoundingClientRect()
          const viewportHeight = window.innerHeight
          const gap = 12
          const top = rect.top - gap - 64 < 220 ? 16 : 64
          const available = Math.max(0, Math.round(rect.top - gap - top))
          const bottom = Math.max(0, Math.round(viewportHeight - rect.top + gap))
          apply({ top, bottom, maxHeight: available })
        }
        measure()
        window.addEventListener('resize', measure)
        window.visualViewport?.addEventListener('resize', measure)
        return () => {
          resizeObserver?.disconnect()
          window.removeEventListener('resize', measure)
          window.visualViewport?.removeEventListener('resize', measure)
        }
      }, [visible, state.sessionId])

      React.useEffect(() => {
        if (!visible) return undefined
        const onKeyDown = (event: KeyboardEvent): void => {
          if (event.key !== 'Escape') return
          const dialog = dialogRef.current
          const target = event.target
          if (dialog === null || !(target instanceof Node) || !dialog.contains(target)) return
          event.preventDefault()
          event.stopPropagation()
          publish.dismiss(state.phase === 'ready' ? editedText : undefined)
        }
        document.addEventListener('keydown', onKeyDown, true)
        return () => document.removeEventListener('keydown', onKeyDown, true)
      }, [visible, publish, state.phase, editedText])

      React.useEffect(() => {
        if (!visible || state.phase !== 'ready') return undefined
        return publish.subscribeDraft((draft) => {
          if (draft === undefined) return
          if (draft === '') {
            publish.dismiss()
            return
          }
          if (document.activeElement === editorRef.current) return
          if (state.fullDraft !== true && draft !== state.text) return
          setEditedText(draft)
          setReoptNotice(null)
        })
      }, [visible, state.phase, state.sessionId, state.fullDraft, state.text, publish])

      React.useEffect(() => {
        if (!visible) return undefined
        const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
        return () => {
          if (!previous || !previous.isConnected) return
          const active = document.activeElement
          if (active === null || active === document.body
            || (active instanceof Node && dialogRef.current?.contains(active) === true)) {
            previous.focus()
          }
        }
      }, [visible])

      React.useEffect(() => {
        if (!visible || state.phase !== 'ready') return
        editorRef.current?.focus()
      }, [visible, state.phase])

      if (!visible) return null

      const title = state.phase === 'ready' ? t('publishReadyTitle') : t('publishWorkingTitle')
      const errorKey = state.error === undefined ? null : publishErrorKey(state.error)
      const canConfirm = editedText.trim() !== ''
      const selectedMessages = contextMessages
        .filter(message => selectedContexts.has(message.id))
        .sort((left, right) => left.seq - right.seq)
      const canReoptimizeDirect = canConfirm && !reoptimizing
      const canReoptimize = contextsStatus === 'ready'
        && selectedMessages.length > 0
        && canConfirm
        && !reoptimizing
      const runReoptimize = (mode: 'direct' | 'context'): void => {
        if (!canConfirm || reoptimizing) return
        const messages = mode === 'context'
          ? selectedMessages.map(message => ({ role: message.role, text: message.text }))
          : []
        if (mode === 'context' && messages.length === 0) return
        reoptAbortRef.current?.abort()
        const controller = new AbortController()
        reoptAbortRef.current = controller
        setReoptMode(mode)
        setReoptNotice(null)
        void api.reoptimize({ text: editedText, messages }, controller.signal)
          .then((result) => {
            if (controller.signal.aborted || reoptAbortRef.current !== controller) return
            if (result.ok) {
              setEditedText(result.text)
              setReoptNotice({ ok: true, key: 'publishReoptimizeDone' })
            } else {
              setReoptNotice({ ok: false, key: reoptErrorKey(result.code) })
            }
          })
          .catch(() => {
            if (controller.signal.aborted || reoptAbortRef.current !== controller) return
            setReoptNotice({ ok: false, key: 'reoptErrorNetwork' })
          })
          .finally(() => {
            if (reoptAbortRef.current !== controller) return
            reoptAbortRef.current = null
            setReoptMode(null)
          })
      }
      const onDialogKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
        if (event.key === 'Enter' && state.phase === 'ready' && !event.shiftKey
          && !event.nativeEvent.isComposing && !event.altKey) {
          const target = event.target as HTMLElement | null
          const interactive = target !== null && (
            target.tagName === 'TEXTAREA'
            || target.tagName === 'INPUT'
            || target.tagName === 'BUTTON'
            || target.isContentEditable
          )
          if (!interactive) {
            event.preventDefault()
            if (!event.repeat && canConfirm && !reoptimizing) publish.confirm(editedText)
            return
          }
        }
      }

      let contextsNode: React.ReactNode
      if (contextsStatus === 'loading' || contextsStatus === 'idle') {
        contextsNode = h('p', { className: 'vpo-publish-hint' }, t('publishContextsLoading'))
      } else if (contextsStatus === 'error') {
        contextsNode = h('div', { className: 'vpo-publish-context-error' },
          h('span', { className: 'vpo-publish-error' }, t('publishContextsFailed')),
          h('button', {
            type: 'button',
            className: 'vpo-publish-btn',
            onClick: () => setContextsReload(value => value + 1),
          }, t('publishContextsRetry')),
        )
      } else if (contextMessages.length === 0) {
        contextsNode = h('p', { className: 'vpo-publish-hint' }, t('publishContextsEmpty'))
      } else {
        contextsNode = h('div', {
          className: 'vpo-publish-context-list',
          role: 'group',
          'aria-label': t('publishContextsTitle'),
        }, [...contextMessages].reverse().map(message => h('label', { className: 'vpo-context-option', key: message.id },
          h('input', {
            type: 'checkbox',
            checked: selectedContexts.has(message.id),
            disabled: reoptimizing,
            onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
              const checked = event.currentTarget.checked
              setSelectedContexts((previous) => {
                const next = new Set(previous)
                if (checked) next.add(message.id)
                else next.delete(message.id)
                return next
              })
              setReoptNotice(null)
            },
          }),
          h('span', { className: 'vpo-context-text' },
            h('span', { className: 'vpo-context-title' }, t(message.role === 'user' ? 'publishContextRoleUser' : 'publishContextRoleAssistant')),
            h('span', { className: 'vpo-context-preview' }, contextPreview(message.text)),
          ),
        )))
      }

      return createPortal(
        h('div', { className: 'vpo-publish-root', role: 'presentation' },
          h('div', {
            ref: dialogRef,
            className: 'vpo-publish-dialog',
            role: 'dialog',
            'aria-label': title,
            tabIndex: -1,
            style: panelLayout === null
              ? undefined
              : { top: 'auto', bottom: `${panelLayout.bottom}px`, maxHeight: `${panelLayout.maxHeight}px` },
            onKeyDown: onDialogKeyDown,
          },
            h('style', { dangerouslySetInnerHTML: { __html: CSS } }),
            h('h2', { className: 'vpo-publish-title' }, title),
            h('div', { className: 'vpo-publish-body' },
              state.phase === 'ready'
                ? h(React.Fragment, null,
                  h('p', { className: 'vpo-publish-hint' }, t('publishReadyHint')),
                  h('textarea', {
                    ref: editorRef,
                    className: 'vpo-publish-editor',
                    'aria-label': t('publishEditLabel'),
                    value: editedText,
                    rows: 5,
                    disabled: reoptimizing,
                    onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => {
                      setEditedText(event.currentTarget.value)
                      setReoptNotice(null)
                    },
                    onBlur: (event: React.FocusEvent<HTMLTextAreaElement>) => {
                      publish.syncDraft(event.currentTarget.value)
                    },
                    onKeyDown: (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
                      if (event.key !== 'Enter') return
                      if (event.nativeEvent.isComposing || event.keyCode === 229) return
                      if (event.shiftKey) return
                      if (event.altKey || (event.ctrlKey && event.metaKey)) {
                        event.preventDefault()
                        return
                      }
                      event.preventDefault()
                      if (event.repeat) return
                      if (canConfirm && !reoptimizing) publish.confirm(editedText)
                    },
                  }),
                  errorKey ? h('p', { className: 'vpo-publish-error', role: 'alert' }, t(errorKey)) : null,
                  h('div', { className: 'vpo-publish-text-actions' },
                    h('button', {
                      type: 'button',
                      className: 'vpo-publish-btn',
                      disabled: !canReoptimizeDirect,
                      onClick: () => runReoptimize('direct'),
                    }, t(reoptMode === 'direct' ? 'publishReoptimizing' : 'publishReoptimizeDirect')),
                  ),
                  reoptimizing
                    ? h('div', {
                      className: 'vpo-publish-progress',
                      role: 'progressbar',
                      'aria-label': t('publishReoptimizing'),
                    })
                    : null,
                  reoptNotice
                    ? h('p', {
                      className: reoptNotice.ok ? 'vpo-publish-success' : 'vpo-publish-error',
                      role: reoptNotice.ok ? 'status' : 'alert',
                    }, t(reoptNotice.key))
                    : null,
                  h('div', { className: 'vpo-publish-contexts' },
                    h('div', { className: 'vpo-publish-contexts-head' },
                      h('span', { className: 'vpo-label' }, t('publishContextsTitle')),
                      h('span', { className: 'vpo-hint' }, t('publishContextsHint')),
                    ),
                    contextsNode,
                    contextsStatus === 'ready' && contextMessages.length > 0
                      ? h('div', { className: 'vpo-publish-context-actions' },
                        h('button', {
                          type: 'button',
                          className: 'vpo-publish-btn',
                          disabled: !canReoptimize,
                          onClick: () => runReoptimize('context'),
                        }, t(reoptMode === 'context' ? 'publishReoptimizing' : 'publishReoptimize')),
                      )
                      : null,
                  ),
                )
                : h(React.Fragment, null,
                  h('p', { className: 'vpo-publish-hint' }, t('publishWorkingHint')),
                  h('div', {
                    className: 'vpo-publish-progress',
                    role: 'progressbar',
                    'aria-label': t('publishWorkingTitle'),
                  }),
                ),
            ),
            h('div', { className: 'vpo-publish-actions' },
              state.phase === 'ready'
                ? h(React.Fragment, null,
                  h('button', {
                    type: 'button',
                    className: 'vpo-publish-btn',
                    onClick: () => publish.dismiss(editedText),
                  }, t('publishLater')),
                  h('button', {
                    type: 'button',
                    className: 'vpo-publish-btn vpo-publish-btn-primary',
                    disabled: !canConfirm || reoptimizing,
                    onClick: () => publish.confirm(editedText),
                  }, t('publishConfirm')),
                )
                : h('button', {
                  type: 'button',
                  className: 'vpo-publish-btn',
                  onClick: () => publish.dismiss(),
                }, t('publishHide')),
            ),
          ),
        ),
        document.body,
      )
    }

    export const inject = ['slots', 'locale', 'configForms']

    export function apply(ctx: VoiceClientContext): void {
        ctx.effect(() => ctx.locale.register(NS, { zh: ZH, en: EN }), 'voice-prompt-optimizer: settings dictionary')
        const t = ctx.locale.bind(NS)
        const names = ['voice-prompt-optimizer', 'include:voice-prompt-optimizer']
        ctx.effect(() => ctx.configForms.whileServed(names, served => {
          const ns = names.find(name => served.has(name))
          if (ns === undefined) return () => {}
          const form = ctx.configForms.get(ns)
          return ctx.slots.inject('settings.section', () => ctx.slots.register({
            name: 'settings.section',
            id: 'voice-prompt-optimizer',
            order: 60,
            label: () => t('title'),
            locale: NS,
            inject: () => ({ form }),
          }, Settings))
        }), 'voice-prompt-optimizer: settings page')
        if (typeof ctx.inject === 'function') {
          ctx.inject(['remote:speech', 'sessions', 'conversation', 'uiSession', 'slots'], (scope) => {
            const get = (name: string): unknown => {
              try { return scope.get(name) } catch { return undefined }
            }
            const speech = (get('remote:speech') ?? scope.remote?.speech) as SpeechRemoteLike | undefined
            const { sessions, conversation, slots } = scope
            if (!speech || typeof speech.transcribe !== 'function' || !sessions || !conversation || !slots) return
            const currentSessionId = (): string | undefined => {
              try {
                const binding = scope.uiSession?.adapter?.current?.getSnapshot?.()
                const id = binding?.props?.sessionId
                return typeof id === 'string' ? id : undefined
              } catch {
                return undefined
              }
            }
            const contextsApi = createVoiceContextsApi({ sessions, currentSessionId })
            const shouldTrack = async (request: unknown): Promise<boolean> => {
              const status = await contextsApi.status()
              if (status === undefined) return true
              if (!status.enabled) return false
              if (request !== null && typeof request === 'object') {
                const providerId = (request as { providerId?: unknown }).providerId
                if (typeof providerId === 'string' && providerId !== status.providerId) return false
              }
              return true
            }
            let bridge: PublishBridge
            try {
              bridge = createPublishBridge({
                speech,
                sessions,
                conversation,
                currentSessionId,
                shouldTrack,
              })
            } catch (error) {
              console.warn('[voice-prompt-optimizer] publish bridge unavailable:', error)
              return
            }
            scope.effect(() => () => bridge.dispose(), 'voice-prompt-optimizer: publish bridge')
            slots.inject('shell.overlay', () => slots.register({
              name: 'shell.overlay',
              id: 'voice-prompt-optimizer-publish',
              order: 80,
              locale: NS,
              inject: () => ({ publish: bridge.controller, contextsApi }),
            }, VoicePublishDialog))
          })
        }
    }
