# DeepSeek 桌面端

使用 Node.js 24 LTS 或支持 zstdDecompressSync 的 Node.js 22.15+。本机扫描 ~/.dsh/sessions 下的 session.v4.jsonl.zstd，缺少目录时不影响其他来源。服务逐帧解压，保留未写完的尾帧供下一次刷新读取。无需向面板提供 DeepSeek 登录信息或 API Key。

## 记录口径

- 以 request/context 的渠道和模型为准，单条事件上的显式字段优先。仅统计存在 usage 的记录，包含上下文压缩调用。输入包含缓存写入，缓存读取另外累计，三项与 totalTokens 交叉校验。
- 部分会话继承了历史消息。以毫秒时间戳、事件类型、各类 Token 和消息或摘要生成本地指纹。相同记录归到最早创建的会话，避免重复相加。日志缺失或时间被改写可能影响归属。
- “DeepSeek”标签按客户端统计，包含桌面端接入的第三方渠道。未能计价的调用仍计入 Token。金额旁的星号表示部分记录没有单价。未提供 usage 的请求不计入。

## 人民币估算

按 [DeepSeek 中文公开价](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/) 2026-12-22 快照对历史调用统一折算。仅限 deepseek-official 提供的已知 Flash、Pro 标识。每百万 Token 的高峰输入、缓存读取、输出单价分别为 Flash 2、0.04、8 元和 Pro 9、0.30、27 元。空闲时段减半。各条记录先按时间计价，求和后再做显示舍入。

高峰按北京时间周一至周五 09:00–12:00、14:00–18:00 估算，排除[2026 年公布的放假日期](https://www.beijing.gov.cn/zhengce/zhengcefagui/202511/t20251104_4258873.html)。其他年份暂时只区分工作日与周末。按日志事件时间判断时段，跨时段请求可能存在误差。

这里是 API 等价估算。实际扣款还受历史调价、优惠、赠送额度、独立工具费和账单结算规则影响。未读取账户余额或云端账单。
