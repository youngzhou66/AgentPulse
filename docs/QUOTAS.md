# 订阅额度与重置

| 来源 | 采集路径 | 刷新方式 |
| --- | --- | --- |
| Codex | 会话日志 token_count.rate_limits | 每个来源、limit_id、时间窗采用最近有效记录。客户端活动时才会更新 |
| Antigravity | 官方 agy usage --json | 面板打开时按需查询，最短间隔 120 秒。成功快照写入用户本地目录 |

Codex 的 used_percent 已是已用百分比，resets_at 使用 Unix 秒。反重力按 command.data.groups[].buckets[] 分池，已用百分比为 (1 − remaining_fraction) × 100，reset_time 使用带时区时间。页面按设备本地时间显示。无百分比的计数配额暂不展示。共享池不拆分到具体模型。没有快照、快照失效或 CLI 出错时请检查采样时间，不推测余量。

## CLI

[官方安装说明](https://antigravity.google/docs/install/) · [用量命令](https://antigravity.google/docs/cli/commands/usage/)

建议使用支持结构化输出的新版 CLI，开发验证使用 1.6.2。先在终端验证 `agy usage --json`。Windows 默认查找 %LOCALAPPDATA%\agy\bin\agy.exe。其他位置请在启动服务前将 AGENTPULSE_AGY 设为可信可执行文件的绝对路径。服务通过此程序查询当前 CLI 登录的订阅，桌面账号和 CLI 账号可能不同。API Key 计费不一定有订阅信息。面板不会自动安装 CLI 或执行登录。

如需只读本地文件，在 PowerShell 中运行

```powershell
$env:AGENTPULSE_OFFLINE = '1'
node server.cjs
```

额度历史按池、重置点和 10 分钟时间桶保留最后一条，显示近 90 天。Codex 从历史日志恢复。反重力从首次成功采样开始，本机保存到 %LOCALAPPDATA%/AgentPulse/quota-history.json，未定义 LOCALAPPDATA 时在 ~/.local/share/AgentPulse 下。文件仅含来源、额度组、周期、已用比例、采样和重置时间。过期记录在下次成功写入时移除。停止服务后可删除该文件清空反重力历史。离线模式不读取线上额度。同一 Codex 目录切换账号后无法可靠区分，使用不同目录的快照也可能来自同一订阅。禁止将各个窗口或账号百分比直接相加。Codex 独立订阅与反重力中标有 GPT 的共享池分开展示。
