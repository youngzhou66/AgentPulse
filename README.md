# AgentPulse

A local-first dashboard for Antigravity, DeepSeek Desktop and Codex sessions, tokens, subagents and subscription resets.

在一个页面查看模型调用、非缓存输入、缓存读取和输出，追踪子会话与后台任务。默认每三秒读取一次本机日志。运行时仅使用 Node.js 内置模块。

## 启动

建议安装 Node.js 24 LTS（DeepSeek 压缩日志需要 22.15+ 的 Zstandard 支持）。Windows 可双击 Start.cmd。也可以在项目根目录运行以下命令。

```sh
node server.cjs
```

访问 [本机面板](http://127.0.0.1:47631/)。关闭启动窗口或按 Ctrl+C 停止。Windows 是当前验证平台。运行 `node check.cjs` 可执行合成样本检查，并在本机存在 Codex 日志时核对线程总量。

## 读懂数字

- 订阅卡片统一按 5 小时、周额度排列，彩色条表示剩余比例。刷新失败时显示上次快照时间。
- [DeepSeek 桌面端用量与费用](docs/DEEPSEEK.md) 从本地压缩日志聚合，在总览、每日历史、会话和模型中展示人民币估算。带星号的金额只覆盖可计价部分。

- 选择会话查看模型明细，点击子任务跳转，悬停最近用量查看拆分。顶部按时间和工具过滤，搜索和状态只影响列表。订阅卡片始终显示最新可用快照。
- Codex 优先用 token_usage_record，缺失时使用 token_count 累计差分。缓存从输入拆出，推理已经包含于输出。Antigravity 汇总 input_tokens、cache_read_tokens 和 output_tokens。子会话单列，不累计进父会话。
- 状态由日志事件推断。五分钟没有新进展时，进行中或等待中的任务会显示待确认。缺少结束事件时无法可靠判断进程是否退出。模型名称取自客户端日志。
- [订阅与数据来源](docs/QUOTAS.md) 解释额度刷新、隐私与缺失数据。日志来自 ~/.codex/sessions、Windows 的 %LOCALAPPDATA%/Codex-Second/home/sessions，以及 ~/.gemini/antigravity/brain 下的 transcript.jsonl。

## 隐私和贡献

服务只绑定 127.0.0.1，页面展示会话首句、工作目录名、会话 ID 和用量。同机程序可能访问，勿转发端口或分享未脱敏截图。无需向项目提供任何 API 密钥。默认仅显示本地快照。点击「刷新反重力额度」才通过官方 CLI 联网。可选自动刷新，默认间隔 30 分钟，支持 15、30、60 分钟。请只用合成数据提交问题和测试。

[协作规范](AGENTS.md) · [路线图](ROADMAP.md) · [交接](HANDOFF.md) · [变更记录](CHANGELOG.md) · [MIT](LICENSE)

展开「历史统计」按日期、工具或模型回看 Token，切到「额度快照」查看近 90 天采样。Codex 可从现有日志回溯，反重力快照从本机采集开始。历史用量不会上传。
