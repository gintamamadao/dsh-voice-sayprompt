# DSH 升级检查清单 · dsh-voice-sayprompt

每次升级 **DSH**（或本插件、或官方 Voice input 相关包）后，按这份清单快速回归。
目标：5 分钟内确认官方语音输入、Prompt 优化、录音完成弹窗与确认发布都仍然可靠。

- 适用基线：DSH `0.4.0-rc.2`，插件 `0.8.0`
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
- [ ] `dist` 中包含新的弹窗代码：搜索 `vpo-publish-dialog`、`vpo-session-dialog`、`remote:speech` 应能命中

## 2. DSH 加载检查（约 1 分钟）

在 DSH 中（或让 Agent 通过插件管理器 / `cordis_inspect` 只读检查）：

- [ ] `include:voice-prompt-optimizer`（`dsh-voice-sayprompt`）为 `enabled: true`、`fiberPhase: "active"`
- [ ] 插件管理器重载结果无 warning（`set_plugin` 启用或重新安装后）
- [ ] 「插件」页显示 **SayPrompt**，版本为 `0.8.0`（或本次升级后的版本）
- [ ] 设置侧栏仍有 **SayPrompt 设置** 页面，包含「基础设置 / 全局资料」分类；能读取并保存 `enabled` / `style` / `fidelityCheck` / `cleanFillers` / `provider` / `model`，并在「全局资料」保存 `globalPrompt` / `glossary` / `recordSamples`
- [ ] 实时 Client Slots 检查 `shell.overlay` 时，仍能看到 **`voice-prompt-optimizer-publish`**、`active: true`（若看不到，先刷新页面或重启 DSH 再查）

> 如果插件管理器报旧路径/模块加载错误：先确认 profile 的 `link:` 指向本仓库的 `packages/dsh-voice-sayprompt`（或已从 npm 安装），再完全退出并重启 DSH。运行中的旧 DSH 进程可能缓存了升级前的模块路径。

## 3. 官方语音与 Prompt 优化回归（约 1 分钟）

- [ ] 在「设置 → 语音输入 → 识别服务」中仍能看到 **SayPrompt**
- [ ] 自动选择仍经过本插件（`cordis.patch.yml` 仍把自己放在 `autoOrder` 第一位）
- [ ] 录一句短语音并停止：能完成识别并返回优化后的文本
- [ ] 关闭优化（或切回官方识别器）时，官方语音输入仍能正常转写，且不出现 SayPrompt 完成弹窗
- [ ] 识别/优化失败、超时或返回空内容时，回退到原始转写且不卡住
- [ ] 录音中取消，不产生消息，也不留下卡住的弹窗

## 3.1 辅助增强回归（0.7.0 新增）

- [ ] 原文对照：优化稿与优化前文本不同时，辅助行出现低对比度「原文」文字按钮；点开后在原地显示「优化前文本」和「恢复为优化前文本」，再点收起
- [ ] 点「恢复为优化前文本」后文本域变为优化前文本并显示提示；不发送、不关闭浮层；重新优化不改变原文基准
- [ ] 保真修复（正常路径）：优化稿保留全部受保护片段时不显示额外提示，也不多调用模型
- [ ] 保真修复（成功）：模拟第一次优化漏掉数字/路径，插件带缺失清单再请求同一模型一次；修复稿通过校验后采用修复稿，并显示绿色「已自动补回 N 处关键信息。」
- [ ] 保真修复（仍失败）：修复稿仍缺关键信息或修复调用超时时，回退优化前文本，并显示红色「仍有 N 处关键信息缺失，已保留优化前文本。」（超时/空结果按原逻辑回退）
- [ ] 长度闸：优化结果超过绝对上限或相对上限（约 `max(200 字, 原文 × 2.5)`）时先尝试压缩一次；仍超长则回退优化前文本；总耗时仍受 `timeoutMs` 约束
- [ ] 结构化草稿保护：输入框含 `@引用`、附件或斜杠命令时，浮层只显示本次转写片段和一行次要提示；确认发送/暂不发送只替换该片段，不丢失引用、附件或斜杠命令
- [ ] 结构化草稿降级：官方输入 API 不提供 `insertText`/选区信息，或转写期间草稿被改动导致范围无法验证时，文本域变只读并提示回到官方输入框编辑；仍可点「确认发送」发送官方草稿
- [ ] 结构化范围过期：浮层打开后官方草稿又被编辑，点确认时显示「官方输入框内容已变化，请在输入框中手动发送或重试。」，不覆盖草稿、不发送错误文本
- [ ] 本地口头禅清理：基础设置里只有一行默认未勾选的「本地清理口头禅」；开启后句首/标点后的「嗯、呃」等被本地去掉，模型回退时仍生效；「那个」等可能影响语义的词不被删除；关闭 Prompt 优化时不生效

