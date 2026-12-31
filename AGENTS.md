# AGENTS.md

本文件约束在本仓库中工作的 Agent 与维护者。本仓库是 DeepSeek Harness（DSH）插件 **SayPrompt** 的独立 pnpm workspace。

## 仓库结构

- 根目录是私有 workspace，只负责依赖、构建、测试与市场条目；真正发布的只有 `packages/dsh-voice-sayprompt/`。
- npm 包名：`dsh-voice-sayprompt`；显示名：SayPrompt（设置页为「SayPrompt 设置」/ “SayPrompt settings”）。
- 以下内部标识属于兼容契约，除非有明确的配置迁移方案，否则不要改名：
  - Cordis patch 行 id 与默认 `providerId`：`voice-prompt-optimizer`（`auto` 是官方保留值）；
  - 设置命名空间与设置页 section id：`voice-prompt-optimizer`；
  - locale 命名空间：`voice-prompt-optimizer-settings`；
  - 完成弹窗的 slot / bridge 标识（含 `voice-prompt-optimizer-publish`）；
  - `cordis.patch.yml` 中把 `voice-prompt-optimizer` 放到官方 `autoOrder` 首位的包装关系。

## 维护边界

- 本插件是官方 `speechToText` 与 `llm` 服务的薄包装：不拥有麦克风、录音、音频格式与 ASR UI，也不注册第二套识别引擎。
- 音频只交给官方 `speechToText` 选中的识别器；本插件不保存音频、不另发音频给 LLM。转写文本只发送给用户已配置的优化模型，并可能在 README 与 locale 中明确披露模型用量/费用。
- 不要在日志中打印转写原文；不要加遥测、上报或把转写文本发送到其他服务。
- 不会自动发送消息；只有用户在完成弹窗中点击「确认发送」或按 Ctrl/Cmd+Enter 时，才通过官方 `conversation.input` 提交流程发送编辑后的草稿。修改发送流程时不得绕过官方接口。
- 失败、超时、空结果、超长结果或保真校验最终失败时回退优化前文本；术语表本地替换与可选的本地口头禅清理仍需生效。修改优化流程时保持这些兜底行为与测试。
- 配置字段、默认值、范围与 volatile 更新行为由 `src/config.ts` 的 Config schema 和设置页共同定义；变更时必须同步 `README.md`、locale 描述与测试。
- 必须兼容 `packages/dsh-voice-sayprompt/package.json` 中 `engines.dsh` 声明的 DSH 版本。官方 `speechToText` 是实验性接口，DSH 升级后先跑完整测试并回归加载、识别器自动选择、设置读取与完成弹窗。
- 保持 `locale/en.json`、`locale/zh.json`、`README.md`、`UPGRADE-CHECKLIST.md` 与当前显示名和用户可见行为一致。

## 开发与检查

需要 Node.js 22+、pnpm 11。仓库只有一个根锁文件 `pnpm-lock.yaml`。

```bash
pnpm install
pnpm typecheck
pnpm test
```

- 提交前必须通过 typecheck 与全部 Vitest 测试（含 jsdom 设置页与弹窗交互测试）。
- `dist/` 由 `scripts/build-package.mjs` 生成，不入库；不要手改或提交 `dist/`。
- 运行时依赖只有 `@deepseek-ai/schemastery`（MIT）；React / ReactDOM 由 DSH 客户端提供，不得打进 bundle。不要无理由引入新依赖或把官方包改到不兼容的版本。
- 保持 TypeScript 严格检查与现有代码风格；与核心行为相关的改动必须补充测试。

## 开源与隐私卫生

- 禁止提交个人绝对路径（如 `/Users/...`）、个人邮箱、Token、Cookie、密钥、公司/内部业务信息或本地调试记录。
- Git 提交作者与提交者使用仓库本地配置的 GitHub noreply 邮箱；不要使用个人邮箱提交。
- 本地调试信息、个人发布命令与本机链接只放在 `.local/`。该目录已被 `.gitignore` 忽略，也不会进入 npm 包；不要强制提交，不要把它加入发布 `files`。
- 发布白名单是 `packages/dsh-voice-sayprompt/package.json` 的 `files`。新增文件前确认不会误发布本地内容。
- 修改用户可见的隐私边界（数据读取、发送对象、本地存储）时，必须同步更新 README 的「隐私与数据」、locale 描述与 CHANGELOG。

## 发布前检查清单

