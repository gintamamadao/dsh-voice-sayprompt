# DSH 升级检查清单 · dsh-voice-sayprompt

每次升级 **DSH**（或本插件、或官方 Voice input 相关包）后，按这份清单快速回归。
目标：5 分钟内确认官方语音输入、Prompt 优化、录音完成弹窗与确认发布都仍然可靠。

- 适用基线：DSH `0.4.0-rc.1`，插件 `0.4.0`
- 环境要求：Node.js 22+、pnpm 11
- 升级前先记录：旧 DSH 版本 → 新 DSH 版本；插件版本/提交；是否升级了 `@deepseek-ai/dsh-*` 实验性语音包
- 升级前建议先读 DSH 的升级说明，并保留上一个可用的插件版本，方便回退

## 1. 自动检查（约 1 分钟）

在仓库根目录执行：

```bash
cd /path/to/dsh-voice-sayprompt
git status --short
git log -1 --oneline
pnpm install --frozen-lockfile
pnpm typecheck
pnpm test:sayprompt
```

验收标准：

- [ ] `git status` 只有预期的升级改动（或干净）
- [ ] 类型检查通过（源码 `strict: true`）
- [ ] 构建通过，并生成 `dist/index.js`、`dist/client.js`
- [ ] 全部 Vitest 测试通过
- [ ] `dist` 中包含新的弹窗代码：搜索 `vpo-publish-dialog`、`remote:speech` 应能命中

## 2. DSH 加载检查（约 1 分钟）

在 DSH 中（或让 Agent 通过插件管理器 / `cordis_inspect` 只读检查）：

- [ ] `include:voice-prompt-optimizer`（`dsh-voice-sayprompt`）为 `enabled: true`、`fiberPhase: "active"`
- [ ] 插件管理器重载结果无 warning（`set_plugin` 启用或重新安装后）
- [ ] 「插件」页显示 **SayPrompt**，版本为 `0.4.0`（或本次升级后的版本）
- [ ] 设置侧栏仍有 **SayPrompt 设置** 页面，能读取并保存 `enabled` / `style` / `provider` / `model` / `globalPrompt` 等字段
- [ ] 实时 Client Slots 检查 `shell.overlay` 时，仍能看到 **`voice-prompt-optimizer-publish`**、`active: true`（若看不到，先刷新页面或重启 DSH 再查）

> 如果插件管理器报旧路径/模块加载错误：先确认 profile 的 `link:` 指向本仓库的 `packages/dsh-voice-sayprompt`（或已从 npm 安装），再完全退出并重启 DSH。运行中的旧 DSH 进程可能缓存了升级前的模块路径。

## 3. 官方语音与 Prompt 优化回归（约 1 分钟）

- [ ] 在「设置 → 语音输入 → 识别服务」中仍能看到 **SayPrompt**
- [ ] 自动选择仍经过本插件（`cordis.patch.yml` 仍把自己放在 `autoOrder` 第一位）
- [ ] 录一句短语音并停止：能完成识别并返回优化后的文本
- [ ] 关闭优化（或切回官方识别器）时，官方语音输入仍能正常转写，且不出现 SayPrompt 完成弹窗
- [ ] 识别/优化失败、超时或返回空内容时，回退到原始转写且不卡住
- [ ] 录音中取消，不产生消息，也不留下卡住的弹窗

## 4. 录音完成弹窗与确认发布回归（约 2 分钟，重点）

正常路径：