## 3.2 调试记录与降级提示（0.8.0 新增）

- [ ] 「全局资料 → 调试记录」默认关闭；开启后完成一次 SayPrompt 转写，记录列表出现新条目，包含「识别」「优化」「浮层就绪」阶段以及成功/耗时/字符数；点击「确认发送」「暂不发送」或「重新优化当前文本」后对应阶段追加到同一条记录
- [ ] 调试记录只含阶段名、成功标志、耗时、字符数、识别器与模型 id、结果码和浮层操作，不含转写原文、优化后文本、音频、会话内容或设置值；关闭开关后不再新增记录，已有记录保留
- [ ] 「导出 JSON」可下载 `sayprompt-debug-log-*.json`；「清空记录」需两步确认，确认后 `voice-prompt-optimizer:debug-log:v1` 被移除、计数归零
- [ ] 「全局资料 → 语音样本」下方「清空会话资料与缓存」需两步确认；确认后 `voice-prompt-optimizer:session-prompts:v1` 与 `voice-prompt-optimizer:session-glossary-cache:v1` 被移除，语音样本、全局 Prompt、术语表和调试记录不受影响
- [ ] 完成浮层的桥接无法注册（例如模拟 `remote:speech` 缺失）时，设置页顶部显示「部分功能不可用」并说明语音转写、优化与手动发送仍可用；Host 路由不可用时显示对应提示

## 4. 录音完成弹窗与确认发布回归（约 2 分钟，重点）

正常路径：

- [ ] 说完点击停止后，页面右上角出现非阻塞浮层 **「正在完成转录…」**，带不确定进度条；没有全屏遮罩，浮层之外的页面仍可点击
- [ ] 弹窗出现时机在录音结束后、最终文本返回前，而不是等结果回来才出现
- [ ] 转写进行中浮层不会抢走官方输入框/麦克风的焦点；此时点官方输入框可以正常输入，点官方麦克风可以开始新的录音
- [ ] 浮层底部始终停靠在官方输入卡片上方，不遮挡输入框卡片；把草稿敲成多行或添加附件把输入框撑高后，浮层随之上移（内容超出时浮层内部滚动）
- [ ] 改变窗口高度/宽度后，浮层仍保持停靠在输入框上方，不溢出屏幕
- [ ] 内容较多或窗口较矮使浮层高度受限时，只有中间内容区滚动，底部「确认发送」「暂不发送」始终可见、可点击
- [ ] 主浮层只保留标题、可编辑文本域、「重新优化当前文本」、「会话资料」入口和底部操作栏；不再内嵌会话整理、术语表或样本记录入口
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
- [ ] 旧的「选择历史消息并结合上下文重新优化」列表已完全移除；主浮层不存在上下文选择区、「结合所选上下文重新优化」按钮、学习按钮或已保存上下文的折叠区
- [ ] 点「重新优化当前文本」可直接对弹窗内的完整文案（含原有草稿 + 语音转写）再优化一次；成功后文本域更新，失败时保留当前文本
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

本机语音样本记录（可选，默认关闭）：

