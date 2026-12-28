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
  sessions?: { scope(sessionId: string): unknown }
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
      fidelityCheck: '保真校验',
      fidelityCheckHint: '数字、网址、路径或文件名从结果里消失时，改用原文。',
      saved: '已保存',
      saveFailed: '保存失败，请重试。',
      invalidNumber: '请输入范围内的整数。',
      publishWorkingTitle: '正在完成转录…',
      publishWorkingHint: '正在识别并优化语音内容，请稍候…',
      publishHide: '隐藏',
      publishReadyTitle: '转录已完成',
      publishReadyHint: '可以直接修改下面的文本，确认后会发送编辑后的内容。',
      publishEditLabel: '转录文本（可编辑）',
      publishConfirm: '确认发送',
      publishLater: '暂不发送',
      publishErrorNoSession: '找不到当前会话，请在输入框中手动发送。',
      publishErrorSessionChanged: '当前会话已切换，请回到原会话手动发送。',
      publishErrorSendFailed: '发送失败，请在输入框中重试。',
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
      fidelityCheck: 'Fidelity check',
      fidelityCheckHint: 'Keep the source transcript if a number, URL, path, or filename disappears.',
      saved: 'Saved',
      saveFailed: 'Save failed. Try again.',
      invalidNumber: 'Enter an integer in the allowed range.',
      publishWorkingTitle: 'Finishing transcription…',
      publishWorkingHint: 'Recognizing and optimizing your speech. This may take a moment…',
      publishHide: 'Hide',
      publishReadyTitle: 'Transcription ready',
      publishReadyHint: 'You can edit the text below before confirming. The edited text will be sent.',
      publishEditLabel: 'Transcript (editable)',
      publishConfirm: 'Confirm & send',
      publishLater: 'Not now',
      publishErrorNoSession: 'No active session. Please send from the composer.',
      publishErrorSessionChanged: 'The active session changed. Please send from the original session.',
      publishErrorSendFailed: 'Sending failed. Please retry from the composer.',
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
.vpo-ok { color: var(--dsw-alias-state-success-primary); }
.vpo-err { color: var(--dsw-alias-state-error-primary); }
.vpo-muted { color: var(--dsw-alias-state-idle-primary); }
.vpo-publish-root { position: fixed; inset: 0; z-index: 1000; display: flex; align-items: center; justify-content: center; padding: 24px; }
.vpo-publish-mask { position: absolute; inset: 0; background: var(--dsw-alias-bg-mask-1, rgba(0,0,0,0.42)); backdrop-filter: var(--dsw-mask-blur, blur(4px)); }
.vpo-publish-dialog { position: relative; z-index: 1; display: flex; flex-direction: column; gap: 14px; width: min(460px, 100%); box-sizing: border-box; padding: 22px 24px 20px; border-radius: var(--dsw-radius-panel, 16px); background: var(--dsw-alias-bg-layer-2, #ffffff); box-shadow: var(--dsw-elevation-prominent, 0 12px 40px rgba(0,0,0,0.24)); color: var(--dsw-alias-label-primary); font-size: 14px; line-height: 1.55; outline: none; }
.vpo-publish-title { margin: 0; font-size: 16px; line-height: 24px; font-weight: 600; }
.vpo-publish-hint { margin: 0; color: var(--dsw-alias-label-secondary); }
.vpo-publish-progress { position: relative; height: 4px; overflow: hidden; border-radius: 999px; background: var(--dsw-alias-bg-layer-1, rgba(0,0,0,0.06)); }
.vpo-publish-progress::after { content: ''; position: absolute; top: 0; bottom: 0; left: -40%; width: 38%; border-radius: 999px; background: var(--dsw-alias-brand-primary, #2563eb); animation: vpo-publish-slide 1.1s ease-in-out infinite; }
@keyframes vpo-publish-slide { from { left: -40%; } to { left: 100%; } }
@media (prefers-reduced-motion: reduce) { .vpo-publish-progress::after { animation: none; left: 31%; } }
.vpo-publish-editor { box-sizing: border-box; width: 100%; min-height: 120px; max-height: 260px; resize: vertical; font: inherit; font-size: 14px; line-height: 1.55; color: var(--dsw-alias-label-primary); padding: 10px 12px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-base, transparent); }
.vpo-publish-editor:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary, #2563eb); outline-offset: 1px; border-color: var(--dsw-alias-brand-primary, #2563eb); }
.vpo-publish-error { margin: 0; color: var(--dsw-alias-state-error-primary); font-size: 13px; }
.vpo-publish-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 2px; }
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
          field(t('glossary'),
            h('textarea', {
              className: 'vpo-textarea', key: key('glossary'), defaultValue: value.glossary ?? '', disabled,
              onBlur: event => { void commit('glossary', (event.currentTarget as HTMLTextAreaElement).value) },
            }), t('glossaryHint'), true),
          field(t('extraInstructions'),
            h('textarea', {
              className: 'vpo-textarea', key: key('extraInstructions'), defaultValue: value.extraInstructions ?? '', disabled,
              onBlur: event => { void commit('extraInstructions', (event.currentTarget as HTMLTextAreaElement).value) },
            }), t('extraInstructionsHint'), true)
        )
      )
    }

    function publishErrorKey(error: PublishError): string {
      if (error === 'session-changed') return 'publishErrorSessionChanged'
      if (error === 'send-failed') return 'publishErrorSendFailed'
      return 'publishErrorNoSession'
    }

    function VoicePublishDialog(props: VoicePublishDialogProps): React.ReactElement | null {
      const { t, publish } = props
      const state = React.useSyncExternalStore(publish.subscribe, publish.getSnapshot, publish.getSnapshot)
      const visible = state.phase !== 'idle' && !state.hidden
      const dialogRef = React.useRef<HTMLDivElement | null>(null)
      const confirmRef = React.useRef<HTMLButtonElement | null>(null)
      const editorRef = React.useRef<HTMLTextAreaElement | null>(null)
      const [editedText, setEditedText] = React.useState('')

      React.useEffect(() => {
        if (state.phase !== 'ready') return
        setEditedText(state.text ?? '')
      }, [state.phase, state.text])

      React.useEffect(() => {
        if (!visible) return undefined
        const onKeyDown = (event: KeyboardEvent): void => {
          if (event.key !== 'Escape') return
          event.preventDefault()
          event.stopPropagation()
          publish.dismiss()
        }
        document.addEventListener('keydown', onKeyDown, true)
        return () => document.removeEventListener('keydown', onKeyDown, true)
      }, [visible, publish])

      React.useEffect(() => {
        if (!visible) return undefined
        const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
        return () => {
          if (previous && previous.isConnected) previous.focus()
        }
      }, [visible])

      React.useEffect(() => {
        if (!visible) return
        if (state.phase === 'ready') editorRef.current?.focus()
        else dialogRef.current?.focus()
      }, [visible, state.phase])

      if (!visible) return null

      const title = state.phase === 'ready' ? t('publishReadyTitle') : t('publishWorkingTitle')
      const errorKey = state.error === undefined ? null : publishErrorKey(state.error)
      const canConfirm = editedText.trim() !== ''
      const onDialogKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
        if (event.key !== 'Tab') return
        const focusable = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button:not([disabled]), textarea:not([disabled])'))
        if (focusable.length === 0) {
          event.preventDefault()
          return
        }
        const first = focusable[0]
        const last = focusable[focusable.length - 1]
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault()
          last.focus()
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault()
          first.focus()
        }
      }

      return createPortal(
        h('div', { className: 'vpo-publish-root', role: 'presentation' },
          h('div', { className: 'vpo-publish-mask', 'aria-hidden': true }),
          h('div', {
            ref: dialogRef,
            className: 'vpo-publish-dialog',
            role: 'dialog',
            'aria-modal': 'true',
            'aria-label': title,
            tabIndex: -1,
            onKeyDown: onDialogKeyDown,
          },
            h('style', { dangerouslySetInnerHTML: { __html: CSS } }),
            h('h2', { className: 'vpo-publish-title' }, title),
            state.phase === 'ready'
              ? h(React.Fragment, null,
                h('p', { className: 'vpo-publish-hint' }, t('publishReadyHint')),
                h('textarea', {
                  ref: editorRef,
                  className: 'vpo-publish-editor',
                  'aria-label': t('publishEditLabel'),
                  value: editedText,
                  rows: 5,
                  onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => setEditedText(event.currentTarget.value),
                  onKeyDown: (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
                    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
                      event.preventDefault()
                      if (canConfirm) publish.confirm(editedText)
                    }
                  },
                }),
                errorKey ? h('p', { className: 'vpo-publish-error', role: 'alert' }, t(errorKey)) : null,
                h('div', { className: 'vpo-publish-actions' },
                  h('button', {
                    type: 'button',
                    className: 'vpo-publish-btn',
                    onClick: () => publish.dismiss(),
                  }, t('publishLater')),
                  h('button', {
                    ref: confirmRef,
                    type: 'button',
                    className: 'vpo-publish-btn vpo-publish-btn-primary',
                    disabled: !canConfirm,
                    onClick: () => publish.confirm(editedText),
                  }, t('publishConfirm')),
                ),
              )
              : h(React.Fragment, null,
                h('p', { className: 'vpo-publish-hint' }, t('publishWorkingHint')),
                h('div', {
                  className: 'vpo-publish-progress',
                  role: 'progressbar',
                  'aria-label': t('publishWorkingTitle'),
                }),
                h('div', { className: 'vpo-publish-actions' },
                  h('button', {
                    type: 'button',
                    className: 'vpo-publish-btn',
                    onClick: () => publish.dismiss(),
                  }, t('publishHide')),
                ),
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
            let bridge: PublishBridge
            try {
              bridge = createPublishBridge({
                speech,
                sessions,
                conversation,
                currentSessionId: () => {
                  try {
                    const binding = scope.uiSession?.adapter?.current?.getSnapshot?.()
                    const id = binding?.props?.sessionId
                    return typeof id === 'string' ? id : undefined
                  } catch {
                    return undefined
                  }
                },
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
              inject: () => ({ publish: bridge.controller }),
            }, VoicePublishDialog))
          })
        }
    }