- [ ] 说完点击停止后，页面右上角出现非阻塞浮层 **「正在完成转录…」**，带不确定进度条；没有全屏遮罩，浮层之外的页面仍可点击
- [ ] 弹窗出现时机在录音结束后、最终文本返回前，而不是等结果回来才出现
- [ ] 转写进行中浮层不会抢走官方输入框/麦克风的焦点；此时点官方输入框可以正常输入，点官方麦克风可以开始新的录音
- [ ] 浮层底部始终停靠在官方输入卡片上方，不遮挡输入框卡片；把草稿敲成多行或添加附件把输入框撑高后，浮层随之上移（内容超出时浮层内部滚动）
- [ ] 改变窗口高度/宽度后，浮层仍保持停靠在输入框上方，不溢出屏幕
- [ ] 内容较多或窗口较矮使浮层高度受限时，只有中间内容区滚动，底部「确认发送」「暂不发送」始终可见、可点击
- [ ] 「会话上下文」列表高度保持紧凑（约 88px，约 3 条消息，超出可滚动），不再把浮层撑得过大；文本框初始高度适中
- [ ] 识别/优化完成后弹窗变为 **「转录已完成」**，显示可编辑文本域（`textarea.vpo-publish-editor`）并填入最终优化文本，焦点已在文本域
- [ ] 录入前输入框草稿已有文字时，弹窗文本域显示的是「原有草稿 + 本次语音转写」的完整合并文本，而不是只有本次转写
- [ ] 浮层打开时，官方输入框的附件、引用、斜杠命令、模型选择、麦克风都仍可点击使用；Tab 可以移出浮层到官方输入框（不再被焦点陷阱困住）
- [ ] 在浮层文本域编辑后点击官方输入框使其失焦：官方草稿同步为编辑后的文本，浮层不关闭、不发送
- [ ] 在官方输入框里修改/清空文字：浮层文本域实时跟随（浮层文本域正聚焦时以浮层输入为准）
- [ ] 浮层打开时直接点击官方麦克风再说一句：不需要先点「暂不发送」；新转写按官方语义合并进官方草稿，完成后浮层显示更新后的合并文本
- [ ] 浮层打开时通过官方输入框发送或清空草稿：浮层自动关闭
- [ ] 修改文本域内容后点 **「确认发送」**，发送的是**编辑后的文本**，不是原转录文本；官方输入框按正常流程清空；不出现重复消息或重复草稿
- [ ] 在文本域里修改后按 Enter 直接发送编辑后的文本，Shift+Enter 换行，Ctrl/Cmd+Enter 也能发送；焦点在弹窗容器上时按 Enter 也能发送
- [ ] 清空文本域（或只留空白）时「确认发送」按钮禁用，点击不会发送
- [ ] 弹窗「会话上下文」能列出当前会话里的最近用户/助手文本消息（如你上一条消息或我上一条回复），不显示工具调用/推理/注入上下文
- [ ] 勾选多个历史消息后点「结合所选上下文重新优化」：请求只包含所选消息和当前文本，按钮先禁用防重复，成功后文本域更新且可继续编辑/确认；未选消息时按钮禁用
- [ ] 不勾选任何会话上下文时，点「重新优化当前文本」可直接对弹窗内的完整文案（含原有草稿 + 语音转写）再优化一次；成功后文本域更新，失败时保留当前文本
- [ ] 输入框已有文字时，修改弹窗中合并后的完整文本并确认发送，发送的是修改后的完整文本且不丢失原有文字；暂不发送也会把编辑后的完整文本写回草稿
- [ ] 会话正在运行时点确认，按官方默认排队/发送策略处理，与手动发送行为一致

非发送路径：

- [ ] 进度中可出现「正在完成转录…」并停留；点 **「隐藏」** 或（焦点在浮层内时）按 Esc 只关闭浮层，后台转写仍完成，文本仍写入输入框
- [ ] 完成后点 **「暂不发送」** 或（焦点在浮层内时）按 Esc：浮层关闭且不发送；若文本域已修改，编辑后的文本会写回输入框草稿（保留转录前后的其他草稿内容），可继续编辑或手动发送
- [ ] 在官方输入框里按 Esc 不会被浮层拦截或关闭浮层
- [ ] 浮层打开/关闭时焦点返回合理位置，但不会从官方输入框/麦克风抢回焦点
- [ ] 弹窗显示错误提示时，文本域里已做的编辑不被重置
- [ ] 重新优化失败/超时/保真校验未通过时，弹窗保留当前文本并显示对应原因，不自动发送

异常路径：

