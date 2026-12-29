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
- 失败、超时、空结果、超长结果或保真校验失败时回退原始转写；术语表本地替换仍需生效。修改优化流程时保持这些兜底行为与测试。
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
- 修改用户可见的隐私边界（数据读取、发送对象、本地存储）时，必须同步更新 README 的「隐私与边界」、locale 描述与 CHANGELOG。

## 发布与市场条目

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
