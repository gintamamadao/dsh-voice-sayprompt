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
- 文本：`glossary`、`extraInstructions`

设置控件在失焦或切换选项时保存，并在页面顶部显示「已保存」或失败提示。配置仍可通过 YAML 编辑；两种方式编辑的是同一行配置。

## 录音完成后的进度与确认发布

0.2.2 起，停止录音后不再只依赖输入框工具栏的「转录中」提示：

- 官方开始调用语音识别（包括本插件的 Prompt 优化）时，页面会出现居中的模态弹窗，标题为「正在完成转录…」，带不确定进度条和「隐藏」按钮；按 Esc 也可以暂时收起。隐藏只会关闭提示，识别仍会继续，最终文本仍会写入官方输入框草稿。
- 官方语音输入把最终文本写入草稿后，弹窗切换为「转录已完成」，在可编辑的文本域中展示最终文本（0.2.3 起可直接修改；焦点默认在文本域），并提供 **「确认发送」** 与 **「暂不发送」**。
- 在文本域里修改后点「确认发送」（或在文本域中按 Ctrl/Cmd+Enter），会通过官方 `conversation.input` 接口把编辑后的文本写回草稿并调用 `submit()`，按官方发送流程提交（在忙碌会话中遵循官方默认的排队/发送策略）。如果草稿里转录文本前后已有其他内容，只替换转录那一段并保留前后内容；如果草稿为空或不再包含原转录，则把编辑后的文本作为整个草稿。发送成功后草稿由官方流程清空；提交失败时官方输入框仍保留草稿并显示错误，可在输入框重试。
- 编辑内容全为空白时「确认发送」按钮禁用，不会发送；弹窗显示错误时不会清掉你正在编辑的内容。
- 点「暂不发送」或按 Esc 只关闭弹窗，不改动草稿，可以继续编辑或手动发送。
- 确认发布以发起转写时的主会话为准；如果转写期间切换了会话或找不到会话，弹窗会提示回到原会话/输入框手动发送，不会误发到其他会话。侧栏子会话的录音请以其输入框为准。

实现位于 `src/publish.ts`（状态机与对官方语音 Remote 的包装）和 `src/client.ts`（React 弹窗）。它不修改官方语音输入实现，也不绕过官方发送流程。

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
    glossary: ''
    fidelityCheck: true
```

改完后按 DSH 的配置重载流程应用。默认配置本身集中在项目里的 `cordis.patch.yml`。

## 隐私与边界

- **音频**：只交给官方 `speechToText` 所选的识别器；本插件不另存音频、不另发一份音频给 LLM。若官方识别器是云端 `deepseek-asr`，音频按官方的规则发往 DeepSeek 云端。
- **转写文字**：无论官方识别器是本地还是云端，都会发给你已配置的优化模型，并可能产生对应的模型用量 / 费用（优化用 route 可单独配置，默认是当前默认 Agent 模型）。本地识别只表示音频不出本机，不代表优化不联网。
- 插件自己不会保存转写原文；失败/跳过时只通过 `console.warn` 输出原因，不打印转写原文。设置页的修改由 DSH 的 settings 服务写入 profile。
- 不会自动发送消息；只有你在弹窗里点「确认发送」（或按 Ctrl/Cmd+Enter）时，才会调用官方输入框的发送流程提交编辑后的草稿。点「暂不发送」、隐藏弹窗或直接关闭不会发送。此功能会包装官方 Client 的 `remote:speech.transcribe` 方法以获知转写起止；未改变音频/文本的数据流向。
- 这是基于官方实验性 `speechToText` 服务的第三方插件，不是 DeepSeek 官方插件。

## 已知限制

- 需要官方语音输入（Voice input）Bundle 启用；它不提供自己的麦克风/录音 UI。
- 优化完成前，官方界面会停在「转录中」状态；模型调用的等待包含在这段时间里。
- 进度弹窗只显示「正在完成转录…」这一不确定进度态，不区分「识别」与「模型优化」两个阶段（官方语音 Remote 没有暴露分段进度）。
- 弹窗文本域是纯文本编辑，不含输入框中的引用/附件等结构化内容；发送时以文本替换草稿中的转录片段，草稿里其他引用/附件内容的行为以官方 `setDraft` / `submit` 为准。
- 若官方插入因草稿变化被拒绝或草稿已不含原转录，本插件会把弹窗中编辑后的文本作为整个草稿再提交；如果草稿里同时有无关的新内容，这些内容会被替换，请先确认再发送。
- 确认发送目前按发起转写时的主会话提交；在右侧栏子会话的输入框里录音时，请以该输入框的手动发送为准。
- 一次转写只做一次模型调用（不是多轮 Agent）；失败回退目前只在 console 有原因，页面上没有「本次未优化」的提示。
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
pnpm test:voice-prompt-optimizer   # 构建并运行全部测试
pnpm --filter dsh-voice-sayprompt typecheck
```

文件：

- `src/index.ts`：Host 插件入口，注册语音识别器包装与就绪状态转发。
- `src/client.ts`：DSH 设置页；用 `configForms` 读写 volatile 配置。
- `src/prompts.ts`：`prompt` / `polish` 两套默认提示词。
- `src/optimizer.ts`：默认模型路由、LLM 流收集、保真校验与失败回退。
- `src/fidelity.ts`：保护数字、URL、路径、文件名。
- `src/glossary.ts`：术语表解析与本地替换。
- `src/selection.ts`：按官方 `autoOrder` 选择被包装的识别器，以及转发就绪状态。
- `src/config.ts`：Config schema、默认值与边界处理。
- `test/`：不依赖真实麦克风或网络的 Vitest 测试（含 jsdom 设置页交互测试）。

## License

MIT。详见 [LICENSE](./LICENSE)。