- [ ] 转写进行中切换会话：转写被官方取消，弹窗不会卡住，也不会把文本发到新会话
- [ ] 在弹窗点确认前切换了会话：显示「当前会话已切换，请回到原会话手动发送。」并保留草稿
- [ ] 找不到当前会话：显示「找不到当前会话，请在输入框中手动发送。」
- [ ] 输入框草稿被改动导致官方插入失败且草稿为空：确认时会把弹窗中编辑后的文本写回草稿再提交
- [ ] 草稿里出现与原转录无关的新内容：确认发送会把编辑后的文本作为整个草稿替换提交（行为已写入 README 限制）
- [ ] 模拟发送失败（例如会话被移除/不可用）：弹窗显示「发送失败，请在输入框中重试。」，草稿仍在，可手动发送
- [ ] 连续点击「确认发送」不会重复提交（第一次点击后弹窗关闭/状态立即变为 idle）
- [ ] 只对发起转写时的**主会话**确认发送；侧栏子会话的录音以该输入框手动发送为准

## 5. 升级后重点检查的 DSH 契约

以下都是本插件（尤其 0.2.2 确认发布功能）依赖的点。升级后如果出现异常，优先对照官方包源码/README 检查：

- [ ] `src/client.ts` 的注入依赖仍存在：`ctx.inject(['remote:speech', 'sessions', 'conversation', 'uiSession', 'slots'], ...)`
- [ ] 官方语音 Remote 仍可通过 `remote:speech` 访问，且 `transcribe(request, signal)` 仍是服务实例上的可重定义方法
  - 当前做法：`Object.defineProperty(speech, 'transcribe', ...)` 临时包装；只观察开始/结束并原样返回结果
  - 官方 Voice input 仍在调用时动态查找 `ctx.remote.speech.transcribe`
  - 取消/卸载插件时 `dispose()` 会恢复原方法
- [ ] 官方语音输入仍把最终文本通过 `inputActions.insertText(...)` 写入输入框草稿
- [ ] `uiSession.adapter.current.getSnapshot().props.sessionId` 仍可取到当前主会话 id
- [ ] `sessions.scope(sessionId)`、`conversation.input.for(scope)` 仍可用
- [ ] `SessionInput` 仍有 `state.getSnapshot().draft`、`setDraft(text)`、`submit()`；草稿实时同步依赖可选的 `state.subscribe(listener)`，若缺失则浮层退化为仅在失焦写回与确认时读取草稿
- [ ] `shell.overlay` 仍是 root scope 的 list slot，且本插件 id `voice-prompt-optimizer-publish` 未被其他插件占用
- [ ] 官方输入卡片仍带有 `data-composer-card` 与 `data-composer-session` 属性（浮层据此避开输入框）；若缺失，浮层退回右上角并限制最大高度
- [ ] Host 仍可通过 `ctx.inject(['connection'], scope => scope.connection.fetch.register(...))` 注册 owner-only 路由 `/api/voice-prompt-optimizer/status`（GET）与 `/api/voice-prompt-optimizer/reoptimize`（POST）
- [ ] Client 仍能通过 `ctx.sessions.binding(sessionId).eventSource.getSnapshot().entries` 读取当前会话事件窗口，并把所选历史消息随同源 `fetch` 请求发给 Host（Web 与 Desktop 的 `/api` 载体均可用）
- [ ] Client 仍把 `react` / `react-dom` 作为 external，由 DSH 模块表提供
- [ ] 官方实验性语音包（`dsh-experimental-client-ui-voice-input`、`dsh-experimental-api-speech-to-text`、`dsh-experimental-speech-to-text`）的版本/接口没有变化；如变化，先检查再改本插件
- [ ] `package.json` 的 `engines.dsh` 仍覆盖新 DSH 版本；DSH 进入新版本线（如 0.5+）时需要更新范围并完整回归
- [ ] `cordis.patch.yml` 覆盖官方 `speech-to-text` 的 `autoOrder` 结构仍有效，不产生重复/冲突配置

## 6. 常见故障速查

