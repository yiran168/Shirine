# 本地开发

本地开发只需要 Git、Node.js 和 Bun，可先用本地 D1 和 R2 模拟环境。当前 GitHub Actions 使用 Node.js 24 与 Bun 1.4.5。以下命令从仓库根目录运行。

## 启动后端

```bash
bun install --frozen-lockfile
bun run db:migrate:local
bun run dev:server
```

安装依赖后，第二条命令在本地数据库创建表。后端监听 `http://127.0.0.1:11498`。访问 [API 健康检查](http://127.0.0.1:11498/api/health) 可以确认是否已启动。

## 启动前台和管理后台

保持后端运行，在根目录打开第二个终端。

```bash
bun run dev:client
```

打开 [博客首页](http://127.0.0.1:4321/) 和 [管理后台](http://127.0.0.1:4321/admin/)。空库会显示初始化向导。仅在回环地址且未设置 `SETUP_TOKEN` 时，安装验证密钥可留空。请使用独立的开发账号。

前端开发命令将 `SHIRINE_LOCAL_API` 设置为 `1`，同域 `/api` 连接本地 Worker。后端与建表命令都明确使用 `server/wrangler.jsonc` 和本地模式。开发密钥可以放在 `server/.dev.vars`，文件由 Git 忽略。请将测试数据、存储桶与正式环境分开。

## 模块边界与回归检查

- 前后台共用的接口字段和纯数据规则在 `shared/`。浏览器通过 `client/src/services/api.ts` 访问同域接口。服务端渲染使用 `client/src/services/ssr-api.ts`，每个请求单独传递站点绑定和登录状态。
- 在 `server/src/routes/config/` 处理请求，在 `server/src/core/config/` 读取、合并和保存配置。后台从 `client/src/components/admin/admin-tabs.ts` 读取菜单和角色规则，首次打开栏目才加载对应编辑器。
- 后台登录和 AI 工作台使用 `admin-entry.ts` 的精简文案。进入概览或切换语言时，先调用 `loadAdminText` 加载所选语言，再更新界面。相册、独立页面、用户、友链及分类管理按需加载。列表请求通过 `latest-read.ts` 取消过时的读取，避免慢响应覆盖新选择。
- `client/admin-styles.mjs` 通过服务端和浏览器的导入关系收集后台样式，保留原始顺序。如果构建工具改变了样式处理方式，生成器会保留完整样式表，页面渲染检查会暂停发布。新增 Tailwind 类名的来源目录时，同步更新 `client/src/styles/main.css` 的 `@source`。
- 在 `server/src/core/content-policy.ts` 维护阅读条件。修改时同步检查 `content-access.ts`、`post-visibility.ts` 和 `media-permissions.ts`。积分购买由 `content-purchase.ts` 统一处理，在同一个 D1 批次内写入购买记录、更新余额并保存流水。
- 在项目根目录运行 `bun test test/tier2-boundaries`，检查列表切换、封面与缩略图、旧链接续期、价格变化、并发购买和密码组合。
- `bun scripts/audit-source.mjs` 检查导入方向。构建后执行 `node scripts/check-pages-render.mjs`，核对访客与已授权读者的页面输出、按需加载和后台脚本体积。

## 调试与构建

- 在 `/api/auth/setup/status` 查看初始化状态。若登录页无法读取配置，先确认两个进程都在运行，再检查这个接口能否返回 JSON。
- `bun run dev:docs` 启动文档预览，地址以终端输出为准。
- 结束开发服务后运行[测试与构建](./testing)。`bun run build` 在本地打包 Worker、前端和文档，不会发布。

[环境变量](../env) · [正式部署](./deploy) · [Cloudflare 本地密钥](https://developers.cloudflare.com/workers/development-testing/environment-variables/)