- [ ] 默认 `recordSamples` 关闭：进入 SayPrompt 设置 → 全局资料 → 语音样本，开关为关闭；转写后 `localStorage` 中没有 `voice-prompt-optimizer:samples:v1`
- [ ] 在 全局资料 → 语音样本 中开启「记录本机语音样本」，设置立即保存；关闭后已有样本仍保留
- [ ] 录一条语音并发送后，语音样本页的样本数、字符数、最近记录时间更新；点「导出 JSON」能下载文件，内容包含 `raw`、`optimized`、`optimization` 和最终发送文本 `finalText`
- [ ] 分别验证浮层「确认发送」与官方输入框手动发送两条路径都能把实际发送文本写入 `finalText`
- [ ] 优化失败/回退（如超时、保真校验、无模型）时，开启记录后仍能保存 `raw` 与 `optimized: false` 及回退 `code`
- [ ] 点「清空记录」后出现「确认清空」与「取消」；点「取消」不删除；再点「确认清空」后计数归零，`localStorage` 中对应键被移除，且导出/清空按钮禁用

设置页全局资料与资料编辑（0.5.0）：

- [ ] 设置页顶部有「基础设置 / 全局资料」两个分类；基础设置仍包含开关、风格、保真、本地口头禅清理、模型、范围与超时、附加要求；`globalPrompt`、`glossary`、`recordSamples` 只在「全局资料」出现
- [ ] 全局资料页显示「所有会话生效」标识与 `全局 Prompt / 术语表 / 语音样本` 三个标签页；切换标签页不丢失未保存的全局 Prompt 或术语表草稿
- [ ] 全局 Prompt：顶部显示「当前生效的内置默认 Prompt」及当前风格（Prompt / 轻量整理），可展开查看对应内置规则，点「更换风格」回到基础设置；输入框明确标为「全局附加 Prompt（可选）」，为空时状态显示「未设置附加内容，使用内置默认 Prompt」；填写后显示「有未保存的修改」，点「保存修改」才追加；「清空」后再保存只清空附加内容，内置默认 Prompt 仍然生效
- [ ] 术语表：现有 `错词 => 正确写法` 行解析成可编辑列表，可修改、删除、添加；点「保存术语表」才写入序列化后的配置；仅一侧为空、两列相同、超过 100 条或超过 4000 字符时提示原因且不写入
- [ ] 「从最近 5 个对话整理」始终可主动触发（不依赖本机样本）：最多读取 5 个最近有效对话的完整有效文本轮次（跳过空白和 `origin: subagent` 会话；完整保留文本内容；会话读取小批量并发）；完整内容按每批约 12000 字符依次发送给已配置的优化模型，单条超长消息跨批但内容不丢失；所有批次的建议合并去重并过滤已有 `from`/`to`；每批超时预算至少 60 秒（`timeoutMs` 更大时按配置值）；分析过程中显示进度并可取消
- [ ] 「从语音样本整理建议」在本机样本数为 0 时禁用；有样本时只发送最近最多 30 条；预览显示可勾选的建议 `from → to`，无建议时不显示应用区域的应用按钮并只保留关闭
- [ ] 模拟长对话（超过 12000 字符）会分成多批完整分析，内容不被截断；某批失败时仍保留已完成批次的建议并显示部分完成提示；全部批次失败时显示本地化错误且不写入；点击「取消分析」后请求中止、进度消失且可再次触发
- [ ] 术语建议以可勾选条目展示：默认全部未选中；点击条目选中、再点一次取消选中；建议很多时列表在固定高度内滚动；未选任何条目时「应用所选（0 条）」禁用；点「应用所选（N 条）」只把选中的新 `from` 加入术语表草稿，未选中的条目不加入，不立即写入配置；仍需点「保存术语表」才写入 `glossary`
- [ ] 模拟模型分析失败（无模型路由、超时、无效输出等）：显示本地化错误，术语表草稿与已保存配置不变
- [ ] 只读配置下基础设置与全局资料所有输入/保存按钮禁用

术语整理本地缓存（0.6.0）：

