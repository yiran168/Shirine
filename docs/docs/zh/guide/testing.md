# 测试指南

测试使用 Bun 自带的 `bun:test`。测试环境用内存 SQLite 和模拟存储执行应用逻辑，不需要正式站账号。请先按[本地开发](./development)安装依赖。

## 运行检查

在项目根目录依次执行以下命令。

```bash
bun scripts/audit-source.mjs
bun run check
bun run build
node scripts/check-docs-links.mjs
bun scripts/check-cloudflare-limits.mjs
bun test
```

源码清单检查会统计文件并检查可解析的脚本。它还会核对原子组件目录与清单，报告漏登、重复、文件缺失或元数据不完整的组件。可以单独运行 `bun run check:manifest`。`bun run check` 运行服务端 TypeScript 和前端 Astro 检查，`bun run build` 打包 Worker、Pages 和 Rspress 文档。体积检查读取新生成的 `client/dist`，因此需要先构建。

只排查某个模块时可以指定测试文件。

```bash
bun test test/tier2-boundaries/proxy-media.test.ts
bun test test/tier2-boundaries/public-indexes.test.ts
bun test test/tier2-boundaries/cross-feature-auth-regression.test.ts
bun test test/tier4-scenarios/cloudflare-deployment-workflow.test.ts
```

## 浏览器回归

- 使用本地测试账号验证管理员、普通用户和访客三种身份。检查退出后的页面、后退导航以及登录专属段落。
- 发布测试博文、动态和相册。切换上传目标，在媒体库按存储位置核对记录，并检查评论权限、回复、点赞、置顶和删除。
- 分别用桌面和移动视口检查菜单、调色盘、音乐播放状态、看板娘和相册预览。
- 打开 `/rss.xml`、`/atom.xml` 和 `/sitemap-index.xml`。核对域名和 XML，并确认登录专属正文未出现在公开输出。

模拟服务可以验证协议和应用逻辑。第三方授权、短信和邮件送达、实际对象存储与在线音乐可用性还需各平台的测试账号或测试资源。
