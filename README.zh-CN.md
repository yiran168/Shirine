<p align="center">
  <img src="client/public/logo/icon.webp" alt="Shirine Logo" width="120" height="120" style="border-radius: 28px;" />
</p>

<h1 align="center">Shirine</h1>

<p align="center">
  <strong>优雅灵动的 Material 3 Expressive 现代二次元动态全栈博客系统</strong>
</p>

<p align="center">
  <a href="https://github.com/yiran168/Shirine/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="License" /></a>
  <a href="https://github.com/yiran168/Shirine/actions"><img src="https://img.shields.io/badge/CI%2FCD-Cloudflare%20Pages%20%2B%20Workers-orange.svg" alt="Deploy" /></a>
  <a href="https://astro.build"><img src="https://img.shields.io/badge/Astro-7-BC52EE.svg" alt="Astro" /></a>
  <a href="https://svelte.dev"><img src="https://img.shields.io/badge/Svelte-5-FF3E00.svg" alt="Svelte" /></a>
  <a href="https://developers.cloudflare.com/workers/"><img src="https://img.shields.io/badge/Cloudflare-Workers%20%2B%20D1%20%2B%20R2-F38020.svg" alt="Cloudflare" /></a>
</p>

<p align="center">
  <a href="README.md">English</a> · <strong>简体中文</strong> · <a href="https://yiran168.github.io/Shirine/guide/">使用文档</a> · <a href="https://yiran168.github.io/Shirine/guide/changelog.html">更新日志</a>
</p>

Shirine 是一个使用 Astro 7 和 Svelte 5 构建的个人博客，运行在 Cloudflare Pages、Workers、D1 和私有对象存储上。在 `/admin/` 写作和发布，刷新前台即可阅读。

## 主要功能

- **内容发布**支持可视化与 Markdown 编辑、实时预览、私有暂存、历史版本和可选的 AI 写作助手。可发布博文、动态、相册和独立页面，给文章段落设置登录可见，或为整篇文章和相册设置阅读条件。
- **[AI 管理工作台](https://yiran168.github.io/Shirine/guide/workbench.html)** 默认暂停，可选逐次确认、自动审核或完全权限。博文和动态可一起生成分类、标签，再到后台统一整理。发布内容、处理评论和管理普通账号均有操作记录。
- **[内容运营与阅读记录](https://yiran168.github.io/Shirine/guide/publishing.html)** 提供定时发布、专栏、发布检查、AI 内容维护、回收站、备份、操作记录和异常通知。读者可以收藏、订阅、接着阅读并查看解锁与积分账单。
- **原生评论**默认折叠，正文和评论可以分别点赞。支持楼内回复、查看对话、个人评论记录、表情和 HTTPS 图片。后台可以按原文筛选、审核、批量处理、回复和置顶。
- **媒体库**支持绑定的 R2 和多个私有 S3 兼容存储桶。大文件可以续传，还能检查重复图片和删除影响。可在各上传入口选择存储桶，在正文中插入已有图片和可试听的音频。Worker 通过同源短期签名链接提供文件。
- **账号管理**支持邮箱注册、可选手机号注册、Turnstile 和 11 种第三方账号。协作者可以分配只读、编辑或管理权限。
- **博客外观**提供 50 张不同番剧角色头像、色相滑块、四种液态玻璃效果、Live2D 看板娘和同步的侧栏与悬浮音乐控件。界面支持简体中文、繁體中文、英语和日语。

## 本地体验

准备 Node.js 24 和 Bun，在项目根目录运行以下命令。

```bash
bun install --frozen-lockfile
bun run db:migrate:local
bun run dev:server
```

保持后端运行，在第二个终端执行 `bun run dev:client`。打开[首页](http://127.0.0.1:4321/)和[管理后台](http://127.0.0.1:4321/admin/)，空库会显示管理员初始化向导。本地数据独立于 Cloudflare 正式环境。详见[本地开发](https://yiran168.github.io/Shirine/guide/development.html)和[测试指南](https://yiran168.github.io/Shirine/guide/testing.html)。

## 部署到 Cloudflare

按[部署指南](https://yiran168.github.io/Shirine/guide/deploy.html)设置 GitHub Actions。新站可通过 `SETUP_TOKEN` 在 `/admin/` 创建首个管理员，也可以设置 `ADMIN_PASSWORD` 和可选的 `ADMIN_USERNAME`。公开注册只创建普通用户。

**请使用博客专用的 R2 桶。** 部署工作流会关闭该桶的公开域名。已有站点请先[备份 D1 并核对部署目标](https://yiran168.github.io/Shirine/guide/migration.html)，保留原来的 `JWT_SECRET`，以便继续读取加密凭据。

[Cloudflare 容量与用量](https://yiran168.github.io/Shirine/guide/capacity.html) · [编辑器与 AI 写作](https://yiran168.github.io/Shirine/guide/writing.html) · [评论与存储](https://yiran168.github.io/Shirine/guide/comments-storage.html) · [第三方登录](https://yiran168.github.io/Shirine/guide/oauth.html) · [邮箱和 SMTP](https://yiran168.github.io/Shirine/guide/email.html) · [手机号注册](https://yiran168.github.io/Shirine/guide/sms.html)

## 开源许可

代码采用 [MIT 许可证](LICENSE)。头像和插画的权利归原作者所有，来源和使用说明见[头像素材清单](docs/maintenance/avatar-sources.md)。
