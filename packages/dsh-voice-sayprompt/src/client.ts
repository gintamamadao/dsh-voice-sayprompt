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
import { CSS } from './client-styles.js'
import { createVoiceContextsApi, defaultVoiceContextsApi } from './context-api.js'
import type { VoiceContextsApi } from './context-api.js'
import {
  MAX_CACHED_SAMPLE_ENTRIES,
  MAX_LEARN_FIELD_CHARS,
  MAX_LEARN_SAMPLES,
  MAX_LEARN_TOTAL_CHARS,
  extractSentUserMessages,
} from './contexts.js'
import type {
  GlossarySuggestion,
  LearnErrorCode,
  ReoptimizeErrorCode,
} from './contexts.js'
import {
  clearSampleGlossaryMemory,
  loadSampleGlossaryMemory,
  loadSessionGlossaryCache,
  mergeGlossarySuggestions,
  mergeSessionGlossaryCache,
  saveSampleGlossaryMemory,
  toSessionCacheRecords,
} from './analysis-cache.js'
import { fingerprintSample } from './fingerprint.js'
import { normalizeLocalStorage } from './local-normalize.js'
import { parseGlossary } from './glossary.js'
import { POLISH_SYSTEM, PROMPT_SYSTEM } from './prompts.js'
import { createPublishBridge } from './publish.js'
import type {
  PublishBridge,
  PublishController,
  PublishError,
  SampleRecorder,
  SessionInputLike,
  SpeechRemoteLike,
} from './publish.js'
import {
  getSessionPromptProfile,
  profileContext,
  saveSessionPromptProfile,
} from './session-profiles.js'
import {
  addVoiceSample,
  clearVoiceSamples,
  countVoiceSamples,
  exportVoiceSamples,
  loadVoiceSamples,
  markVoiceSamplesFinal,
  subscribeVoiceSamples,
} from './records.js'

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
  contextsApi?: VoiceContextsApi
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
        getSnapshot(): { entries?: unknown; change?: { kind?: string; entries?: unknown } } | undefined
        subscribe?(listener: () => void): () => void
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
      lead: '官方语音输入完成转写后，用已配置的模型整理成更清晰的 Prompt。修改立即生效。',
      usageNotice: '注意：Prompt 的整理和优化（包括重新优化、会话资料整理、术语整理）会调用模型并消耗 API Token，费用按你配置的模型计。',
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
      timeoutHint: '1000–180000。语音优化超时回退原文；会话与术语分析至少 60 秒（此值更大时按此值）。',
      minChars: '最短优化字数',
      minCharsHint: '短于这个长度时不调用模型。',
      maxOutputChars: '最大输出字数',
      maxOutputCharsHint: '50–30000。超过后回退到原文。',
      baseProvider: '底层识别器',
      baseProviderHint: 'auto 按官方自动顺序；也可填 deepseek-asr 或 sensevoice-local。',
      extraInstructions: '额外要求',
      extraInstructionsHint: '可选。例如：用简体中文，保留英文产品名。',
      fidelityCheck: '保真校验',
      fidelityCheckHint: '数字、网址、路径或文件名从结果里消失时，改用原文。',
      recordSamples: '记录本机语音样本',
      recordSamplesHint: '默认关闭。仅保存在本机浏览器、不会上传；用于整理术语表建议，不会自动修改术语表。',
      samplesExport: '导出 JSON',
      samplesClear: '清空记录',
      samplesClearConfirm: '确认清空',
      samplesExported: '已导出语音样本。',
      samplesExportFailed: '导出失败，请检查浏览器是否允许下载文件。',
      samplesCleared: '已清空本机语音样本记录。',
      samplesStorageFailed: '无法读写本机浏览器存储，请检查隐私模式或存储配额。',
      publishHelpLabel: '说明',
      publishSessionAction: '整理当前会话',
      publishSessionRunning: '正在整理当前会话…',
      publishSessionOutline: '会话提纲',
      publishSessionTerms: '专业术语',
      publishSessionPromptPreview: '当前会话 Prompt',
      publishSessionNoTerms: '未提取到专业术语。',
      publishSessionApply: '应用到当前会话',
      publishSessionApplied: '已保存当前会话 Prompt（仅当前会话生效）。',
      publishSessionSaveFailed: '无法保存当前会话 Prompt，请检查浏览器存储。',
      publishSessionSyncFailed: '当前会话 Prompt 已保存，但同步到当前转写失败；下一次转写前会重试。',
      publishLearnNoConversation: '当前会话还没有可用的对话内容。',
      publishLearnSummary: '分析摘要：',
      publishLearnEmptyGlossary: '没有发现需要新增的术语。',
      publishLearnClose: '关闭',
      publishLearnFailedInvalid: '建议内容无效，未应用。',
      publishLearnFailedNoRoute: '当前没有可用的优化模型，请检查模型设置。',
      publishLearnFailedTimeout: '分析超时，请稍后重试。',
      publishLearnFailedModel: '分析失败，请稍后重试。',
      publishLearnFailedOutput: '模型没有返回可用的建议，请稍后重试。',
      publishLearnFailedTooLong: '建议内容过长，未应用。',
      publishLearnFailedConfig: '无法写入插件设置，请确认配置可写。',
      publishLearnFailedNetwork: '无法连接分析服务，请稍后重试。',
      settingsTabsLabel: '设置分类',
      settingsTabBasic: '基础设置',
      settingsTabGlobal: '全局资料',
      extraTitle: '附加要求',
      globalScopeBadge: '所有会话生效',
      globalIntro: '当前会话资料只在本会话叠加，不会改写这里的内容。',
      globalTabsLabel: '全局资料分类',
      globalTabPrompt: '全局 Prompt',
      globalTabTerms: '术语表',
      globalTabSamples: '语音样本',
      globalPromptRoleLabel: '全局附加 Prompt（可选）',
      globalPromptTopHint: '可选追加；只使用内置 Prompt 时留空即可',
      globalPromptPlaceholder: '可选：补充跨会话的角色、领域或风格要求，例如「你是材料工艺研发助理」；留空即只用内置默认 Prompt。',
      globalPromptFootnote: '这里的内容每次都会追加在内置默认 Prompt 之后，不会替换或修改内置规则。',
      globalPromptCounterUnit: '字',
      globalPromptClear: '清空',
      globalPromptSave: '保存修改',
      globalDefaultPromptTitle: '当前生效的内置默认 Prompt',
      globalDefaultPromptStylePrompt: 'Prompt · 整理成清晰、可执行的请求',
      globalDefaultPromptStylePolish: '轻量整理 · 只做最小编辑',
      globalDefaultPromptSource: '由「基础设置 → 优化风格」选择，始终生效；附加 Prompt 只会追加，不会替换它。',
      globalDefaultPromptChange: '更换风格',
      globalDefaultPromptView: '查看内置默认 Prompt',
      globalPromptUsingDefault: '未设置附加内容，使用内置默认 Prompt',
      globalTermsLearnSessions: '从最近 5 个对话整理',
      globalTermsLearnSessionsHint: '整理最近最多 5 个有效对话；内容未变化的对话复用本地缓存，不重复发送',
      globalTermsLearningSessions: '正在分批整理最近 5 个对话…',
      globalTermsNoConversations: '最近没有可用于整理术语的对话内容。',
      globalLearnSuggestionsHintSessions: '来自最近最多 5 个有效对话（分批分析后合并）；点击条目选择要保留的术语，再点一次取消，不会自动应用',
      globalLearnPartial: '部分批次分析失败，以下仅为已完成批次的建议；可以稍后重试。',
      globalLearnCancel: '取消分析',
      globalUnsaved: '有未保存的修改',
      globalTermsHint: '先在本地把错词替换为正确写法，再把术语作为提示交给模型；只规范写法，不改变原意。',
      globalTermsWrongLabel: '错词或误识别',
      globalTermsRightLabel: '正确写法',
      globalTermsEmpty: '还没有术语，点击下方「添加术语」或从语音样本整理。',
      globalTermsAdd: '＋ 添加术语',
      globalTermsDeleteLabel: '删除这条术语',
      globalTermsLearn: '从语音样本整理建议',
      globalTermsLearning: '正在分析样本…',
      globalTermsLearnHint: '整理最近最多 30 条本机语音样本；已整理的样本复用本地缓存，不重复发送',
      globalTermsSave: '保存术语表',
      globalTermsInvalid: '每条术语都需要同时填写错词和正确写法，且两者不能相同。',
      globalTermsTooLong: '术语表过长（最多 4000 字符），未保存。',
      globalTermsTooMany: '术语条目过多（最多 100 条），未保存。',
      globalLearnSuggestionsTitle: '术语建议（{count} 条）',
      globalLearnSuggestionsHint: '来自最近 {count} 条本机样本；点击条目选择要保留的术语，再点一次取消，不会自动应用',
      globalLearnApply: '应用所选（{count} 条）',
      globalLearnDiscard: '放弃',
      globalLearnQueued: '已加入术语表草稿，记得保存术语表。',
      globalLearnAlreadyPresent: '这些术语已经在草稿里了。',
      globalLearnLimited: '部分建议超出术语表上限（100 条 / 4000 字符），未加入；请保存后删除旧术语再试。',
      globalLearnMemorySessionsReused: '已复用本地缓存（{reused} 个对话），未调用模型。',
      globalLearnMemorySessionsMixed: '已复用 {reused} 个已整理对话，只分析 {analyzed} 个新对话。',
      globalLearnMemorySessionsAnalyzed: '已整理 {analyzed} 个对话并记录到本地缓存。',
      globalLearnMemorySamplesReused: '已复用本地缓存（{reused} 条样本），未调用模型。',
      globalLearnMemorySamplesMixed: '已复用 {reused} 条已整理样本，只分析 {analyzed} 条新样本。',
      globalLearnMemorySamplesAnalyzed: '已整理 {analyzed} 条样本并记录到本地缓存。',
      globalSamplesOffNote: '记录已关闭，之前的样本仍保留在本机，可导出或清空。',
      globalSamplesCountLabel: '条样本',
      globalSamplesCharsLabel: '字符',
      globalSamplesLatestLabel: '最近记录',
      globalSamplesLocalNote: '样本仅保存在本机',
      globalSamplesPrivacy: '本机存储：原始转写、优化后文本与最终发送内容，最多 300 条 / 80 万字符。本机数据分区限额，合计不超过 150 万字符，超出按最旧优先淘汰。只有点击「从语音样本整理建议」时，才发送最近最多 30 条给已配置的模型。',
      samplesClearCancel: '取消',
      publishSessionChip: '会话资料',
      publishSessionChipConfigured: '会话资料：已配置（仅当前会话生效）',
      publishSessionChipMissing: '会话资料：未配置（仅当前会话生效）',
      publishSessionUnavailable: '当前会话不可用。',
      publishSessionDialogTitle: '当前会话资料',
      publishSessionEyebrow: '仅当前会话生效',
      publishSessionBadgeConfigured: '已配置',
      publishSessionBadgeMissing: '未配置',
      publishSessionClose: '关闭',
      publishSessionDialogHint: '仅用于当前会话，不会修改全局资料',
      publishSessionEmpty: '还没有为当前会话整理资料。点击下方按钮，会读取本会话全部有效轮次并生成提纲、术语和 Prompt。',
      publishSessionPreviewNote: '以下为新整理的结果，应用后才会保存到当前会话。',
      publishSessionRegenerate: '重新整理',
      publishSessionTabsLabel: '会话资料分类',
      publishSessionTabOutline: '提纲',
      publishSessionTabTerms: '术语',
      publishSessionTabPrompt: 'Prompt',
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
      publishReoptimizeDirect: '重新优化当前文本',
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
      lead: 'After official Voice input transcribes, a configured model turns the text into a clearer prompt. Changes apply immediately.',
      usageNotice: 'Note: prompt processing and optimization (including re-optimization, session notes and glossary suggestions) call your configured model and consume API tokens, billed by that model.',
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
      timeoutHint: '1000–180000. Voice optimization keeps the original text on timeout; session and glossary analysis get at least a 60-second budget (or this value if larger).',
      minChars: 'Minimum characters to optimize',
      minCharsHint: 'Shorter transcripts do not call the model.',
      maxOutputChars: 'Maximum output characters',
      maxOutputCharsHint: '50–30000. Longer answers keep the original transcript.',
      baseProvider: 'Underlying recognizer',
      baseProviderHint: 'auto follows the official automatic order; deepseek-asr or sensevoice-local also work.',
      extraInstructions: 'Extra instructions',
      extraInstructionsHint: 'Optional. For example: use Simplified Chinese and keep English product names.',
      fidelityCheck: 'Fidelity check',
      fidelityCheckHint: 'Keep the source transcript if a number, URL, path, or filename disappears.',
      recordSamples: 'Record voice samples on this device',
      recordSamplesHint: 'Off by default. Stored only in this browser and never uploaded; used for glossary suggestions, never changes the glossary automatically.',
      samplesExport: 'Export JSON',
      samplesClear: 'Clear records',
      samplesClearConfirm: 'Confirm clear',
      samplesExported: 'Voice samples exported.',
      samplesExportFailed: 'Export failed. Check whether the browser allows downloads.',
      samplesCleared: 'Local voice samples cleared.',
      samplesStorageFailed: 'Could not read or write local browser storage. Check private browsing or storage quota.',
      publishHelpLabel: 'Help',
      publishSessionAction: 'Organize this session',
      publishSessionRunning: 'Organizing this session…',
      publishSessionOutline: 'Conversation outline',
      publishSessionTerms: 'Professional terms',
      publishSessionPromptPreview: 'Session prompt',
      publishSessionNoTerms: 'No professional terms extracted.',
      publishSessionApply: 'Apply to this session',
      publishSessionApplied: 'Session prompt saved for this session only.',
      publishSessionSaveFailed: 'Could not save the session prompt. Check browser storage.',
      publishSessionSyncFailed: 'The session prompt was saved, but syncing it for this transcription failed. It will retry before the next transcription.',
      publishLearnNoConversation: 'This session has no usable conversation content yet.',
      publishLearnSummary: 'Summary:',
      publishLearnEmptyGlossary: 'No new glossary entries found.',
      publishLearnClose: 'Close',
      publishLearnFailedInvalid: 'The suggestion was invalid and was not applied.',
      publishLearnFailedNoRoute: 'No optimization model is available. Check the model settings.',
      publishLearnFailedTimeout: 'Analysis timed out. Try again later.',
      publishLearnFailedModel: 'Analysis failed. Try again later.',
      publishLearnFailedOutput: 'The model returned no usable suggestion. Try again later.',
      publishLearnFailedTooLong: 'The suggestion was too long and was not applied.',
      publishLearnFailedConfig: 'Could not save the plugin settings. Check that the configuration is writable.',
      publishLearnFailedNetwork: 'Could not reach the analysis service. Try again later.',
      settingsTabsLabel: 'Settings sections',
      settingsTabBasic: 'Basic settings',
      settingsTabGlobal: 'Global materials',
      extraTitle: 'Extra requirements',
      globalScopeBadge: 'Applies to all sessions',
      globalIntro: 'Session notes only stack in that session and never change what is set here.',
      globalTabsLabel: 'Global materials sections',
      globalTabPrompt: 'Global prompt',
      globalTabTerms: 'Glossary',
      globalTabSamples: 'Voice samples',
      globalPromptRoleLabel: 'Extra global prompt (optional)',
      globalPromptTopHint: 'Optional addition; leave empty to use the built-in prompt only',
      globalPromptPlaceholder: 'Optional: add cross-session role, domain or style instructions, for example “You are a materials R&D assistant”. Leave empty to use only the built-in default prompt.',
      globalPromptFootnote: 'Appended after the built-in default prompt on every optimization; it never replaces or edits the built-in rules.',
      globalPromptCounterUnit: 'chars',
      globalPromptClear: 'Clear',
      globalPromptSave: 'Save changes',
      globalDefaultPromptTitle: 'Built-in default prompt in effect',
      globalDefaultPromptStylePrompt: 'Prompt · turn speech into a clear, actionable request',
      globalDefaultPromptStylePolish: 'Light edit · minimal cleanup only',
      globalDefaultPromptSource: 'Selected in Basic settings → Optimization style; always active. The extra prompt below is appended, never replaces it.',
      globalDefaultPromptChange: 'Change style',
      globalDefaultPromptView: 'View built-in default prompt',
      globalPromptUsingDefault: 'No extra prompt; using the built-in default',
      globalTermsLearnSessions: 'Suggest from the 5 most recent chats',
      globalTermsLearnSessionsHint: 'Organize up to the 5 most recent valid conversations; unchanged ones reuse the local cache and are not sent again',
      globalTermsLearningSessions: 'Analyzing the 5 most recent chats in batches…',
      globalTermsNoConversations: 'No recent conversations are available to suggest glossary entries.',
      globalLearnSuggestionsHintSessions: 'From up to the 5 most recent valid conversations (analyzed in batches and merged); click an entry to select it and click again to deselect — nothing is applied automatically',
      globalLearnPartial: 'Some batches failed. Only suggestions from completed batches are shown; you can retry later.',
      globalLearnCancel: 'Cancel analysis',
      globalUnsaved: 'Unsaved changes',
      globalTermsHint: 'Literal replacements run on this device first, then the terms guide the model. This only fixes wording, never the meaning.',
      globalTermsWrongLabel: 'Wrong or misheard',
      globalTermsRightLabel: 'Preferred',
      globalTermsEmpty: 'No glossary entries yet. Use “Add term” below or organize suggestions from voice samples.',
      globalTermsAdd: '+ Add term',
      globalTermsDeleteLabel: 'Delete this term',
      globalTermsLearn: 'Suggest from voice samples',
      globalTermsLearning: 'Analyzing samples…',
      globalTermsLearnHint: 'Organize up to the 30 most recent local voice samples; analyzed samples reuse the local cache and are not sent again',
      globalTermsSave: 'Save glossary',
      globalTermsInvalid: 'Each term needs both a wrong form and a preferred form, and they must differ.',
      globalTermsTooLong: 'The glossary is too long (4000 characters max). Nothing was saved.',
      globalTermsTooMany: 'Too many glossary entries (100 max). Nothing was saved.',
      globalLearnSuggestionsTitle: 'Glossary suggestions ({count})',
      globalLearnSuggestionsHint: 'From the {count} most recent local samples; click an entry to select it and click again to deselect — nothing is applied automatically',
      globalLearnApply: 'Apply selected ({count})',
      globalLearnDiscard: 'Discard',
      globalLearnQueued: 'Added to the glossary draft. Save the glossary to apply it.',
      globalLearnAlreadyPresent: 'Those terms are already in the draft.',
      globalLearnLimited: 'Some suggestions were not added because the glossary limit (100 entries / 4000 characters) was reached. Save, remove unused entries, then try again.',
      globalLearnMemorySessionsReused: 'Reused the local cache ({reused} conversations); no model call was made.',
      globalLearnMemorySessionsMixed: 'Reused {reused} organized conversations and analyzed only {analyzed} new ones.',
      globalLearnMemorySessionsAnalyzed: 'Analyzed {analyzed} conversations and saved them to the local cache.',
      globalLearnMemorySamplesReused: 'Reused the local cache ({reused} samples); no model call was made.',
      globalLearnMemorySamplesMixed: 'Reused {reused} analyzed samples and analyzed only {analyzed} new ones.',
      globalLearnMemorySamplesAnalyzed: 'Analyzed {analyzed} samples and saved them to the local cache.',
      globalSamplesOffNote: 'Recording is off. Previously saved samples stay on this device and can still be exported or cleared.',
      globalSamplesCountLabel: 'samples',
      globalSamplesCharsLabel: 'characters',
      globalSamplesLatestLabel: 'Last recorded',
      globalSamplesLocalNote: 'Samples stay on this device',
      globalSamplesPrivacy: 'Stored locally: raw transcripts, optimized text and final sent text, up to 300 records / 800,000 characters. All local data is capped at 1.5 million characters across separate per-key quotas, oldest first. Only when you choose “Suggest from voice samples” are up to the 30 most recent records sent to your configured model.',
      samplesClearCancel: 'Cancel',
      publishSessionChip: 'Session notes',
      publishSessionChipConfigured: 'Session notes: configured (this session only)',
      publishSessionChipMissing: 'Session notes: not configured (this session only)',
      publishSessionUnavailable: 'No current session available.',
      publishSessionDialogTitle: 'Current session notes',
      publishSessionEyebrow: 'This session only',
      publishSessionBadgeConfigured: 'Configured',
      publishSessionBadgeMissing: 'Not configured',
      publishSessionClose: 'Close',
      publishSessionDialogHint: 'Used only in this session; global materials stay unchanged.',
      publishSessionEmpty: 'No notes have been organized for this session yet. The button below reads all valid turns in this conversation and generates an outline, terms and a prompt.',
      publishSessionPreviewNote: 'New results below are saved to this session only after you apply them.',
      publishSessionRegenerate: 'Regenerate',
      publishSessionTabsLabel: 'Session notes sections',
      publishSessionTabOutline: 'Outline',
      publishSessionTabTerms: 'Terms',
      publishSessionTabPrompt: 'Prompt',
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
      publishReoptimizeDirect: 'Re-optimize text',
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

    function learnSamplePayload(): Array<{
      id: string
      raw: string
      optimized: string
      finalText?: string
      createdAt?: string
    }> {
      const all = loadVoiceSamples()
      const selected: Array<{
        id: string
        raw: string
        optimized: string
        finalText?: string
        createdAt?: string
      }> = []
      let total = 0
      for (let index = all.length - 1; index >= 0 && selected.length < MAX_LEARN_SAMPLES; index -= 1) {
        const sample = all[index]
        const raw = sample.raw.slice(0, MAX_LEARN_FIELD_CHARS)
        const optimized = sample.optimized.slice(0, MAX_LEARN_FIELD_CHARS)
        const finalText = sample.finalText === undefined ? undefined : sample.finalText.slice(0, MAX_LEARN_FIELD_CHARS)
        const size = raw.length + optimized.length + (finalText?.length ?? 0)
        // Match the Host's validation limit: keep the most recent records that fit as a whole.
        if (total + size > MAX_LEARN_TOTAL_CHARS) break
        selected.push({
          id: sample.id,
          raw,
          optimized,
          ...(finalText === undefined ? {} : { finalText }),
          ...(sample.createdAt === undefined ? {} : { createdAt: sample.createdAt }),
        })
        total += size
      }
      return selected.reverse()
    }

    function formatSampleTime(createdAt: string | undefined): string {
      if (createdAt === undefined) return '—'
      const time = Date.parse(createdAt)
      if (Number.isNaN(time)) return '—'
      const date = new Date(time)
      const pad = (value: number) => String(value).padStart(2, '0')
      return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
    }

    function sampleCharCount(samples: ReturnType<typeof loadVoiceSamples>): number {
      return samples.reduce((total, sample) => (
        total + sample.raw.length + sample.optimized.length + (sample.finalText?.length ?? 0)
      ), 0)
    }

    interface TermRowState {
      id: number
      from: string
      to: string
    }

    function serializeTermRows(rows: TermRowState[]): string {
      return rows
        .map(row => ({ from: row.from.trim(), to: row.to.trim() }))
        .filter(row => row.from !== '' && row.to !== '' && row.from !== row.to)
        .map(row => `${row.from} => ${row.to}`)
        .join('\n')
    }

    function suggestionKey(entry: GlossarySuggestion): string {
      return `${entry.from}\u0000${entry.to}`
    }

    function Settings(props: SettingsProps): React.ReactElement {
      const { t, form } = props
      const api = props.contextsApi ?? defaultVoiceContextsApi
      const subscribe = React.useCallback((listener: () => void) => form.subscribe(listener), [form])
      const read = React.useCallback(() => form.getSnapshot(), [form])
      const snap = React.useSyncExternalStore(subscribe, read, read)
      const sampleCount = React.useSyncExternalStore(subscribeVoiceSamples, countVoiceSamples, countVoiceSamples)
      const [notice, setNotice] = React.useState<{ ok: boolean; text: string } | null>(null)
      const [busy, setBusy] = React.useState(false)
      const [confirmClear, setConfirmClear] = React.useState(false)
      const [section, setSection] = React.useState<'basic' | 'global'>('basic')
      const [globalTab, setGlobalTab] = React.useState<'prompt' | 'terms' | 'samples'>('prompt')
      const nextTermId = React.useRef(0)
      const initialGlobalPrompt = snap.value?.globalPrompt ?? ''
      const initialGlossaryRows = parseGlossary(snap.value?.glossary ?? '').map(([from, to]) => ({
        id: nextTermId.current++,
        from,
        to,
      }))
      const [promptBaseline, setPromptBaseline] = React.useState(initialGlobalPrompt)
      const [promptDraft, setPromptDraft] = React.useState(initialGlobalPrompt)
      const [terms, setTerms] = React.useState<{ rows: TermRowState[]; baseline: string }>(() => ({
        rows: initialGlossaryRows,
        baseline: serializeTermRows(initialGlossaryRows),
      }))
      const [learnBusy, setLearnBusy] = React.useState<'samples' | 'sessions' | null>(null)
      const [learnSuggestion, setLearnSuggestion] = React.useState<{
        summary: string
        entries: GlossarySuggestion[]
        source: 'samples' | 'sessions'
        partial?: boolean
      } | null>(null)
      const [selectedSuggestions, setSelectedSuggestions] = React.useState<Set<string>>(() => new Set())
      const [learnNotice, setLearnNotice] = React.useState<{
        ok: boolean
        key: string
        vars?: Record<string, string | number>
      } | null>(null)
      const lastServerPrompt = React.useRef<string | null>(initialGlobalPrompt)
      const lastServerGlossary = React.useRef<string | null>(snap.value?.glossary ?? null)
      const learnAbortRef = React.useRef<AbortController | null>(null)

      const style = h('style', { dangerouslySetInnerHTML: { __html: CSS } })

      const renderLearnNotice = (item: { key: string; vars?: Record<string, string | number> }): string => {
        let text = t(item.key)
        for (const [name, value] of Object.entries(item.vars ?? {})) {
          text = text.split(`{${name}}`).join(String(value))
        }
        return text
      }

      React.useEffect(() => () => {
        learnAbortRef.current?.abort()
      }, [])

      React.useEffect(() => {
        const serverPrompt = snap.value?.globalPrompt ?? ''
        if (lastServerPrompt.current === serverPrompt) return
        lastServerPrompt.current = serverPrompt
        setPromptBaseline(serverPrompt)
        setPromptDraft(serverPrompt)
      }, [snap.value?.globalPrompt])

      React.useEffect(() => {
        const serverGlossary = snap.value?.glossary ?? ''
        if (lastServerGlossary.current === serverGlossary) return
        lastServerGlossary.current = serverGlossary
        const rows = parseGlossary(serverGlossary).map(([from, to]) => ({
          id: nextTermId.current++,
          from,
          to,
        }))
        setTerms({ rows, baseline: serializeTermRows(rows) })
      }, [snap.value?.glossary])

      if (snap.status === 'loading') {
        return h('div', { className: 'vpo-settings' }, style, h('p', { className: 'vpo-lead' }, t('loading')))
      }
      const value = snap.value
      if (snap.status !== 'ready' || value === undefined) {
        return h('div', { className: 'vpo-settings' }, style, h('h2', null, t('title')), h('p', { className: 'vpo-lead' }, t('unavailable')))
      }

      const disabled = busy || !snap.writable
      const rev = String(snap.revision ?? '')
      const key = (fieldName: keyof VoiceConfig) => fieldName + ':' + rev
      const promptDirty = promptDraft !== promptBaseline
      const serializedTerms = serializeTermRows(terms.rows)
      const termsDirty = serializedTerms !== terms.baseline
      const completeTermCount = terms.rows.filter(row => {
        const from = row.from.trim()
        const to = row.to.trim()
        return from !== '' && to !== '' && from !== to
      }).length
      const sampleList = section === 'global' && globalTab === 'samples' ? loadVoiceSamples() : []
      const sampleChars = sampleCharCount(sampleList)
      const latestSample = sampleList.reduce<string | undefined>((latest, sample) => {
        if (sample.createdAt === undefined) return latest
        if (latest === undefined) return sample.createdAt
        return Date.parse(sample.createdAt) > Date.parse(latest) ? sample.createdAt : latest
      }, undefined)

      const commit = async (fieldName: keyof VoiceConfig, next: unknown): Promise<boolean> => {
        if (busy) return false
        if (JSON.stringify(value[fieldName]) === JSON.stringify(next)) return true
        setBusy(true)
        setNotice(null)
        try {
          const ok = await form.set(fieldName, next)
          setNotice({ ok, text: t(ok ? 'saved' : 'saveFailed') })
          return ok
        } catch (_error) {
          setNotice({ ok: false, text: t('saveFailed') })
          return false
        } finally {
          setBusy(false)
        }
      }

      const commitNumber = (fieldName: keyof VoiceConfig, raw: string, min: number, max: number): void => {
        const number = Number(String(raw).trim())
        if (String(raw).trim() === '' || !Number.isInteger(number) || number < min || number > max) {
          setNotice({ ok: false, text: t('invalidNumber') })
          return
        }
        void commit(fieldName, number)
      }

      const enterBlur = (event: React.KeyboardEvent<HTMLElement>): void => {
        if (event.key === 'Enter') event.currentTarget.blur()
      }

      const saveGlobalPrompt = async (): Promise<void> => {
        const next = promptDraft
        const ok = await commit('globalPrompt', next)
        if (!ok) return
        lastServerPrompt.current = next
        setPromptBaseline(next)
        setPromptDraft(next)
      }

      const updateTerm = (id: number, patch: Partial<Pick<TermRowState, 'from' | 'to'>>): void => {
        setTerms(previous => ({
          ...previous,
          rows: previous.rows.map(row => row.id === id ? { ...row, ...patch } : row),
        }))
      }

      const addTerm = (): void => {
        if (terms.rows.length >= 100) return
        setTerms(previous => ({
          ...previous,
          rows: [...previous.rows, { id: nextTermId.current++, from: '', to: '' }],
        }))
      }

      const removeTerm = (id: number): void => {
        setTerms(previous => ({
          ...previous,
          rows: previous.rows.filter(row => row.id !== id),
        }))
      }

      const saveTerms = async (): Promise<void> => {
        const rows = terms.rows.filter(row => row.from.trim() !== '' || row.to.trim() !== '')
        const invalid = rows.some(row => {
          const from = row.from.trim()
          const to = row.to.trim()
          return from === '' || to === '' || from === to
        })
        if (invalid) {
          setNotice({ ok: false, text: t('globalTermsInvalid') })
          return
        }
        if (rows.length > 100) {
          setNotice({ ok: false, text: t('globalTermsTooMany') })
          return
        }
        const serialized = serializeTermRows(rows)
        if (serialized.length > 4000) {
          setNotice({ ok: false, text: t('globalTermsTooLong') })
          return
        }
        const ok = await commit('glossary', serialized)
        if (!ok) return
        const cleanRows = rows.map(row => ({ id: row.id, from: row.from.trim(), to: row.to.trim() }))
        lastServerGlossary.current = serialized
        setTerms({ rows: cleanRows, baseline: serialized })
      }

      const runGlossaryLearn = (): void => {
        if (learnBusy !== null || sampleCount === 0) return
        const samples = learnSamplePayload()
        if (samples.length === 0) return
        const memory = loadSampleGlossaryMemory()
        const fresh: Array<(typeof samples)[number] & { fingerprint: string }> = []
        for (const sample of samples) {
          const fingerprint = fingerprintSample(sample)
          if (memory.analyzed[sample.id]?.fingerprint !== fingerprint) fresh.push({ ...sample, fingerprint })
        }
        const reused = samples.length - fresh.length
        const savedRows = parseGlossary(snap.value?.glossary ?? '')
        const savedFrom = new Set(savedRows.map(([from]) => from))
        const savedTo = new Set(savedRows.map(([, to]) => to))
        const filterSaved = (entries: GlossarySuggestion[]): GlossarySuggestion[] =>
          entries.filter(entry => !savedFrom.has(entry.from) && !savedTo.has(entry.to))
        if (fresh.length === 0) {
          setLearnSuggestion({ summary: memory.summary, entries: filterSaved(memory.entries), source: 'samples' })
          setLearnNotice({ ok: true, key: 'globalLearnMemorySamplesReused', vars: { reused } })
          return
        }
        const existingEntries = memory.entries
        learnAbortRef.current?.abort()
        const controller = new AbortController()
        learnAbortRef.current = controller
        setLearnBusy('samples')
        setLearnSuggestion(null)
        setSelectedSuggestions(new Set())
        setLearnNotice(null)
        void api.learn({
          mode: 'glossary',
          samples: fresh.map(sample => ({
            raw: sample.raw,
            optimized: sample.optimized,
            ...(sample.finalText === undefined ? {} : { finalText: sample.finalText }),
            ...(sample.createdAt === undefined ? {} : { createdAt: sample.createdAt }),
          })),
          ...(existingEntries.length === 0 ? {} : { existingEntries }),
        }, controller.signal)
          .then((result) => {
            if (controller.signal.aborted || learnAbortRef.current !== controller) return
            if (result.ok) {
              const now = new Date()
              const nowIso = now.toISOString()
              const storedIds = new Set(loadVoiceSamples().map(sample => sample.id))
              const analyzed: typeof memory.analyzed = {}
              for (const [id, record] of Object.entries(memory.analyzed)) {
                if (storedIds.has(id)) analyzed[id] = record
              }
              for (const sample of fresh) {
                analyzed[sample.id] = { fingerprint: sample.fingerprint, analyzedAt: nowIso }
              }
              const summaryParts = [memory.summary, result.summary]
                .map(part => part.trim())
                .filter(part => part !== '')
              const summary = [...new Set(summaryParts)].join('；').slice(0, 600)
              const entries = mergeGlossarySuggestions(existingEntries, result.entries, MAX_CACHED_SAMPLE_ENTRIES)
              saveSampleGlossaryMemory({ analyzed, summary, entries, updatedAt: nowIso })
              setLearnSuggestion({ summary, entries: filterSaved(entries), source: 'samples' })
              setLearnNotice({
                ok: true,
                key: reused === 0 ? 'globalLearnMemorySamplesAnalyzed' : 'globalLearnMemorySamplesMixed',
                vars: { reused, analyzed: fresh.length },
              })
            } else {
              setLearnNotice({ ok: false, key: learnErrorKey(result.code) })
            }
          })
          .catch(() => {
            if (controller.signal.aborted || learnAbortRef.current !== controller) return
            setLearnNotice({ ok: false, key: learnErrorKey('network') })
          })
          .finally(() => {
            if (learnAbortRef.current !== controller) return
            learnAbortRef.current = null
            setLearnBusy(null)
          })
      }

      const runGlossaryLearnFromSessions = (): void => {
        if (learnBusy !== null) return
        if (typeof api.glossaryFromSessions !== 'function') {
          setLearnNotice({ ok: false, key: 'publishLearnFailedNetwork' })
          return
        }
        learnAbortRef.current?.abort()
        const controller = new AbortController()
        learnAbortRef.current = controller
        setLearnBusy('sessions')
        setLearnSuggestion(null)
        setSelectedSuggestions(new Set())
        setLearnNotice(null)
        const cache = toSessionCacheRecords(loadSessionGlossaryCache())
        void api.glossaryFromSessions({ cache }, controller.signal)
          .then((result) => {
            if (controller.signal.aborted || learnAbortRef.current !== controller) return
            if (result.ok) {
              if (result.sessions !== undefined) mergeSessionGlossaryCache(result.sessions)
              setLearnSuggestion({
                summary: result.summary,
                entries: result.entries,
                source: 'sessions',
                ...(result.partial === true ? { partial: true } : {}),
              })
              if (typeof result.reused === 'number' && typeof result.analyzed === 'number') {
                setLearnNotice({
                  ok: true,
                  key: result.analyzed === 0
                    ? 'globalLearnMemorySessionsReused'
                    : result.reused === 0
                      ? 'globalLearnMemorySessionsAnalyzed'
                      : 'globalLearnMemorySessionsMixed',
                  vars: { reused: result.reused, analyzed: result.analyzed },
                })
              }
            } else {
              setLearnNotice({
                ok: false,
                key: result.code === 'no-conversation' ? 'globalTermsNoConversations' : learnErrorKey(result.code),
              })
            }
          })
          .catch(() => {
            if (controller.signal.aborted || learnAbortRef.current !== controller) return
            setLearnNotice({ ok: false, key: learnErrorKey('network') })
          })
          .finally(() => {
            if (learnAbortRef.current !== controller) return
            learnAbortRef.current = null
            setLearnBusy(null)
          })
      }

      const cancelGlossaryLearn = (): void => {
        const controller = learnAbortRef.current
        if (controller === null) return
        learnAbortRef.current = null
        controller.abort()
        setLearnBusy(null)
        setLearnSuggestion(null)
        setSelectedSuggestions(new Set())
        setLearnNotice(null)
      }

      const applyGlossarySuggestion = (): void => {
        if (learnSuggestion === null) return
        const entries = learnSuggestion.entries.filter(entry => selectedSuggestions.has(suggestionKey(entry)))
        if (entries.length === 0) {
          return
        }
        const seen = new Set(terms.rows.map(row => row.from.trim()).filter(from => from !== ''))
        const additions: TermRowState[] = []
        const previewRows = [...terms.rows]
        let skippedForLimit = 0
        for (const entry of entries) {
          if (seen.has(entry.from)) continue
          seen.add(entry.from)
          if (previewRows.length >= 100) {
            skippedForLimit += 1
            continue
          }
          const candidate: TermRowState = { id: nextTermId.current, from: entry.from, to: entry.to }
          if (serializeTermRows([...previewRows, candidate]).length > 4000) {
            skippedForLimit += 1
            continue
          }
          nextTermId.current += 1
          previewRows.push(candidate)
          additions.push(candidate)
        }
        setLearnSuggestion(null)
        setSelectedSuggestions(new Set())
        if (additions.length === 0) {
          setLearnNotice({ ok: true, key: skippedForLimit > 0 ? 'globalLearnLimited' : 'globalLearnAlreadyPresent' })
          return
        }
        setTerms(previous => ({
          ...previous,
          rows: [...previous.rows, ...additions],
        }))
        setLearnNotice({ ok: true, key: skippedForLimit > 0 ? 'globalLearnLimited' : 'globalLearnQueued' })
      }

      const toggleSuggestion = (entry: GlossarySuggestion): void => {
        const key = suggestionKey(entry)
        setSelectedSuggestions((previous) => {
          const next = new Set(previous)
          if (next.has(key)) next.delete(key)
          else next.add(key)
          return next
        })
      }

      const exportSamples = (): void => {
        if (sampleCount === 0) return
        try {
          if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
            throw new Error('downloads unavailable')
          }
          const blob = new Blob([exportVoiceSamples()], { type: 'application/json' })
          const url = URL.createObjectURL(blob)
          const link = document.createElement('a')
          const stamp = new Date().toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-')
          link.href = url
          link.download = `sayprompt-voice-samples-${stamp}.json`
          document.body.appendChild(link)
          link.click()
          link.remove()
          setTimeout(() => { try { URL.revokeObjectURL(url) } catch { /* already revoked */ } }, 0)
          setNotice({ ok: true, text: t('samplesExported') })
        } catch {
          setNotice({ ok: false, text: t('samplesExportFailed') })
        }
      }

      const clearSamples = (): void => {
        if (!confirmClear) {
          setConfirmClear(true)
          return
        }
        const ok = clearVoiceSamples()
        if (ok) clearSampleGlossaryMemory()
        setConfirmClear(false)
        setNotice({ ok, text: t(ok ? 'samplesCleared' : 'samplesStorageFailed') })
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

      const settingsTab = (
        id: 'basic' | 'global',
        label: string,
      ): React.ReactElement =>
        h('button', {
          type: 'button',
          role: 'tab',
          id: `vpo-settings-tab-${id}`,
          'aria-selected': section === id,
          'aria-controls': `vpo-settings-panel-${id}`,
          className: 'vpo-settings-tab' + (section === id ? ' active' : ''),
          onClick: () => setSection(id),
        }, label)

      const globalTabButton = (
        id: 'prompt' | 'terms' | 'samples',
        label: string,
        count?: number,
      ): React.ReactElement =>
        h('button', {
          type: 'button',
          role: 'tab',
          id: `vpo-global-tab-${id}`,
          'aria-selected': globalTab === id,
          'aria-controls': `vpo-global-pane-${id}`,
          className: 'vpo-global-tab' + (globalTab === id ? ' active' : ''),
          onClick: () => setGlobalTab(id),
        }, label, count === undefined ? null : h('span', { className: 'vpo-count' }, String(count)))

      const basicPanel = h('div', {
        id: 'vpo-settings-panel-basic',
        role: 'tabpanel',
        'aria-labelledby': 'vpo-settings-tab-basic',
      },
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
          h('h3', null, t('extraTitle')),
          field(t('extraInstructions'),
            h('textarea', {
              id: 'vpo-extra-instructions',
              className: 'vpo-textarea', key: key('extraInstructions'), defaultValue: value.extraInstructions ?? '', disabled,
              rows: 4,
              onBlur: event => { void commit('extraInstructions', (event.currentTarget as HTMLTextAreaElement).value) },
            }), t('extraInstructionsHint'), true)
        )
      )

      const builtinPrompt = value.style === 'polish' ? POLISH_SYSTEM : PROMPT_SYSTEM
      const builtinStyleLabel = t(value.style === 'polish' ? 'globalDefaultPromptStylePolish' : 'globalDefaultPromptStylePrompt')
      const promptStateKey = promptDirty
        ? 'globalUnsaved'
        : (promptDraft === '' && promptBaseline === '' ? 'globalPromptUsingDefault' : 'saved')
      const selectedSuggestionCount = learnSuggestion === null
        ? 0
        : learnSuggestion.entries.filter(entry => selectedSuggestions.has(suggestionKey(entry))).length

      const promptPane = h('section', {
        className: 'vpo-global-pane',
        id: 'vpo-global-pane-prompt',
        role: 'tabpanel',
        'aria-labelledby': 'vpo-global-tab-prompt',
      },
        h('div', { className: 'vpo-default-prompt', 'data-default-prompt': value.style === 'polish' ? 'polish' : 'prompt' },
          h('div', { className: 'vpo-default-prompt-head' },
            h('div', { className: 'vpo-default-prompt-title' },
              h('span', null, t('globalDefaultPromptTitle')),
              h('span', { className: 'vpo-default-prompt-tag' }, builtinStyleLabel),
            ),
            h('button', {
              type: 'button',
              className: 'vpo-publish-btn vpo-publish-btn-ghost',
              onClick: () => setSection('basic'),
            }, t('globalDefaultPromptChange')),
          ),
          h('p', { className: 'vpo-default-prompt-hint' }, t('globalDefaultPromptSource')),
          h('details', null,
            h('summary', null, t('globalDefaultPromptView')),
            h('pre', { className: 'vpo-default-prompt-text' }, builtinPrompt),
          ),
        ),
        h('div', { className: 'vpo-global-field-head' },
          h('label', { htmlFor: 'vpo-global-prompt' }, t('globalPromptRoleLabel')),
          h('span', { className: 'vpo-hint' }, t('globalPromptTopHint')),
        ),
        h('textarea', {
          id: 'vpo-global-prompt',
          className: 'vpo-global-prompt',
          rows: 4,
          maxLength: 4000,
          value: promptDraft,
          disabled,
          placeholder: t('globalPromptPlaceholder'),
          onChange: event => setPromptDraft((event.currentTarget as HTMLTextAreaElement).value),
        }),
        h('div', { className: 'vpo-global-meta' },
          h('span', { className: 'vpo-hint' }, t('globalPromptFootnote')),
          h('span', { className: 'vpo-global-counter' }, `${promptDraft.length} / 4000 ${t('globalPromptCounterUnit')}`),
        ),
        h('div', { className: 'vpo-global-footer' },
          h('div', { className: 'vpo-global-footer-left' },
            h('button', {
              type: 'button',
              className: 'vpo-publish-btn vpo-publish-btn-ghost',
              disabled: disabled || promptDraft === '',
              onClick: () => setPromptDraft(''),
            }, t('globalPromptClear')),
          ),
          h('div', { className: 'vpo-global-footer-right' },
            h('span', {
              className: 'vpo-global-state' + (promptDirty ? ' is-dirty' : ''),
              role: 'status',
            }, t(promptStateKey)),
            h('button', {
              type: 'button',
              className: 'vpo-publish-btn vpo-publish-btn-primary',
              disabled: disabled || !promptDirty,
              onClick: () => { void saveGlobalPrompt() },
            }, t('globalPromptSave')),
          ),
        )
      )

      const termsPane = h('section', {
        className: 'vpo-global-pane',
        id: 'vpo-global-pane-terms',
        role: 'tabpanel',
        'aria-labelledby': 'vpo-global-tab-terms',
      },
        h('p', { className: 'vpo-hint' }, t('globalTermsHint')),
        h('div', { className: 'vpo-terms-labels', 'aria-hidden': 'true' },
          h('span', null, t('globalTermsWrongLabel')),
          h('span', null, '→'),
          h('span', null, t('globalTermsRightLabel')),
          h('span', null, ''),
        ),
        terms.rows.length === 0
          ? h('div', { className: 'vpo-terms-empty' }, t('globalTermsEmpty'))
          : h('div', { className: 'vpo-terms-list' },
            terms.rows.map(row => h('div', { className: 'vpo-term-row', key: row.id },
              h('input', {
                className: 'vpo-term-input',
                type: 'text',
                value: row.from,
                disabled,
                'aria-label': t('globalTermsWrongLabel'),
                placeholder: t('globalTermsWrongLabel'),
                onChange: event => updateTerm(row.id, { from: event.currentTarget.value }),
              }),
              h('span', { className: 'vpo-term-arrow', 'aria-hidden': 'true' }, '→'),
              h('input', {
                className: 'vpo-term-input',
                type: 'text',
                value: row.to,
                disabled,
                'aria-label': t('globalTermsRightLabel'),
                placeholder: t('globalTermsRightLabel'),
                onChange: event => updateTerm(row.id, { to: event.currentTarget.value }),
              }),
              h('button', {
                type: 'button',
                className: 'vpo-icon-btn',
                disabled,
                title: t('globalTermsDeleteLabel'),
                'aria-label': t('globalTermsDeleteLabel'),
                onClick: () => removeTerm(row.id),
              }, '×'),
            )),
          ),
        h('button', {
          type: 'button',
          className: 'vpo-add-term',
          disabled: disabled || terms.rows.length >= 100,
          onClick: addTerm,
        }, t('globalTermsAdd')),
        learnBusy
          ? h('div', {
            className: 'vpo-publish-progress',
            role: 'progressbar',
            'aria-label': t(learnBusy === 'sessions' ? 'globalTermsLearningSessions' : 'globalTermsLearning'),
          })
          : null,
        learnNotice
          ? h('p', {
            className: learnNotice.ok ? 'vpo-publish-success' : 'vpo-publish-error',
            role: learnNotice.ok ? 'status' : 'alert',
          }, renderLearnNotice(learnNotice))
          : null,
        learnSuggestion
          ? h('div', { className: 'vpo-suggestion' },
            h('div', { className: 'vpo-suggestion-body' },
              h('strong', null, t('globalLearnSuggestionsTitle').replace('{count}', String(learnSuggestion.entries.length))),
              learnSuggestion.entries.length === 0
                ? h('p', { className: 'vpo-publish-hint' }, t('publishLearnEmptyGlossary'))
                : h(React.Fragment, null,
                  h('p', { className: 'vpo-publish-hint' },
                    learnSuggestion.source === 'sessions'
                      ? t('globalLearnSuggestionsHintSessions')
                      : t('globalLearnSuggestionsHint').replace('{count}', String(Math.min(sampleCount, MAX_LEARN_SAMPLES)))),
                  h('div', {
                    className: 'vpo-suggestion-list',
                    role: 'group',
                    'aria-label': t('globalLearnSuggestionsTitle').replace('{count}', String(learnSuggestion.entries.length)),
                  }, learnSuggestion.entries.map((entry) => {
                    const key = suggestionKey(entry)
                    const checked = selectedSuggestions.has(key)
                    return h('label', {
                      className: 'vpo-suggestion-option' + (checked ? ' is-selected' : ''),
                      key,
                    },
                      h('input', {
                        type: 'checkbox',
                        checked,
                        disabled,
                        onChange: () => toggleSuggestion(entry),
                      }),
                      h('span', { className: 'vpo-suggestion-checkbox', 'aria-hidden': 'true' }),
                      h('span', null, `${entry.from} → ${entry.to}`),
                    )
                  })),
                ),
              learnSuggestion.summary !== ''
                ? h('p', {
                  className: 'vpo-suggestion-summary',
                  title: learnSuggestion.summary,
                }, `${t('publishLearnSummary')} ${learnSuggestion.summary}`)
                : null,
              learnSuggestion.partial === true
                ? h('p', { className: 'vpo-learn-partial', role: 'status' }, t('globalLearnPartial'))
                : null,
            ),
            h('div', { className: 'vpo-suggestion-actions' },
              learnSuggestion.entries.length > 0
                ? h('button', {
                  type: 'button',
                  className: 'vpo-publish-btn vpo-publish-btn-primary',
                  disabled: disabled || selectedSuggestionCount === 0,
                  onClick: applyGlossarySuggestion,
                }, t('globalLearnApply').replace('{count}', String(selectedSuggestionCount)))
                : null,
              h('button', {
                type: 'button',
                className: 'vpo-publish-btn',
                disabled,
                onClick: () => {
                  setLearnSuggestion(null)
                  setSelectedSuggestions(new Set())
                  setLearnNotice(null)
                },
              }, t(learnSuggestion.entries.length > 0 ? 'globalLearnDiscard' : 'publishLearnClose')),
            ),
          )
          : null,
        h('div', { className: 'vpo-global-footer' },
          h('div', { className: 'vpo-global-footer-left' },
            h('button', {
              type: 'button',
              className: 'vpo-publish-btn',
              disabled: disabled || learnBusy !== null,
              title: t('globalTermsLearnSessionsHint'),
              onClick: runGlossaryLearnFromSessions,
            }, t(learnBusy === 'sessions' ? 'globalTermsLearningSessions' : 'globalTermsLearnSessions')),
            h('button', {
              type: 'button',
              className: 'vpo-publish-btn',
              disabled: disabled || learnBusy !== null || sampleCount === 0,
              title: t('globalTermsLearnHint'),
              onClick: runGlossaryLearn,
            }, t(learnBusy === 'samples' ? 'globalTermsLearning' : 'globalTermsLearn')),
            learnBusy !== null
              ? h('button', {
                type: 'button',
                className: 'vpo-publish-btn vpo-publish-btn-ghost',
                onClick: cancelGlossaryLearn,
              }, t('globalLearnCancel'))
              : null,
          ),
          h('div', { className: 'vpo-global-footer-right' },
            h('span', {
              className: 'vpo-global-state' + (termsDirty ? ' is-dirty' : ''),
              role: 'status',
            }, t(termsDirty ? 'globalUnsaved' : 'saved')),
            h('button', {
              type: 'button',
              className: 'vpo-publish-btn vpo-publish-btn-primary',
              disabled: disabled || !termsDirty,
              onClick: () => { void saveTerms() },
            }, t('globalTermsSave')),
          ),
        )
      )

      const recordingOn = value.recordSamples === true
      const samplesPane = h('section', {
        className: 'vpo-global-pane',
        id: 'vpo-global-pane-samples',
        role: 'tabpanel',
        'aria-labelledby': 'vpo-global-tab-samples',
      },
        h('div', { className: 'vpo-samples-toggle-row' },
          h('div', null,
            h('label', { htmlFor: 'vpo-record-samples', className: 'vpo-label' }, t('recordSamples')),
            h('p', { className: 'vpo-hint' }, t('recordSamplesHint')),
          ),
          h('label', { className: 'vpo-switch' },
            h('input', {
              id: 'vpo-record-samples',
              type: 'checkbox',
              checked: recordingOn,
              disabled,
              onChange: event => { void commit('recordSamples', event.target.checked) },
            }),
            h('span', { className: 'vpo-switch-slider' }),
          ),
        ),
        h('div', { className: 'vpo-samples-stats' + (recordingOn ? '' : ' is-dim') },
          h('div', { className: 'vpo-stat' },
            h('strong', null, String(sampleCount)),
            h('span', null, t('globalSamplesCountLabel')),
          ),
          h('div', { className: 'vpo-stat' },
            h('strong', null, String(sampleChars)),
            h('span', null, t('globalSamplesCharsLabel')),
          ),
          h('div', { className: 'vpo-stat' },
            h('strong', null, sampleCount === 0 ? '—' : formatSampleTime(latestSample)),
            h('span', null, t('globalSamplesLatestLabel')),
          ),
        ),
        recordingOn ? null : h('p', { className: 'vpo-hint' }, t('globalSamplesOffNote')),
        h('p', { className: 'vpo-privacy-line' }, t('globalSamplesPrivacy')),
        h('div', { className: 'vpo-global-footer' },
          h('div', { className: 'vpo-global-footer-left' },
            h('span', { className: 'vpo-global-state' }, t('globalSamplesLocalNote')),
          ),
          h('div', { className: 'vpo-global-footer-right' },
            h('button', {
              type: 'button',
              className: 'vpo-publish-btn',
              disabled: disabled || sampleCount === 0,
              onClick: exportSamples,
            }, t('samplesExport')),
            confirmClear
              ? h(React.Fragment, null,
                h('button', {
                  type: 'button',
                  className: 'vpo-publish-btn vpo-publish-btn-primary',
                  disabled,
                  onClick: clearSamples,
                }, t('samplesClearConfirm')),
                h('button', {
                  type: 'button',
                  className: 'vpo-publish-btn vpo-publish-btn-ghost',
                  disabled,
                  onClick: () => setConfirmClear(false),
                }, t('samplesClearCancel')),
              )
              : h('button', {
                type: 'button',
                className: 'vpo-publish-btn',
                disabled: disabled || sampleCount === 0,
                onClick: clearSamples,
              }, t('samplesClear')),
          ),
        )
      )

      const globalPanel = h('div', {
        id: 'vpo-settings-panel-global',
        role: 'tabpanel',
        'aria-labelledby': 'vpo-settings-tab-global',
      },
        h('p', { className: 'vpo-global-intro' },
          h('span', { className: 'vpo-scope-badge' },
            h('span', { className: 'vpo-scope-dot' }),
            t('globalScopeBadge'),
          ),
          h('span', null, t('globalIntro')),
        ),
        h('div', { className: 'vpo-global-tabs', role: 'tablist', 'aria-label': t('globalTabsLabel') },
          globalTabButton('prompt', t('globalTabPrompt')),
          globalTabButton('terms', t('globalTabTerms'), completeTermCount),
          globalTabButton('samples', t('globalTabSamples'), sampleCount),
        ),
        globalTab === 'prompt' ? promptPane : globalTab === 'terms' ? termsPane : samplesPane,
      )

      return h('div', { className: 'vpo-settings' },
        style,
        h('h2', null, t('title')),
        h('p', { className: 'vpo-lead' }, t('lead')),
        h('p', { className: 'vpo-usage-notice', role: 'note' }, t('usageNotice')),
        notice ? h('div', { className: 'vpo-notice ' + (notice.ok ? 'vpo-ok' : 'vpo-err'), role: 'status' }, notice.text) : null,
        !snap.writable ? h('p', { className: 'vpo-lead vpo-err' }, t('readOnly')) : null,
        h('div', { className: 'vpo-settings-tabs', role: 'tablist', 'aria-label': t('settingsTabsLabel') },
          settingsTab('basic', t('settingsTabBasic')),
          settingsTab('global', t('settingsTabGlobal')),
        ),
        section === 'basic' ? basicPanel : globalPanel,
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

    function learnErrorKey(code: LearnErrorCode): string {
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

    function InfoIcon(props: { label: string; text: string }): React.ReactElement {
      return h('button', {
        type: 'button',
        className: 'vpo-info-btn',
        'aria-label': props.label,
        title: props.text,
      }, '?')
    }

    interface SessionSuggestion {
      summary: string
      outline: string
      terms: string[]
      prompt: string
    }

    function VoicePublishDialog(props: VoicePublishDialogProps): React.ReactElement | null {
      const { t, publish } = props
      const api = props.contextsApi ?? defaultVoiceContextsApi
      const state = React.useSyncExternalStore(publish.subscribe, publish.getSnapshot, publish.getSnapshot)
      const visible = state.phase !== 'idle' && !state.hidden
      const dialogRef = React.useRef<HTMLDivElement | null>(null)
      const sessionDialogRef = React.useRef<HTMLDivElement | null>(null)
      const sessionTriggerRef = React.useRef<HTMLButtonElement | null>(null)
      const editorRef = React.useRef<HTMLTextAreaElement | null>(null)
      const [editedText, setEditedText] = React.useState('')
      const [reoptimizing, setReoptimizing] = React.useState(false)
      const [reoptNotice, setReoptNotice] = React.useState<{ ok: boolean; key: string } | null>(null)
      const [panelLayout, setPanelLayout] = React.useState<{ top: number; bottom: number; maxHeight: number } | null>(null)
      const [sessionDialogOpen, setSessionDialogOpen] = React.useState(false)
      const [sessionTab, setSessionTab] = React.useState<'outline' | 'terms' | 'prompt'>('outline')
      const [profileTick, setProfileTick] = React.useState(0)
      const [sessionBusy, setSessionBusy] = React.useState(false)
      const [sessionApplyBusy, setSessionApplyBusy] = React.useState(false)
      const [sessionSuggestion, setSessionSuggestion] = React.useState<SessionSuggestion | null>(null)
      const [sessionNotice, setSessionNotice] = React.useState<{ ok: boolean; key: string } | null>(null)
      const reoptAbortRef = React.useRef<AbortController | null>(null)
      const sessionAbortRef = React.useRef<AbortController | null>(null)
      const sessionWasOpenRef = React.useRef(false)

      React.useEffect(() => {
        if (state.phase !== 'ready') return
        setEditedText(state.text ?? '')
        setReoptNotice(null)
      }, [state.phase, state.text])

      React.useEffect(() => {
        setSessionSuggestion(null)
        setSessionNotice(null)
        setSessionDialogOpen(false)
      }, [state.sessionId])

      React.useEffect(() => {
        setSessionSuggestion(null)
        setSessionNotice(null)
      }, [state.text])

      React.useEffect(() => {
        if (visible && state.phase === 'ready') return
        reoptAbortRef.current?.abort()
        reoptAbortRef.current = null
        setReoptimizing(false)
        sessionAbortRef.current?.abort()
        sessionAbortRef.current = null
        setSessionBusy(false)
        setSessionApplyBusy(false)
        setSessionSuggestion(null)
        setSessionNotice(null)
        setSessionDialogOpen(false)
      }, [visible, state.phase])

      React.useEffect(() => () => {
        reoptAbortRef.current?.abort()
        sessionAbortRef.current?.abort()
      }, [])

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
          const target = event.target
          if (sessionDialogOpen) {
            const sessionDialog = sessionDialogRef.current
            if (sessionDialog !== null && target instanceof Node && sessionDialog.contains(target)) {
              event.preventDefault()
              event.stopPropagation()
              setSessionDialogOpen(false)
              return
            }
          }
          const dialog = dialogRef.current
          if (dialog === null || !(target instanceof Node) || !dialog.contains(target)) return
          event.preventDefault()
          event.stopPropagation()
          publish.dismiss(state.phase === 'ready' ? editedText : undefined)
        }
        document.addEventListener('keydown', onKeyDown, true)
        return () => document.removeEventListener('keydown', onKeyDown, true)
      }, [visible, publish, state.phase, editedText, sessionDialogOpen])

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

      React.useEffect(() => {
        if (sessionDialogOpen && state.phase === 'ready') {
          sessionDialogRef.current?.focus()
        }
      }, [sessionDialogOpen, state.phase])

      React.useEffect(() => {
        if (sessionWasOpenRef.current && !sessionDialogOpen) {
          sessionTriggerRef.current?.focus()
        }
        sessionWasOpenRef.current = sessionDialogOpen
      }, [sessionDialogOpen])

      React.useEffect(() => {
        if (sessionDialogOpen) return
        // Closing the notes dialog abandons any in-flight conversational analysis.
        sessionAbortRef.current?.abort()
        sessionAbortRef.current = null
        setSessionBusy(false)
      }, [sessionDialogOpen])

      const sessionProfile = React.useMemo(
        () => (state.sessionId === undefined ? undefined : getSessionPromptProfile(state.sessionId)),
        [state.sessionId, profileTick],
      )

      if (!visible) return null

      const title = state.phase === 'ready' ? t('publishReadyTitle') : t('publishWorkingTitle')
      const errorKey = state.error === undefined ? null : publishErrorKey(state.error)
      const canConfirm = editedText.trim() !== ''
      const canReoptimizeDirect = canConfirm && !reoptimizing
      const chipTitle = state.sessionId === undefined
        ? t('publishSessionUnavailable')
        : t(sessionProfile === undefined ? 'publishSessionChipMissing' : 'publishSessionChipConfigured')
      const sessionDialogVisible = sessionDialogOpen && state.phase === 'ready' && state.sessionId !== undefined
      const sessionData: { summary?: string; outline: string; terms: string[]; prompt: string } | undefined = sessionSuggestion ?? sessionProfile
      const sessionSummary = sessionData?.summary ?? ''
      const canApplySession = sessionSuggestion !== null
        ? sessionSuggestion.prompt.trim() !== '' && sessionSuggestion.outline.trim() !== ''
        : sessionProfile !== undefined
      const panelStyle = panelLayout === null
        ? undefined
        : { top: 'auto', bottom: `${panelLayout.bottom}px`, maxHeight: `${panelLayout.maxHeight}px` }

      const runReoptimize = (): void => {
        if (!canConfirm || reoptimizing) return
        reoptAbortRef.current?.abort()
        const controller = new AbortController()
        reoptAbortRef.current = controller
        setReoptimizing(true)
        setReoptNotice(null)
        const sessionContext = profileContext(sessionProfile)
        void api.reoptimize({
          text: editedText,
          ...(sessionContext === null ? {} : { sessionPrompt: sessionContext }),
        }, controller.signal)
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
            setReoptimizing(false)
          })
      }

      const openSessionDialog = (): void => {
        if (state.sessionId === undefined || reoptimizing) return
        sessionAbortRef.current?.abort()
        sessionAbortRef.current = null
        setSessionBusy(false)
        setSessionApplyBusy(false)
        setSessionSuggestion(null)
        setSessionNotice(null)
        setSessionTab('outline')
        setSessionDialogOpen(true)
      }

      const runSessionPrompt = (): void => {
        if (sessionBusy || sessionApplyBusy || state.sessionId === undefined) return
        sessionAbortRef.current?.abort()
        const controller = new AbortController()
        sessionAbortRef.current = controller
        setSessionBusy(true)
        setSessionSuggestion(null)
        setSessionNotice(null)
        void api.sessionPrompt({ sessionId: state.sessionId }, controller.signal)
          .then((result) => {
            if (controller.signal.aborted || sessionAbortRef.current !== controller) return
            if (result.ok) {
              setSessionSuggestion({
                summary: result.summary,
                outline: result.outline,
                terms: result.terms,
                prompt: result.prompt,
              })
              setSessionTab('outline')
            } else {
              setSessionNotice({ ok: false, key: learnErrorKey(result.code) })
            }
          })
          .catch(() => {
            if (controller.signal.aborted || sessionAbortRef.current !== controller) return
            setSessionNotice({ ok: false, key: learnErrorKey('network') })
          })
          .finally(() => {
            if (sessionAbortRef.current !== controller) return
            sessionAbortRef.current = null
            setSessionBusy(false)
          })
      }

      const applySession = (): void => {
        if (sessionApplyBusy || sessionBusy || !canApplySession || state.sessionId === undefined) return
        const sessionId = state.sessionId
        const suggestion = sessionSuggestion
        const next = suggestion !== null
          ? {
            sessionId,
            updatedAt: new Date().toISOString(),
            summary: suggestion.summary,
            outline: suggestion.outline,
            terms: suggestion.terms,
            prompt: suggestion.prompt,
          }
          : sessionProfile
        if (next === undefined) return
        setSessionApplyBusy(true)
        setSessionNotice(null)
        if (suggestion !== null) {
          if (!saveSessionPromptProfile(next)) {
            setSessionNotice({ ok: false, key: 'publishSessionSaveFailed' })
            setSessionApplyBusy(false)
            return
          }
          setSessionSuggestion(null)
          setProfileTick(value => value + 1)
        }
        const sync = typeof api.syncSessionContext === 'function'
          ? api.syncSessionContext({
            sessionId: next.sessionId,
            context: { prompt: next.prompt, outline: next.outline, terms: next.terms },
          })
          : Promise.resolve({ ok: true as const })
        void sync.then((result) => {
          setSessionNotice(result.ok
            ? { ok: true, key: 'publishSessionApplied' }
            : { ok: false, key: 'publishSessionSyncFailed' })
        }).catch(() => {
          setSessionNotice({ ok: false, key: 'publishSessionSyncFailed' })
        }).finally(() => {
          setSessionApplyBusy(false)
        })
      }

      const sessionTabButton = (
        id: 'outline' | 'terms' | 'prompt',
        label: string,
      ): React.ReactElement => h('button', {
        type: 'button',
        role: 'tab',
        'aria-selected': sessionTab === id,
        className: 'vpo-session-tab' + (sessionTab === id ? ' active' : ''),
        onClick: () => setSessionTab(id),
      }, label)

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

      if (sessionDialogVisible) {
        return createPortal(
          h('div', { className: 'vpo-publish-root', role: 'presentation' },
            h('style', { dangerouslySetInnerHTML: { __html: CSS } }),
            h('div', {
              ref: sessionDialogRef,
              className: 'vpo-session-dialog',
              role: 'dialog',
              'aria-label': t('publishSessionDialogTitle'),
              tabIndex: -1,
              style: panelStyle,
            },
              h('div', { className: 'vpo-session-head' },
                h('div', { className: 'vpo-session-title-wrap' },
                  h('span', { className: 'vpo-session-eyebrow' }, t('publishSessionEyebrow')),
                  h('h2', { className: 'vpo-session-title' },
                    t('publishSessionDialogTitle'),
                    h('span', {
                      className: 'vpo-session-badge' + (sessionProfile === undefined ? '' : ' is-configured'),
                    }, t(sessionProfile === undefined ? 'publishSessionBadgeMissing' : 'publishSessionBadgeConfigured')),
                  ),
                ),
                h('button', {
                  type: 'button',
                  className: 'vpo-publish-btn vpo-publish-btn-ghost',
                  onClick: () => setSessionDialogOpen(false),
                }, t('publishSessionClose')),
              ),
              h('div', { className: 'vpo-session-body' },
                sessionSuggestion !== null
                  ? h('p', { className: 'vpo-session-preview-note' }, t('publishSessionPreviewNote'))
                  : null,
                sessionSummary !== ''
                  ? h('p', {
                    className: 'vpo-publish-summary',
                    title: sessionSummary,
                  }, `${t('publishLearnSummary')} ${sessionSummary}`)
                  : null,
                sessionBusy
                  ? h('div', {
                    className: 'vpo-publish-progress',
                    role: 'progressbar',
                    'aria-label': t('publishSessionRunning'),
                  })
                  : null,
                sessionNotice !== null
                  ? h('p', {
                    className: sessionNotice.ok ? 'vpo-publish-success' : 'vpo-publish-error',
                    role: sessionNotice.ok ? 'status' : 'alert',
                  }, t(sessionNotice.key))
                  : null,
                sessionData !== undefined
                  ? h(React.Fragment, null,
                    h('div', {
                      className: 'vpo-session-tabs',
                      role: 'tablist',
                      'aria-label': t('publishSessionTabsLabel'),
                    },
                      sessionTabButton('outline', t('publishSessionTabOutline')),
                      sessionTabButton('terms', t('publishSessionTabTerms')),
                      sessionTabButton('prompt', t('publishSessionTabPrompt')),
                    ),
                    sessionTab === 'outline'
                      ? h('div', { className: 'vpo-session-panel', role: 'tabpanel' },
                        h('h3', null, t('publishSessionOutline')),
                        h('pre', { className: 'vpo-session-text' }, sessionData.outline),
                      )
                      : sessionTab === 'terms'
                        ? h('div', { className: 'vpo-session-panel', role: 'tabpanel' },
                          h('h3', null, t('publishSessionTerms')),
                          sessionData.terms.length === 0
                            ? h('p', { className: 'vpo-publish-hint' }, t('publishSessionNoTerms'))
                            : h('ul', null, sessionData.terms.map(term =>
                              h('li', { key: term }, term))),
                        )
                        : h('div', { className: 'vpo-session-panel', role: 'tabpanel' },
                          h('h3', null, t('publishSessionPromptPreview')),
                          h('pre', { className: 'vpo-session-text' }, sessionData.prompt),
                        ),
                  )
                  : sessionBusy
                    ? null
                    : h('p', { className: 'vpo-session-empty' }, t('publishSessionEmpty')),
              ),
              h('div', { className: 'vpo-session-foot' },
                h('span', { className: 'vpo-publish-hint' }, t('publishSessionDialogHint')),
                h('div', { className: 'vpo-session-foot-actions' },
                  h('button', {
                    type: 'button',
                    className: 'vpo-publish-btn',
                    disabled: sessionBusy || sessionApplyBusy || state.sessionId === undefined,
                    onClick: runSessionPrompt,
                  }, t(sessionBusy
                    ? 'publishSessionRunning'
                    : (sessionData === undefined ? 'publishSessionAction' : 'publishSessionRegenerate'))),
                  h('button', {
                    type: 'button',
                    className: 'vpo-publish-btn vpo-publish-btn-primary',
                    disabled: sessionBusy || sessionApplyBusy || !canApplySession,
                    onClick: applySession,
                  }, t('publishSessionApply')),
                ),
              ),
            ),
          ),
          document.body,
        )
      }

      return createPortal(
        h('div', { className: 'vpo-publish-root', role: 'presentation' },
          h('div', {
            ref: dialogRef,
            className: 'vpo-publish-dialog',
            role: 'dialog',
            'aria-label': title,
            tabIndex: -1,
            style: panelStyle,
            onKeyDown: onDialogKeyDown,
          },
            h('style', { dangerouslySetInnerHTML: { __html: CSS } }),
            h('div', { className: 'vpo-publish-header' },
              h('h2', { className: 'vpo-publish-title' }, title),
              InfoIcon({
                label: t('publishHelpLabel'),
                text: t(state.phase === 'ready' ? 'publishReadyHint' : 'publishWorkingHint'),
              }),
            ),
            h('div', { className: 'vpo-publish-body' },
              state.phase === 'ready'
                ? h(React.Fragment, null,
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
                      onClick: runReoptimize,
                    }, t(reoptimizing ? 'publishReoptimizing' : 'publishReoptimizeDirect')),
                    h('button', {
                      ref: sessionTriggerRef,
                      type: 'button',
                      className: 'vpo-session-chip',
                      disabled: reoptimizing || state.sessionId === undefined,
                      title: chipTitle,
                      'aria-label': chipTitle,
                      onClick: openSessionDialog,
                    },
                      h('span', {
                        className: 'vpo-session-chip-dot' + (sessionProfile === undefined ? '' : ' is-configured'),
                        'aria-hidden': 'true',
                      }),
                      t('publishSessionChip'),
                    ),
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
                )
                : h(React.Fragment, null,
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
        normalizeLocalStorage()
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
            inject: () => ({ form, contextsApi: createVoiceContextsApi() }),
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
            const contextsApi = createVoiceContextsApi()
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
            const sampleRecorder: SampleRecorder = {
              record(input) {
                try {
                  return addVoiceSample({
                    ...(input.sessionId === undefined ? {} : { sessionId: input.sessionId }),
                    raw: input.raw,
                    optimized: input.optimized,
                    optimization: input.optimization,
                  })?.id
                } catch {
                  return undefined
                }
              },
              markFinal(sessionId, text, source) {
                try { markVoiceSamplesFinal(sessionId, text, source) } catch { /* local recording is best-effort */ }
              },
            }
            const subscribeUserMessages = (sessionId: string, listener: (text: string) => void): (() => void) => {
              try {
                const binding = sessions.binding?.(sessionId)
                const source = binding?.eventSource
                if (source === undefined || typeof source.subscribe !== 'function') return () => {}
                return source.subscribe(() => {
                  try {
                    const change = source.getSnapshot()?.change
                    if (change?.kind !== 'append' || !Array.isArray(change.entries)) return
                    for (const message of extractSentUserMessages(change.entries)) listener(message.text)
                  } catch {
                    // Observing sent messages is best-effort; never disturb the conversation.
                  }
                })
              } catch {
                return () => {}
              }
            }
            const beforeTranscribe = async (sessionId: string | undefined): Promise<void> => {
              if (sessionId === undefined) return
              const profile = getSessionPromptProfile(sessionId)
              try {
                await contextsApi.syncSessionContext({
                  sessionId,
                  context: profileContext(profile),
                })
              } catch {
                // Session context is best-effort; transcription still uses the global config.
              }
            }
            let bridge: PublishBridge
            try {
              bridge = createPublishBridge({
                speech,
                sessions,
                conversation,
                currentSessionId,
                shouldTrack,
                sampleRecorder,
                subscribeUserMessages,
                beforeTranscribe,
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
