# dsh-voice-sayprompt

DeepSeek Harness（DSH）插件 **SayPrompt**（`dsh-voice-sayprompt`）的独立 pnpm workspace 仓库。

- npm 包名：`dsh-voice-sayprompt`
- 插件目录：[`packages/dsh-voice-sayprompt`](packages/dsh-voice-sayprompt/README.md)
- 详细说明：[`packages/dsh-voice-sayprompt/README.md`](packages/dsh-voice-sayprompt/README.md)
- 升级回归清单：[`packages/dsh-voice-sayprompt/UPGRADE-CHECKLIST.md`](packages/dsh-voice-sayprompt/UPGRADE-CHECKLIST.md)

## 目录结构

```text
dsh-voice-sayprompt/
├── package.json          # workspace 根：私有包、统一脚本
├── pnpm-workspace.yaml   # packages/*
├── pnpm-lock.yaml        # 唯一的依赖锁文件
├── scripts/
│   └── build-package.mjs
├── tsconfig.base.json
├── market/
│   └── awesome-dsh-plugin/  # 提交到 awesome-dsh-plugin 的条目文件
└── packages/
    └── dsh-voice-sayprompt/
```

## 安装

在 DSH 的**插件**页点击**添加插件**，输入 `dsh-voice-sayprompt` 安装；或：

```bash
dsh plugin --profile <profile> add dsh-voice-sayprompt
```

安装后请在**插件 → 语音输入**中确认官方 Voice input Bundle 已启用并准备好识别器。本地开发时安装 `packages/dsh-voice-sayprompt` 目录的绝对路径。

## 开发

需要 Node.js 22+ 与 pnpm 11。

```bash
pnpm install
pnpm typecheck
pnpm build
pnpm test          # 构建并运行测试
```

## 发布

### npm staged publishing（标准流程）

1. 在 `packages/dsh-voice-sayprompt/package.json` 更新版本号，并同步更新 `CHANGELOG.md`；提交并推送代码。
2. 在包目录检查发布内容并暂存版本：

   ```bash
   cd packages/dsh-voice-sayprompt
   npm pack --dry-run          # 检查 tarball 清单（会触发 prepack 构建）
   npm login                   # 首次或 token 失效时登录有发布权限的账号
   npm stage publish --access public
   ```

   `npm stage publish` 需要 npm CLI `>= 11.15.0`。如果本机 npm 较旧，可用 `npx npm@11.15.0 stage publish --access public` 临时执行；高版本 npm 可能要求更高 Node 版本，按本机环境选择兼容版本。暂存操作**不需要 2FA/OTP**，但版本此时还不会公开可安装。

3. 查看暂存状态并等待维护者批准：

   ```bash
   npm stage list
   npm stage view <stage-id>
   npm stage approve <stage-id>   # 批准需要维护者 2FA
   npm stage reject <stage-id>    # 需要时拒绝并移除暂存版本
   ```

   也可以在 npmjs.com 的暂存发布页面审核批准。只有执行 `stage approve` 后版本才会正式发布；发布后可用 `npm view dsh-voice-sayprompt version` 确认。直接 `npm publish --access public` 会要求 OTP，不作为标准流程。

### 市场条目

提交到 DSH 插件市场的条目位于
`market/awesome-dsh-plugin/gintamamadao__dsh-voice-sayprompt--packages-dsh-voice-sayprompt.yml`；
版本变更见 [CHANGELOG](packages/dsh-voice-sayprompt/CHANGELOG.md)。
