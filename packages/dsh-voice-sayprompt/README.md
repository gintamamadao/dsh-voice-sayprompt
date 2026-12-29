# dsh-voice-sayprompt

**SayPrompt**：一个小而专注的 DeepSeek Harness（DSH）插件（发布包名 `dsh-voice-sayprompt`）。**继续用官方 Voice input 的麦克风、录音、识别器和设置，只在转写完成后自动做一次 Prompt 优化**，再把结果交给官方语音输入写回草稿。

> 升级 DSH（或本插件、官方语音包）后，按 [UPGRADE-CHECKLIST.md](UPGRADE-CHECKLIST.md) 快速回归加载、识别优化、录音弹窗与确认发布。

参考了社区里 [dsh-voice-prompt-enhancer](https://github.com/Fishsb/dsh-voice-prompt-enhancer)、[dsh-ears](https://github.com/WizisCool/dsh-ears)、[dsh-speech-polish](https://github.com/KeinsteinNUS/dsh-speech-polish) 的做法，但走的是最小的一条路：不换麦克风、不加第二套识别引擎。

## 工作方式

```text
官方麦克风按钮 → 官方 SenseVoice / DeepSeek 识别 → 原始转写
                                                ↓
                                  术语表本地替换 + 保真校验
                                                ↓
                          已配置的 DSH 模型优化一次 Prompt
                                                ↓
                          回到官方输入框的可编辑草稿（不自动发送）
```

插件注册一个新的语音识别器选项 `voice-prompt-optimizer`（显示为「SayPrompt」）。它是官方 `speechToText` 服务的薄包装：

- 找官方识别器：默认 `baseProvider: auto` 会按官方 `speechToText` 的 `autoOrder` 顺序（`deepseek-asr` → `sensevoice-local`）选择当前可用的识别器；也可以显式指定 `sensevoice-local` 或 `deepseek-asr`。本插件的 `cordis.patch.yml` 会把自己放在官方 `autoOrder` 的最前面，所以官方语音输入的默认「自动」会先经过这个薄包装器。
- 调官方识别器：通过 `ctx.speechToText.resolve` / `ctx.speechToText.transcribe` 拿到原始转写，**不自己录音、不自己接 ASR**。
- 调 DSH 已配置的模型：使用 `ctx.llm.prepareCall` / `prepared.stream`。路由留空时用当前默认 Agent 模型，无需额外 API Key。
- 保真：`fidelityCheck` 开启时，数字、网址、邮箱、路径和文件名若在优化结果里消失，直接回退原始转写。
- 术语表：`glossary` 中 `错词 => 正确写法` 的行先做本地替换，并作为提示附给模型。
- 会话上下文与全局 Prompt：`globalPrompt` 为每次优化提供统一的角色、领域和风格方向；完成弹窗会读取当前会话中的历史消息（用户和助手的文本回复），可多选后用于重新优化。内置规则允许模型依据术语表和所选历史消息纠正明显误识别的专有名词、补全指代，但禁止凭空编造名称或写入无关内容。
- 失败回退：模型超时、报错、返回空内容或超长内容时，直接返回原始转写（已配置的术语表替换仍生效）。取消录音则按官方取消流程结束。
- 官方 Voice input 拿到的仍是最终 `text`，照常放进可编辑草稿。不会自动发送。

## 安装与启用

1. 在 DSH 的**插件**页点击**添加插件**，输入包名 `dsh-voice-sayprompt` 安装；或在终端执行：

   ```bash
   dsh plugin --profile <profile> add dsh-voice-sayprompt
   ```

   本地开发也可以安装本目录的绝对路径（`packages/dsh-voice-sayprompt`）。
2. 确认官方 **语音输入**（Voice input）Bundle 已启用，并准备好它要用的识别器。
3. 安装后，官方「自动」识别服务会先经过本插件；在 **插件 → 语音输入 → 识别服务** 的下拉和下方「当前使用」行里，会看到名称以「SayPrompt」开头的选项（后面可能带「云端识别」或「本地识别」）。
4. 点官方麦克风说话、停止。官方转写完成后，插件会自动优化 Prompt 并写回草稿。

> 想停用优化：在 **语音输入 → 识别服务** 里明确选回 `DeepSeek` 或 `SenseVoiceSmall (INT8)`，或禁用 / 卸载这个插件（会同时移除它对 `autoOrder` 的调整）。
> 如果你的 profile 已经自己覆盖了 `speech-to-text` 的 `config`，profile 层优先：请在 `autoOrder` 中手动加入 `voice-prompt-optimizer`，或在识别服务里直接选它。

## 设置页

0.2.0 起有一个 DSH 设置页「SayPrompt 设置」。它在设置侧栏中，也跟随插件行出现在 Plugins 页面。页面使用 DSH 的 `configForms` 服务读写，字段是可即时更新的 volatile 配置；保存后立即影响下一次口述，不需要重启。

- 开关：`enabled`、`fidelityCheck`
- 风格：`style`（`prompt` / `polish`）
- 模型：`provider`、`model`、`reasoningEffort`、`baseProvider`
- 范围：`timeoutMs`、`minChars`、`maxOutputChars`
- 文本：`globalPrompt`、`extraInstructions`、`glossary`

设置控件在失焦或切换选项时保存，并在页面顶部显示「已保存」或失败提示。配置仍可通过 YAML 编辑；两种方式编辑的是同一行配置。

## 录音完成后的进度与确认发布

0.2.2 起，停止录音后不再只依赖输入框工具栏的「转录中」提示：

- 官方开始调用语音识别（包括本插件的 Prompt 优化）时，页面会出现非阻塞浮层（0.4.0 起；仅当本次转写实际经过 SayPrompt 且优化启用时；切回官方识别器或关闭优化后不出现），标题为「正在完成转录…」，带不确定进度条和「隐藏」按钮；焦点在浮层内时按 Esc 也可以暂时收起。隐藏只会关闭提示，识别仍会继续，最终文本仍会写入官方输入框草稿。
- 浮层停靠在官方输入卡片上方并靠右对齐（0.4.0 起），会实时测量官方输入框的位置：输入框因附件、多行文字等变高，或窗口尺寸变化时，浮层自动上移并限制最大高度，因此不会遮住官方输入卡片。内容超出时只有中间的文本与上下文区滚动，底部操作栏固定在浮层底部，**「确认发送」「暂不发送」（转写中为「隐藏」）始终可见**。整体也更紧凑：「会话上下文」列表高度约 88px（约 3 条消息，超出可滚动），文本框最小高度降低，间距收紧。浮层不会铺满页面、没有模态遮罩，也不拦截浮层以外的点击：官方输入框、麦克风、附件、引用和斜杠命令等仍可正常使用。转写期间浮层不会抢走官方输入框或麦克风的焦点；需要时也可点「隐藏」或「暂不发送」。
- 官方语音输入把最终文本写入草稿后，浮层切换为「转录已完成」，在可编辑的文本域中展示最终文本（0.2.3 起可直接修改；焦点默认在文本域），并提供 **「确认发送」** 与 **「暂不发送」**。如果输入框草稿里原本已有文字，浮层会带上原有文字，展示「原有草稿 + 本次语音转写」合并后的完整文本。
- 浮层与官方草稿双向同步（0.4.0 起）：浮层文本域失焦时会把编辑内容写回官方草稿（不发送、不关闭；空白或未修改时不改动）；在正常展示完整合并草稿时，在官方输入框里修改或清空草稿会实时反映到浮层文本域（浮层文本域正聚焦时以浮层输入为准）。浮层打开时可以直接点击官方麦克风继续录音，不需要先点「暂不发送」：新的转写会按官方语义写入/合并到官方草稿，完成后浮层显示更新后的合并文本。官方发送或清空草稿导致草稿为空时，浮层会自动关闭。
- 弹窗提供 **「重新优化当前文本」** 按钮：不需要选择会话上下文，直接对文本域内的完整文案（包括输入框原有草稿和本次语音转写）再优化一次；文本为空或正在优化时按钮禁用。
- 弹窗的「会话上下文」区域会读取当前会话中已加载的历史消息（仅普通用户消息和助手文本回复，不含系统/工具注入、推理、工具调用或图片；最近最多 20 条，单条和总量都有字符上限），以紧凑的可滚动列表展示（高度约 88px），可勾选多个（0.3.0 起），按时间顺序作为参考发送；点击 **「结合所选上下文重新优化」** 会把当前文本和所选历史消息发送给优化模型再改写一次，成功后更新文本域，失败时保留当前文本并显示本地化原因。未选择消息时按钮禁用，不会改动文本。
- 在文本域里修改后点「确认发送」，或直接按 Enter 或 Ctrl/Cmd+Enter（Shift+Enter 换行），会通过官方 `conversation.input` 接口把编辑后的文本写回草稿并调用 `submit()`，按官方发送流程提交（在忙碌会话中遵循官方默认的排队/发送策略）。草稿里已有其他文字时，弹窗文本就是合并后的完整草稿，确认或重新优化都会按完整草稿处理；如果无法读取草稿或官方插入失败导致弹窗只显示本次转写，则确认时优先替换草稿中对应的转录片段，找不到时以编辑后的文本作为整个草稿。发送成功后草稿由官方流程清空；提交失败时官方输入框仍保留草稿并显示错误，可在输入框重试。
- 编辑内容全为空白时「确认发送」按钮禁用，不会发送；弹窗显示错误时不会清掉你正在编辑的内容。
- 点「暂不发送」或按 Esc（仅当焦点在浮层内时拦截，官方输入框里的 Esc 不受影响）关闭浮层，不自动发送；如果浮层文本已被编辑，会先把编辑后的完整文本写回草稿（空白或未修改时不改动草稿），可以继续编辑或手动发送。关闭浮层不是继续输入或再次录音的前提：浮层打开时官方输入框和麦克风一直可用。
- 确认发布以发起转写时的主会话为准；如果转写期间切换了会话或找不到会话，弹窗会提示回到原会话/输入框手动发送，不会误发到其他会话。侧栏子会话的录音请以其输入框为准。

实现位于 `src/publish.ts`（状态机、草稿同步与对官方语音 Remote 的包装）和 `src/client.ts`（React 非阻塞浮层）。它不修改官方语音输入实现，也不绕过官方发送流程。

## 配置

以下字段都有默认值，不写也可以：

| 字段 | 默认 | 说明 |
|---|---|---|
| `enabled` | `true` | 设为 `false` 时只转写，不调模型。 |
| `providerId` | `voice-prompt-optimizer` | 新识别器选项的 id，不能是 `auto`；它不是 volatile 字段，修改后需重载。 |
| `baseProvider` | `auto` | `auto` 按官方自动顺序选择；也可填 `deepseek-asr` 或 `sensevoice-local`。 |
| `style` | `prompt` | `prompt`：整理成清晰可执行的 Prompt；`polish`：只去口头禅、补标点、改明显错字。 |
| `provider` | `''` | 优化用模型的 provider；只填 `model` 或只填 `provider` 会退回默认模型。 |
| `model` | `''` | 优化用模型 id；和 `provider` 同时留空=用当前默认 Agent 模型。 |
| `reasoningEffort` | `''` | 可选；不填则交给模型/适配器默认。 |
| `timeoutMs` | `20000` | 模型调用超时（1000–180000）；超时回退到原始转写。 |
| `minChars` | `4` | 短于此长度的转写不优化（避免对「好」「嗯」之类调用模型）。 |
| `maxOutputChars` | `8000` | 优化结果超过此长度则认为异常并回退原始转写（50–30000）。 |
| `extraInstructions` | `''` | 可追加的措辞/风格要求；不会改变输出纯文本的约束。 |
| `globalPrompt` | `''` | 全局优化 Prompt：统一描述角色、领域和风格；每次优化和结合上下文重新优化都会应用，内置安全/保真/输出格式规则优先。 |
| `glossary` | `''` | 术语表：每行 `错词 => 正确写法`；最多 100 条，`#` 开头为注释。 |
| `fidelityCheck` | `true` | 数字、URL、邮箱、路径、文件名丢失时回退原文。 |

例如，想用默认模型、用轻量整理模式，并把超时缩到 12 秒，可在用户 profile 的 `cordis.patch.yml` 写一条同 id override（`config` 会整体替换，所以请保留所有要用的字段）：

```yaml
- id: voice-prompt-optimizer
  name: dsh-voice-sayprompt
  config:
    enabled: true
    baseProvider: auto
    style: polish
    provider: ''
    model: ''
    reasoningEffort: ''
    timeoutMs: 12000
    minChars: 4
    maxOutputChars: 8000
    extraInstructions: ''
    globalPrompt: ''
    glossary: ''
    fidelityCheck: true
```

改完后按 DSH 的配置重载流程应用。默认配置本身集中在项目里的 `cordis.patch.yml`。

## 隐私与边界

- **音频**：只交给官方 `speechToText` 所选的识别器；本插件不另存音频、不另发一份音频给 LLM。若官方识别器是云端 `deepseek-asr`，音频按官方的规则发往 DeepSeek 云端。
- **转写文字**：无论官方识别器是本地还是云端，都会发给你已配置的优化模型，并可能产生对应的模型用量 / 费用（优化用 route 可单独配置，默认是当前默认 Agent 模型）。本地识别只表示音频不出本机，不代表优化不联网。
- **会话上下文与全局 Prompt**：`globalPrompt` 与其它配置一样由 DSH settings 保存在 profile 配置中。会话历史消息来自 DSH 的会话事件窗口，本插件不另外保存一份；只有在完成弹窗里勾选并点击重新优化时，所选消息的文字和当前文本才会发送给优化模型；未选择消息时不会随初次识别发送。Host 只注册需要已认证 owner 权限的 `connection.fetch` 路由：`GET /api/voice-prompt-optimizer/status`（仅返回 `enabled` 与 `providerId`，用于判断是否显示弹窗）和 `POST /api/voice-prompt-optimizer/reoptimize`。
- 插件自己不会保存转写原文；失败/跳过时只通过 `console.warn` 输出原因，不打印转写原文。设置页的修改由 DSH 的 settings 服务写入 profile。
- 不会自动发送消息；只有你在弹窗里点「确认发送」（或按 Enter / Ctrl/Cmd+Enter）时，才会调用官方输入框的发送流程提交编辑后的草稿。点「暂不发送」、隐藏弹窗或直接关闭不会发送。此功能会包装官方 Client 的 `remote:speech.transcribe` 方法以获知转写起止；未改变音频/文本的数据流向。
- 这是基于官方实验性 `speechToText` 服务的第三方插件，不是 DeepSeek 官方插件。

## 已知限制

- 需要官方语音输入（Voice input）Bundle 启用；它不提供自己的麦克风/录音 UI。
- 优化完成前，官方界面会停在「转录中」状态；模型调用的等待包含在这段时间里。
- 进度弹窗只显示「正在完成转录…」这一不确定进度态，不区分「识别」与「模型优化」两个阶段（官方语音 Remote 没有暴露分段进度）。
- 浮层文本域是纯文本编辑，不含输入框中的引用/附件等结构化内容；这些能力请直接在官方输入框使用（浮层打开时官方输入框和麦克风保持可用）。草稿已有文字时会展示合并后的完整草稿文本，写回/发送通过官方 `setDraft` / `submit` 处理，草稿中引用/附件等结构化内容的行为以官方接口为准。
- 与官方草稿的实时同步依赖会话输入状态的 `state.subscribe` 接口；若某个 DSH 版本不提供该接口，浮层不会报错，只是不会自动跟随官方输入框的实时修改，失焦写回与确认发送仍按官方草稿处理。
- 如果浮层只能显示本次转写（无法读取合并草稿或官方插入失败的回退情况），它仍保持只显示转写片段，不会用官方整段草稿覆盖该片段；此时在官方输入框里的其他修改不会实时显示在浮层里，失焦写回会尽量只替换草稿中的转写片段，避免重复前后缀。
- 浮层避开官方输入框依赖官方输入卡片的 `data-composer-card` / `data-composer-session` 属性；若某个 DSH 版本移除这些属性，浮层会退回到右上角并限制为约半屏高度（仍是非模态、可点击官方输入框），但不保证始终避开输入框。
- 正常路径下弹窗会展示完整合并草稿；若无法读取草稿或官方插入因草稿变化被拒绝，弹窗会退回只展示本次转写，此时确认发送若在草稿里找不到原转录，会把编辑后的文本作为整个草稿再提交。如果草稿里同时有无关的新内容，这些内容会被替换，请先确认再发送。
- 确认发送目前按发起转写时的主会话提交；在右侧栏子会话的输入框里录音时，请以该输入框的手动发送为准。
- 初次转写做一次模型调用；在弹窗中每次点击「重新优化当前文本」或「结合所选上下文重新优化」会再调用一次模型（仍是单轮改写，不是多轮 Agent）。初次优化不会自动带入会话历史消息，需在弹窗里选择；只读取当前已加载的事件窗口中的纯文本消息，流式中的回复、工具调用/结果、图片附件和注入上下文不会进入列表；请求失败时保留当前文本并在弹窗中显示原因。
- 还没有原文对照 / 一键恢复；优化结果直接替换草稿文字。可以先依赖草稿编辑器的撤销。
- 设置页需要 Client HMR 或重新打开 dsh 后加载；通过 YAML 改字段则需要正常重载配置。

## 兼容性与验证

- 支持的 DSH 版本：`^0.3.0-rc.4 || ^0.4.0-rc.1`（见 `package.json` 的 `engines.dsh`）。
- 已验证 Host / Client 加载、识别器包装与自动选择、转写 → 模型优化 → 草稿写回链路，以及设置页的配置读写。
- 单元测试覆盖优化流程、保真回退、术语表、识别器选择、配置 schema、设置页与完成弹窗交互；测试不依赖真实麦克风或网络。
- 未包含真实麦克风录音与页面渲染的端到端 UI 自动化；官方语音输入 UI、录音与草稿/发送流程未被修改。

## 开发

源码为 TypeScript，需要 Node 22+；Host 由 `tsc` 编译，设置页 Client 由 esbuild 打包，构建产物在 `dist/`（不入库）。

```bash
cd /path/to/dsh-voice-sayprompt
pnpm install
pnpm test:sayprompt   # 构建并运行全部测试
pnpm --filter dsh-voice-sayprompt typecheck
```

文件：

- `src/index.ts`：Host 插件入口，注册语音识别器包装与就绪状态转发。
- `src/client.ts`：DSH 设置页；用 `configForms` 读写 volatile 配置。
- `src/prompts.ts`：`prompt` / `polish` 两套默认提示词。
- `src/optimizer.ts`：默认模型路由、LLM 流收集、保真校验与失败回退。
- `src/contexts.ts`：当前会话历史消息提取、路由常量与请求/响应类型。
- `src/routes.ts`：Host 侧结合会话上下文重新优化的 owner-only 路由。
- `src/context-api.ts`：Client 侧读取会话消息与调用上述路由的封装。
- `src/fidelity.ts`：保护数字、URL、路径、文件名。
- `src/glossary.ts`：术语表解析与本地替换。
- `src/selection.ts`：按官方 `autoOrder` 选择被包装的识别器，以及转发就绪状态。
- `src/config.ts`：Config schema、默认值与边界处理。
- `test/`：不依赖真实麦克风或网络的 Vitest 测试（含 jsdom 设置页交互测试）。

## License

MIT。详见 [LICENSE](./LICENSE)。