发布前按顺序逐项完成；任何一项失败或未确认，都不得进入下一步。必须区分「构建通过」「已暂存到 npm」「已批准公开」三种状态，未执行 `stage approve` 前不要对外称已发布。

### 1. 范围与行为审计

- [ ] 明确目标版本号与变更范围；用 `git status`、`git diff` 复核所有改动，确认没有无关改动、调试残留或未提交文件。
- [ ] 复核原有核心链路未被破坏：官方语音输入包装与 `autoOrder`、识别器选择、优化与回退、完成浮层的确认发送/暂不发送/重新优化、设置读写、会话资料、术语表与本机存储。
- [ ] 新增能力必须具备失败、超时、空结果、超长、缺少权限或宿主 API 不可用时的回退/降级路径；不改变「不会自动发送」的边界。
- [ ] 不新增遥测，不在日志中打印转写原文，不保存音频，不把音频发给 LLM；模型调用次数、发送内容或本地存储变化必须如实写入文档。
- [ ] 重构不得悄悄改变行为；涉及 UI 交互、官方接口或兼容边界的改动，要在 `UPGRADE-CHECKLIST.md` 增加对应回归项。

### 2. 版本、文档与文案

- [ ] 修改 `packages/dsh-voice-sayprompt/package.json` 的版本号，并同步 `packages/dsh-voice-sayprompt/CHANGELOG.md`（日期、用户可见行为、模型用量/隐私变化）。
- [ ] 同步 `packages/dsh-voice-sayprompt/README.md` 的功能说明、用法、配置表、隐私与数据、已知限制；配置字段、默认值、范围或 volatile 行为变化时，同时更新 `src/config.ts`、设置页、`cordis.patch.yml` 注释与测试。
- [ ] 同步双语 UI：新增或修改的文案必须同时更新 `src/client.ts` 中的中文和英文字典；`locale/en.json`、`locale/zh.json` 中的插件标题/描述也要跟随用户可见行为更新，不能只改一边。
- [ ] 检查旧行为的过期文案（包括 README、CHANGELOG、升级清单、UI hint、locale 元数据、市场条目），确保与最终实现一致；特别是配置项名称、默认值、回退条件、隐私范围、只读/降级说明和模型调用次数。
- [ ] 涉及隐私边界、数据读取/发送对象、本地存储或模型调用次数变化时，必须更新 README 的「隐私与数据」、locale 描述和 CHANGELOG。
- [ ] 更新 `UPGRADE-CHECKLIST.md` 的适用插件版本和本轮新增/变更的回归项；仓库地址、包名或显示名变化时，同步 `package.json` 的 `repository`/`homepage`/`bugs` 和 `market/awesome-dsh-plugin/` 下的条目文件名、`url`、`name` 与中英文描述。
- [ ] 检查 `git diff --check` 通过，且改动中没有个人绝对路径、个人邮箱、Token、Cookie、密钥、公司/内部信息或本地调试记录。

### 3. 构建、测试与打包检查

在最后一次源码或配置修改之后执行：

```bash
cd <workspace-root>
pnpm install --frozen-lockfile
pnpm typecheck
pnpm build
pnpm test
git diff --check
```

- [ ] TypeScript 严格检查通过（源码与测试两套 tsconfig）。
- [ ] 全部 Vitest 测试通过；核心行为、配置、隐私、状态机或 UI 改动必须有新增或更新的测试，且失败/回退路径有覆盖。
- [ ] 构建成功；确认 `dist/index.js`、`dist/client.js` 及新增的 Host 模块由最终代码重新生成（不要手改或提交 `dist/`）。
- [ ] 在 `packages/dsh-voice-sayprompt/` 执行 `npm pack --dry-run`（会触发 `prepack` 构建），确认包名、版本号与 tarball 文件清单：只允许 `dist/`、`cordis.patch.yml`、`locale/`、`icon.svg`、`README.md`、`LICENSE`、`CHANGELOG.md`、`UPGRADE-CHECKLIST.md`。
- [ ] 确认 tarball 不含 `src/`、`test/`、`.local/`、`node_modules/`、缓存、日志、凭据、绝对路径或其他本地文件；发布 `files` 白名单有变化时特别复核。
- [ ] 确认最终改动的检查结果对应当前 HEAD；检查构建、测试或打包过程中没有留下未跟踪缓存/临时文件（例如 `.pnpm-store/`、`.tgz`），发布前 `git status --short` 应为空。