- [ ] 首次「从最近 5 个对话整理」会按对话分别分析并写入 `localStorage` 键 `voice-prompt-optimizer:session-glossary-cache:v1`；再次点击且对话未变化时不再调用模型，界面提示复用了缓存
- [ ] 在某个对话追加有效消息后再整理，只重新发送该对话；其余对话直接复用本地缓存结果；没有产生建议的对话也会写入缓存，失败会话不写入
- [ ] 首次「从语音样本整理建议」后再次点击且样本未变化时不再调用模型；新增或 `finalText` 变化的样本只会发送变化的那几条，旧缓存建议仍会显示
- [ ] 清空语音样本后 `voice-prompt-optimizer:sample-glossary-cache:v1` 同时移除；缓存只包含内容指纹、摘要和术语建议，不包含对话或样本原文
- [ ] 模拟旧版超大本地数据（样本超过 80 万字符、会话资料超过 40 万字符或超过 50 个、会话缓存超过 20 万字符、样本缓存超过 10 万字符、调试记录超过 10 万字符或 100 条），重新加载插件后各键被裁剪到上限，最新记录保留，五项合计不超过 160 万字符
- [ ] 浏览器存储不可写（配额已满）时，保存会话资料会提示失败，整理缓存和语音样本写入失败不会抛出异常，已有本地数据不被清空

当前会话资料二级弹窗（0.5.0）：

- [ ] 完成浮层文本域下方有「会话资料」圆点入口：绿色表示当前会话已配置，灰色表示未配置；悬停提示已配置/未配置；没有当前会话时入口禁用并提示不可用
- [ ] 点击入口打开独立的「当前会话资料」弹窗，标注「仅当前会话生效」并显示已配置/未配置徽标；主浮层不再显示；弹窗为非模态，不铺满页面
- [ ] 已保存资料按 `提纲 / 术语 / Prompt` 三个标签页展示，一次只看一类；无资料时显示空状态且「应用到当前会话」禁用
- [ ] 点「整理当前会话」/「重新整理」：Host 读取当前会话全部有效用户/助手轮次（排除工具调用、推理、注入等），模型返回 `outline`、`terms`、`prompt` 后先按标签页预览；未点「应用到当前会话」前不修改任何已保存资料或配置
- [ ] 点「应用到当前会话」后，浏览器 `localStorage` 出现 `voice-prompt-optimizer:session-prompts:v1` 且按当前 `sessionId` 保存；弹窗提示已应用并同步；全局 `globalPrompt` 与全局术语表仍不变
- [ ] 关闭弹窗（点「关闭」或按 Esc）返回完成浮层，文本域已编辑内容保持不变；Esc 只关闭当前层：先关资料弹窗，再按一次才关闭完成浮层
- [ ] 之后在当前会话录一条语音或点「重新优化当前文本」：模型调用系统提示包含会话 `prompt`，用户内容包含 `<session_outline>` / `<session_terms>`；其他会话不携带该会话 Prompt
- [ ] 模拟无模型路由、超时、坏 JSON、无有效对话、建议过长或本地存储不可写：弹窗显示对应本地化错误，保留原已保存资料与当前文本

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
- [ ] 可选的本地样本记录仍能通过 `sessions.binding(sessionId)` 取得 `eventSource`：
  - `eventSource.subscribe(listener)` 可用；
  - 新用户消息通过 `eventSource.getSnapshot().change.kind === 'append'` 的 `entries` 到达，事件类型为 `user/message` 且 `data.source.kind === 'user'`；
  - 若该契约变化，样本仍能保存优化前/后文本，但官方输入框手动发送的 `finalText` 可能无法配对
