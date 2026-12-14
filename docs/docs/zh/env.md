# 环境变量

这份清单对应 `.github/workflows/deploy.yml`。在 GitHub 仓库的 **Settings → Secrets and variables → Actions** 中设置。若是首次安装，请先看[部署步骤](./guide/deploy)。

## Secrets

| 名称 | 作用 |
| --- | --- |
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare 账号 ID |
| `CLOUDFLARE_API_TOKEN` | 部署时管理 Workers、Pages、D1、R2 和桶的公共访问设置 |
| `JWT_SECRET` | 签发会话、签名媒体链接并保护存储凭据。新站建议使用至少 32 个随机字符，升级时保留原值 |
| `SETUP_TOKEN` | 无预设管理员的新站在 `/admin/` 创建首个管理员时使用。生产环境必须配置安装密钥才能使用该向导 |
| `ADMIN_PASSWORD` | 可选。配置后使用部署密钥管理指定超级管理员，跳过安装向导。密码变更后旧会话失效 |
| `ADMIN_USERNAME` | 与 `ADMIN_PASSWORD` 一起使用，缺省为 `admin`，也可以放在 Variables |
| `CF_TURNSTILE_SECRET` | 可选。设置后优先于后台存储的人机验证私钥。前台站点密钥和启用状态在后台配置 |

工作流只写入提供了非空值的 Worker 密钥。要撤下某个密钥，请同步检查 GitHub 和 Cloudflare Worker 的配置。只清除仓库值会保留 Worker 上的旧值。**请勿直接删除或覆盖现有站点的 `JWT_SECRET`**。轮换前需要准备凭据迁移与恢复方案。

## Variables

| 名称 | 默认值和设置 |
| --- | --- |
| `WORKER_NAME` | `shirine-server`，供 Pages 的 `SHIRINE_SERVER` 绑定使用 |
| `PAGES_NAME` | `shirine`，前台项目名称。实际访问域名以 Cloudflare 分配为准 |
| `DB_NAME` | `shirine-db`，D1 数据库名 |
| `D1_DATABASE_ID` | 留空时由部署脚本查找或创建。已有站点需与 `DB_NAME` 对应 |
| `R2_BUCKET_NAME` | `shirine-storage`，绑定为 `STORAGE`。发布时会关闭该桶的公开域名，使用博客专用桶 |
| `ALLOWED_ORIGINS` | 可选。允许的完整来源，以英文逗号分隔，填写协议、主机和可选端口，省略末尾斜杠与路径 |
| `PUBLIC_API_URL` | 默认留空。需要独立 HTTP 后端时填写 HTTPS 根地址或以 `/api` 结尾的地址，不能带账号、密码、查询或片段。此值可能出现在前台构建产物中 |
| `PUBLIC_R2_URL` | 默认留空。只用于识别并转换历史 R2 直链，已有旧域名建议放入 Secrets。无需为此打开公开访问 |

`D1_DATABASE_ID`、`PUBLIC_API_URL`、`PUBLIC_R2_URL` 都可用同名 Secret 提供。不要在任何 `PUBLIC_` 值中存放访问密钥。新增 S3 桶、OAuth 应用、邮件和短信服务均在管理后台配置。

## 本地环境

从项目根目录运行[本地开发命令](./guide/development)。可将专用开发密钥写入 `server/.dev.vars`，请勿复制生产密钥或提交此文件。

[管理 Worker 密钥](https://developers.cloudflare.com/workers/configuration/secrets/) · [迁移指南](./guide/migration) · [私有媒体存储](./guide/comments-storage)