| 现象 | 优先检查 |
|---|---|
| 录音完成后完全没有弹窗 | Client 是否加载了新 bundle（刷新/重启 DSH）；`shell.overlay` 中是否有 `voice-prompt-optimizer-publish`；控制台是否有 `publish bridge unavailable`；`remote:speech` 是否仍存在且未被包装 |
| 弹窗一直停在「正在完成转录…」 | Host 转写/模型调用是否卡住或超时；官方输入框是否仍在「转录中」；可先隐藏弹窗，用官方取消；检查模型路由/网络/API 配置 |
| 弹窗显示「转录已完成」但确认提示找不到会话/会话已切换 | `uiSession.adapter.current` 或 `sessions.scope` 结构变化；先手动在输入框发送并记录 DSH 版本 |
| 点确认提示「发送失败，请在输入框中重试」 | `conversation.input.for` / `SessionInput.submit` 变化或会话已不可用；检查官方输入框能否手动发送 |
| 弹窗出现但文本没有进入输入框 | 官方 Voice input 的 `insertText` 行为变化；本插件不会自动写官方 DOM，需检查官方语音包 |
| 浮层不跟随官方输入框的实时修改，或官方发送/清空后浮层没有自动关闭 | 检查 `SessionInput.state.subscribe` 是否仍存在；缺失时只有失焦写回与确认发送生效，可点「暂不发送」或 Esc 关闭 |
| 浮层遮住了官方输入框 | 检查官方输入卡片是否仍有 `data-composer-card` 与 `data-composer-session` 属性；先刷新页面确认已加载最新 Client bundle，若仍失效记录 DSH 版本 |
| 确认后草稿里还残留重复文本 | 官方发送成功后的清空逻辑变化；或草稿里含原转录前后其他内容时只替换了转录片段（本插件 0.2.3 起的预期行为）；检查 `conversation.input` 的 `setDraft` / `submit` 是否仍同步生效 |
| 确认发送的内容仍是原转录而不是编辑后的文本 | 检查 `publish.confirm(editedText)` 是否仍被调用、`src/publish.ts` 中草稿替换逻辑和官方 `setDraft` 是否变化 |
| 弹窗不出现或出现时机不对 | Host 是否注册 `/api/voice-prompt-optimizer/status`；当前识别服务是否实际为 SayPrompt（官方自动选择是否经过本插件）；`enabled` 是否为 true；请求里的 `providerId` 是否等于插件 `providerId`（配置自定义后需重载） |
| 弹窗看不到会话消息或提示读取失败 | `ctx.sessions.binding(sessionId)` 是否存在且 `eventSource` 可用；当前会话事件窗口是否已加载（极短会话可能还没有历史用户/助手文本消息）；看 Host/Client 控制台诊断 |
| 点「结合所选上下文重新优化」提示失败 | 检查 Host 是否注册 `/api/voice-prompt-optimizer/reoptimize`；检查 `enabled`、模型路由/网络/超时、`maxOutputChars`、保真校验；失败时当前文本会保留 |
| 插件启用失败 / `failed to import` | 先跑 `pnpm test:sayprompt` 看构建；检查 `engines.dsh`；检查 profile link 是否指向当前包目录；看插件管理器诊断 |
| 只想临时关闭确认发布功能，不影响官方语音输入 | 可在输入框手动发送；不要把本插件与官方 Voice input 一起禁用。若要彻底停用确认弹窗，可停用本插件并在语音输入里切回官方 DeepSeek / SenseVoice 识别器（官方语音输入仍可用） |

## 7. 回退方式

- 需要回退时，切回上一个可用版本（Git 历史或 npm 版本），重新执行 `pnpm build` 后在 DSH 中重载插件。
- 不想回退但暂时不想用浮层：完成时选择「暂不发送」/按 Esc/点「隐藏」，然后在输入框手动发送即可；即使不关闭浮层，官方输入框和麦克风也保持可用。
- 若确认发布功能因 DSH 升级失效，插件会在无法创建 bridge 时**只记录 warning 并跳过弹窗注册**；官方语音输入和手动发送仍可用，设置页仍可用。
