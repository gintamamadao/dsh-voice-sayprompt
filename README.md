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

## 发布条目

提交到 DSH 插件市场的条目位于
`market/awesome-dsh-plugin/gintamamadao__dsh-voice-sayprompt--packages-dsh-voice-sayprompt.yml`；
版本变更见 [CHANGELOG](packages/dsh-voice-sayprompt/CHANGELOG.md)。