- [ ] 若启用记录，Host 仍能通过 `speechToText` provider 的返回值携带并在 Client 桥接层剥离 `saypromptSample` 字段；官方 Voice input 仍只读取 `value.text`
- [ ] `shell.overlay` 仍是 root scope 的 list slot，且本插件 id `voice-prompt-optimizer-publish` 未被其他插件占用
- [ ] 官方输入卡片仍带有 `data-composer-card` 与 `data-composer-session` 属性（浮层据此避开输入框）；若缺失，浮层退回右上角并限制最大高度
- [ ] Host 仍可通过 `ctx.inject(['connection'], scope => scope.connection.fetch.register(...))` 注册 owner-only 路由 `/api/voice-prompt-optimizer/status`（GET，返回 `enabled` 与 `providerId`）、`/api/voice-prompt-optimizer/reoptimize`（POST）、`/api/voice-prompt-optimizer/learn`（POST，仅分析本机样本并返回建议）、`/api/voice-prompt-optimizer/glossary-from-sessions`（POST，仅在你点击「从最近 5 个对话整理」时读取最近有效对话并返回术语建议）、`/api/voice-prompt-optimizer/session-prompt`（POST，整理当前会话）与 `/api/voice-prompt-optimizer/session-context`（POST，同步当前会话上下文）；旧的 `/apply-learn` 路由已移除
- [ ] Host 仍提供 `sessionQuery.readSession(sessionId)`（返回完整 `events`），或至少 `sessions.get(sessionId).snapshotEvents()`；若两者都不可用，「整理当前会话」应只提示没有可用对话内容
- [ ] Client 在每次 SayPrompt 转写前会先 POST `session-context`，并在「重新优化」请求中携带 `sessionPrompt`；`ReoptimizeRequest` 不再包含 `messages` 字段
- [ ] Host 的 SayPrompt transcribe 仍会按 FIFO 顺序消费客户端同步的会话上下文（空上下文也占一个位置，超过 60 秒未消费的条目会被丢弃，队列上限 16）；`buildSystemPrompt`/`buildUserContent` 仍能把会话 prompt、outline 和 terms 注入模型请求
- [ ] 开启 `debugLog` 时 Host 转写结果附带的 `saypromptDebug` 元数据仍会被 Client 桥接层在返回官方 Voice input 前剥离，并记录到本机调试日志；关闭时不附带
- [ ] `/api/voice-prompt-optimizer/status` 在 `debugLog` 开启时仍返回 `debugLog: true`（关闭时省略），Client 只在开启时记录无 Host 元数据的转写失败
- [ ] Client 的设置页仍能通过 `configForms` 表单保存 `globalPrompt` 与 `glossary`；只读或写入失败时按钮禁用或显示本地化错误，不影响优化和发送
- [ ] `globalPrompt` 与 `glossary` 仍为 volatile 配置字段；通过设置页表单保存后无需重启即可在下次优化生效
- [ ] `llm.prepareCall` / `collectModelText` 仍能用于设置页与会话资料弹窗的分析请求；分析提示要求模型返回严格 JSON，解析失败只返回 `bad-output`，不打印样本原文
- [ ] 完成浮层与「会话资料」弹窗都为非模态浮层（无全屏遮罩、不拦截弹窗以外点击），Esc 只处理当前焦点所在的那一层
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
| 本机样本没有增加或导出按钮不可用 | 检查 `recordSamples` 是否已开启并保存成功；浏览器是否允许 `localStorage`（隐私模式/配额）；看设置页是否显示读写失败提示；确认转写经过 SayPrompt（选择官方识别器不会记录） |
| 样本有 `raw`/`optimized`，但 `finalText` 为空 | 检查发送是否发生在录音后 2 小时内且应用未重启；检查官方 `eventSource.getSnapshot().change.kind === 'append'` 与 `user/message` 事件是否仍存在；浮层「确认发送」会写入兜底文本 |
| 设置页「从语音样本整理建议」按钮禁用 | 本机还没有样本记录；先在 全局资料 → 语音样本 开启 `recordSamples` 并发送至少一条 SayPrompt 转写；当前会话整理不依赖本机语音样本 |
| 术语表「保存术语表」或全局 Prompt「保存修改」禁用 | 先修改内容产生未保存修改；只读配置或正在保存时也会禁用；查看页面顶部是否提示校验失败（两列必填且不同、最多 100 条 / 4000 字符） |
| 点了「应用所选」但术语表未变化 | 应用所选只把勾选的术语加入草稿；还需要点击「保存术语表」才会写入 `glossary`；未勾选任何条目时按钮禁用；查看顶部保存提示 |
| 点「从最近 5 个对话整理」提示没有可用对话 | 检查 `sessionQuery.listSessions` / `readSession` 是否可用、最近会话是否都有有效用户/助手文本（空白会话与子 agent 会话会被跳过）；查看模型路由/超时/JSON 输出 |
| 全局 Prompt 输入框为空，是否表示没设置 Prompt | 内置默认 Prompt 由基础设置 → 优化风格决定并始终生效；顶部「当前生效的内置默认 Prompt」会显示对应风格与内置规则，输入框只是可选的全局附加 Prompt |
| 会话资料弹窗提示没有可用对话或整理失败 | 检查 `sessionQuery.readSession` 或 live session 是否可读、当前会话是否有有效用户/助手文本；检查模型路由/超时/JSON 输出；应用失败时检查浏览器 `localStorage` |
| 「会话资料」入口灰色或悬停提示未配置 | 该会话还没有应用过整理结果；点击入口后整理并点「应用到当前会话」；若入口禁用，检查是否有当前会话 |
| 应用会话 Prompt 后下一次优化没有带上提纲/术语 | 检查 `localStorage` 中的 `voice-prompt-optimizer:session-prompts:v1`、当前 `sessionId` 是否匹配，以及转写前 `POST /session-context` 是否成功；重优化路径检查请求 body 的 `sessionPrompt` |
| 确认后草稿里还残留重复文本 | 官方发送成功后的清空逻辑变化；或草稿里含原转录前后其他内容时只替换了转录片段（本插件 0.2.3 起的预期行为）；检查 `conversation.input` 的 `setDraft` / `submit` 是否仍同步生效 |
| 确认发送的内容仍是原转录而不是编辑后的文本 | 检查 `publish.confirm(editedText)` 是否仍被调用、`src/publish.ts` 中草稿替换逻辑和官方 `setDraft` 是否变化 |
| 弹窗不出现或出现时机不对 | Host 是否注册 `/api/voice-prompt-optimizer/status`；当前识别服务是否实际为 SayPrompt（官方自动选择是否经过本插件）；`enabled` 是否为 true；请求里的 `providerId` 是否等于插件 `providerId`（配置自定义后需重载） |
| 点「重新优化当前文本」提示失败 | 检查 Host 是否注册 `/api/voice-prompt-optimizer/reoptimize`；检查 `enabled`、模型路由/网络/超时、`maxOutputChars`、保真校验；失败时当前文本会保留 |
| 插件启用失败 / `failed to import` | 先跑 `pnpm test:sayprompt` 看构建；检查 `engines.dsh`；检查 profile link 是否指向当前包目录；看插件管理器诊断 |
| 只想临时关闭确认发布功能，不影响官方语音输入 | 可在输入框手动发送；不要把本插件与官方 Voice input 一起禁用。若要彻底停用确认弹窗，可停用本插件并在语音输入里切回官方 DeepSeek / SenseVoice 识别器（官方语音输入仍可用） |

