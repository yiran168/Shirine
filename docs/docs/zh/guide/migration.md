# Shirine 升级与迁移指南

前台由 Astro SSR 和 Svelte 5 渲染，部署在 Cloudflare Pages。Worker 通过 D1 存储文章、评论、用户、积分及站点设置，通过 R2 绑定或私有 S3 兼容桶读写媒体。

## 1. 确认部署目标并备份

升级前请备份 D1，记录现有的数据库 ID、Worker 名称、Pages 项目名和 R2 桶名。保留原有的 `JWT_SECRET`。除登录签名外，存储凭据的加密也使用此密钥，直接替换会导致已有凭据无法解密。

在 GitHub 仓库的 **Settings → Secrets and variables → Actions** 中核对以下配置。不要将令牌、密码或实际桶域名提交到公开仓库。

| 设置 | 用途 |
| --- | --- |
| `CLOUDFLARE_API_TOKEN`、`CLOUDFLARE_ACCOUNT_ID` | 部署 Cloudflare 资源和核验 R2 公共访问状态 |
| `JWT_SECRET` | 新站使用至少 32 个随机字符，升级时保留原值 |
| `ADMIN_USERNAME`、`ADMIN_PASSWORD` | 使用部署密钥管理超级管理员时填写。沿用现有超级管理员的用户名。密码轮换后需重新登录 |
| `SETUP_TOKEN` | 未设置管理员密码的新站可用一次性安装密钥在 `/admin/` 初始化。已有站点无需再次初始化 |
| `DB_NAME`、`D1_DATABASE_ID` | 已有站点指定原 D1 数据库，避免指向空库 |
| `WORKER_NAME`、`PAGES_NAME`、`R2_BUCKET_NAME` | 已有站点沿用原资源名称，变量放在 Actions 的 Variables 中 |
| `PUBLIC_API_URL` | 可选，独立后端的 HTTPS API 地址。默认采用同源代理和 Worker 服务绑定 |
| `PUBLIC_R2_URL` | 可选，旧图片曾使用的域名，仅用于识别并转换旧链接 |
| `CF_TURNSTILE_SECRET` | 可选，Turnstile 私钥。站点密钥和启用状态在后台设置 |

升级到启用管理员会话校验的版本后，使用部署密码的站长需要重新登录一次。密钥管理的账号在部署配置中更改密码。普通账号和通过安装页创建的账号仍使用各自的数据库密码。若部署用户名与现有读者重名，请指定其他名称，系统会保留该读者的原有身份。

## 2. 核对媒体存储

Worker 使用 `server/wrangler.jsonc` 模板中的 `STORAGE` 绑定。使用独立的私有桶。若桶同时给其他网站提供公开服务，请先分离这些资源。自动部署会在前后端发布成功后关闭并核验目标桶的 [r2.dev 和自定义域名公共访问](https://developers.cloudflare.com/r2/buckets/public-buckets/)。

部署脚本通过 [Cloudflare 管理接口](https://developers.cloudflare.com/api/r2/buckets/domains/managed/methods/get/) 读取当前桶的历史域名。旧站如使用过自定义域名，在 **系统设置 → 历史 R2 资源域名** 中填写。浏览器通过站内短期签名地址加载媒体，无需开放源桶。已有对象不会自动复制至新桶。新增 S3 存储和切换上传目标请参阅[评论、局部登录可见与多存储桶](./comments-storage)。

## 3. 部署和迁移

现有部署需要新增 `users.workspace_access` 字段和 `discussion_reactions` 表。完整部署脚本会补齐这两项。旧管理员保留管理权限，普通用户仍无后台权限。升级后请在[用户管理](./permissions)核对协作者的权限。原有的评论点赞与新增的正文点赞独立统计。

[AI 工作台](./workbench)新增 `workbench_jobs.prepared_at` 和 `workbench_jobs.effect` 两个可空字段。完整部署会自动补齐，旧记录保留，缺失的执行详情留空。外观方案复用私有系统设置表，首次发布外观更改时建立恢复点。请先更新 API 再发布管理界面，以便旧版单张换图和新版批量换图平稳衔接。

指定审核人需要新增可空的 `post_reviews.reviewer_id`。完整部署会自动检查并补齐该字段。升级前的稿件保留原内容、状态和意见，默认不指定审核人。升级后可用管理账号打开「待我审核」核对已有稿件。

本次写作与评论更新需要在更新 Worker 前应用新版 `schema.sql`。它会新增个人暂存稿、文章历史版本、公开搜索文本和评论审核相关表。既有文章继续使用 Markdown，版本记录从更新后第一次修改开始。首次使用保留直接发布评论。检查[写作与恢复](./writing)、[评论审核](./comments-storage)和受限内容后再开放给读者。

保留原 `JWT_SECRET`。升级前已保存的 AI 密钥可在后台重新保存为加密配置。更换服务地址时请重新填写该服务的密钥。

将测试通过的代码推送至 `main`，在 GitHub Actions 中确认 **Deploy Shirine** 完成。部署脚本先解析目标 D1 数据库，再执行 `server/src/db/schema.sql`、缺失字段和一次性配置迁移。只执行建表 SQL 会遗漏旧表的字段更新。

如需在已配置上述环境变量的终端手工部署，请从项目根目录运行以下命令。

```bash
bun install --frozen-lockfile
bun run check
bun test
bun run deploy
bun scripts/secure-r2.mjs
```

最后一条命令将关闭目标桶的公共访问，运行前请确认桶名。升级后检查首页和后台，查看历史图片、音乐和受保护的相册，确认评论权限与媒体库目标。旧默认色相 315 或 320 一次性迁移到 240，其他自定义值保留。
