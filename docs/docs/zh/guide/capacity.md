# Cloudflare 容量和用量

部署前核对构建产物。上线后在 Cloudflare 控制台查看请求、CPU 时间、数据库和存储用量。一个站点的构建通过检查，仍可能因为同一账户下其他应用消耗额度而触及每日上限。

## 部署前检查

在仓库根目录安装依赖后运行以下命令。第二条命令使用第一条生成的文件。

```sh
bun run build
bun run check:cloudflare
```

| 检查对象 | 免费版参考 | 如何处理 |
| --- | --- | --- |
| [Pages 静态文件](https://developers.cloudflare.com/pages/platform/limits/) | 最多 20,000 个，单个最大 25 MiB | 看报告中的 `staticFiles` 和 `largestAsset`。把较大的音频、图片放到私有媒体库。 |
| [Worker 模块](https://developers.cloudflare.com/workers/platform/limits/) | 每个 Worker 未压缩 64 MiB | 前台渲染和 API 分开统计。同一 Worker 的所有可执行模块合计。 |
| [Pages 路由](https://developers.cloudflare.com/pages/functions/routing/) | 包含和排除规则合计 100 条，每条 100 字符 | 尽量合并相同前缀，保留静态资源和接口的正确路由。 |
| [D1](https://developers.cloudflare.com/d1/platform/limits/) | 单库 500 MB，每次 Worker 调用 50 次查询 | 单条 SQL 最多 100,000 字节，最多 100 个绑定参数，单行最大 2,000,000 字节。 |

报告中的静态资源总大小用于跟踪增长。25 MiB 指每个静态文件。仓库历史、测试、依赖目录和 GitHub Pages 文档不会合并到博客上传包。Worker 的 gzip 数字便于对比传输体积，实际限制按[未压缩的模块总量](https://developers.cloudflare.com/changelog/post/2026-09-04-increased-worker-size-limit/)计算。

容量检查还会在本地 Workers 运行时执行打包后的 API。它使用隔离的 D1 和模拟服务，验证 AI 待确认任务、私有 S3 音频上传、登录验证与批量通知。测试不会连接你的线上数据库或发送真实消息。各服务的正式凭据仍需单独配置和验证。

GitHub 构建还会核对资源引用、路由、响应头、重定向、数据库迁移语句和构建后的页面。部署脚本在上传前检查对应产物和 Worker 变量。可在 [部署指南](./deploy) 核对仓库配置。

## 上线后观察

- **概览与数据** 对站长和管理账号显示 D1 最近一次统计查询返回的 [数据库字节数](https://developers.cloudflare.com/d1/worker-api/return-object/)。以免费版 500 MB 为参考，达到 400 MB 会提醒。付费账户请以实际套餐为准。
- **Workers 和 Pages** 关注错误率、调用次数、CPU 时间和内存。免费版每天 100,000 个 Workers 请求，HTTP 请求的 CPU 时间限额为 10 毫秒。访问外部服务的等待时间与 CPU 执行时间分开计算。参见 [Workers 限额](https://developers.cloudflare.com/workers/platform/limits/)。
- **D1** 还需关注 [每日读写行数](https://developers.cloudflare.com/d1/platform/pricing/)。免费版每天读取 500 万行、写入 10 万行。访问量、索引和待处理数据都会影响实际用量。先备份，再清理不需要的历史内容。
- **媒体库** 单张图片最多 10 MiB，音频最多 50 MiB。大音频通过流式上传进入所选私有桶。桶容量、操作次数和第三方 S3 费用独立统计，请查看 [R2 计费](https://developers.cloudflare.com/r2/pricing/) 或相应服务商的账单。保持桶私有，避免将真实存储地址写入文章。详见[媒体访问与存储](./comments-storage)。

## 接近上限时

把内嵌图片换成媒体库文件，过长文章可以按章节拆分。列表和订阅源分批读取，接入自建客户端时要处理[下一批数据](./api)。同一文件被大量内容引用时，权限检查会分批核对。若无法在本次请求预算内查完，会暂时拒绝提供文件。请减少重复引用或检查后台日志，保留原有权限检查。