## 7. 回退方式

- 需要回退时，切回上一个可用版本（Git 历史或 npm 版本），重新执行 `pnpm build` 后在 DSH 中重载插件。
- 不想回退但暂时不想用浮层：完成时选择「暂不发送」/按 Esc/点「隐藏」，然后在输入框手动发送即可；即使不关闭浮层，官方输入框和麦克风也保持可用。
- 回退版本不会自动删除已保存的本地样本；如不再需要，请在回退前用「清空记录」清除，或在浏览器站点数据中删除 `voice-prompt-optimizer:samples:v1`。
- 若确认发布功能因 DSH 升级失效，插件会在无法创建 bridge 时**只记录 warning 并跳过弹窗注册**；官方语音输入和手动发送仍可用，设置页仍可用。

## 8. 验证记录（留档）

每次执行本清单后，在 `.local/upgrade-regression-<日期>.md`（本地、不提交）留一份记录，至少包含：

- 日期、执行人；
- DSH 版本（以 `cordis_inspect` 的 `Runtime.getVersion` 为准）与插件版本/提交；
- 自动检查结果：构建、typecheck、Vitest 文件数/用例数；
- 运行时检查结果：`dsh-voice-sayprompt` 的 Config 条目、`settings.section` 与 `shell.overlay` 中的本插件条目、`speechToText` 服务契约；
- 手动与语音项：实际勾选的条目，以及未执行项和原因（需要真实麦克风、真实模型调用或人工操作）；
- 未通过项、回退版本与结论。