### 4. Git 提交与推送

- [ ] 提交作者与提交者使用仓库本地配置的 GitHub noreply 邮箱。
- [ ] 发布提交包含版本号、CHANGELOG、README、locale、升级清单、市场条目、测试以及所有源码改动，且没有把 `.local/`、凭据或构建缓存加入版本库。
- [ ] 先推送发布提交到远程发布分支并确认同步：`git push origin main`（或当前发布分支）后，`git status -sb` 不显示领先/落后远程。
- [ ] 记录发布提交哈希；如推送失败，先解决远程/权限问题，不要跳过推送直接发布 npm。

### 5. npm 登录与 staged publishing

- [ ] 在 `packages/dsh-voice-sayprompt/` 确认 npm 登录状态：`npm whoami` 成功且账号有发布权限。若返回 401/E401、token 失效或需要 OTP，停止发布并让维护者执行 `npm login`；不要把 token 发到聊天、写进仓库、屏幕输出或日志。
- [ ] 如果 npm 全局 cache/log 目录不可写，仅在当前命令中通过环境变量使用可写临时目录（例如 `npm_config_cache=/tmp/... npm_config_logs_dir=/tmp/...`），不要修改全局配置，也不要把临时目录带进提交。
- [ ] 从包目录执行 `npm pack --dry-run` 复核最终 tarball，再执行 staged publish（本机 npm `< 11.15.0` 时使用 `npx npm@11.15.0`）：

  ```bash
  cd packages/dsh-voice-sayprompt
  npm pack --dry-run
  npx npm@11.15.0 stage publish --access public
  npx npm@11.15.0 stage list
  npx npm@11.15.0 stage view <stage-id>
  ```

- [ ] 确认 `stage publish` 输出中的包名、版本、tarball 大小/文件数与本地 `npm pack --dry-run` 一致；`stage publish` 会自动触发 `prepack` 构建，不要从 workspace 根发布私有包。
- [ ] 不要把直接 `npm publish --access public` 作为标准流程（它会要求 OTP）；不要使用未经验证的旧版本号发布。
- [ ] 只有维护者执行 `npx npm@11.15.0 stage approve <stage-id>`（需要 2FA）或在 npmjs.com 批准后，版本才公开；在批准前只报告「已暂存」，不要声称已经发布。
- [ ] 批准后验证公开结果：`npm view dsh-voice-sayprompt version dist-tags` 显示目标版本且 `latest` 指向它；在隔离 profile 中安装目标版本，回归插件加载、设置页、识别器自动选择、完成浮层和基本语音流程。

## 发布与市场条目

以下为发布命令、staged publishing 细节与市场条目的操作补充；发布前仍须逐项完成上一节清单。

- 版本号在 `packages/dsh-voice-sayprompt/package.json` 修改，并同步更新 `packages/dsh-voice-sayprompt/CHANGELOG.md`。
- 发布前在包目录执行 `npm pack --dry-run`（会触发 `prepack` 构建），确认包内只包含 `dist/`、`cordis.patch.yml`、`locale/`、`icon.svg`、README、LICENSE、CHANGELOG、UPGRADE-CHECKLIST。
- npm 使用 staged publishing 作为标准发布流程，需要 npm CLI `>= 11.15.0`（`npm stage publish`）。本机 npm 较旧时可从包目录通过 `npx npm@11.15.0 ...` 临时执行；不要从 workspace 根发布私有包。

  ```bash
  cd packages/dsh-voice-sayprompt
  npm pack --dry-run
  npx npm@11.15.0 stage publish --access public
  npx npm@11.15.0 stage list
  npx npm@11.15.0 stage view <stage-id>
  npx npm@11.15.0 stage approve <stage-id>   # 批准需要维护者 2FA
  npx npm@11.15.0 stage reject <stage-id>
  ```

  `stage publish` 只把版本送入 npm 暂存区，**不需要 2FA/OTP**，也不会立即公开可安装；维护者需在 npmjs.com 或 CLI 中执行 `stage approve`（批准这一步需要 2FA），之后该版本才正式发布。不要使用直接 `npm publish --access public` 作为标准流程（它会要求 OTP）。
- 仓库地址或包名变化时，同步更新包 `package.json` 的 `repository` / `homepage` / `bugs`，以及 `market/awesome-dsh-plugin/` 下的条目文件名、`url` 与 `name`。
- 市场条目的中英文描述保持准确、简洁，不夸大功能。
