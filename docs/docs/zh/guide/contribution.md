# 参与开发

先按[本地开发](./development)启动站点。建议使用独立分支和测试数据，避免影响正式站。

## 找到相关代码

| 路径 | 负责的内容 |
| --- | --- |
| `client/src/pages`、`client/src/components` | Astro 页面、Svelte 交互组件和管理后台 |
| `client/src/utils`、`client/src/services` | 页面数据读取、格式化和同源 API 客户端 |
| `server/src/routes`、`server/src/core` | Worker 路由、权限检查和媒体访问 |
| `server/src/db` | D1 表结构、迁移和示例内容 |
| `shared` | 前后端共用的内容处理逻辑 |
| `test` | Bun 自动化测试和本地模拟环境 |
| `docs/docs` | Rspress 中英文文档 |

## 提交前

1. 在 `test` 中补充能复现问题的用例。涉及权限时同时覆盖访客、普通用户、管理员和退出登录后的状态。
2. 前台交互请检查桌面和移动视口，并比较直接访问、站内切换和后退导航。上传功能还要核对媒体库与原内容的引用。
3. 按[测试指南](./testing)执行检查。数据库变更请说明现有站点如何升级并保留数据。
4. 使用[提交规范](./commit-convention)描述改动。拉取请求中列明影响范围、验证结果和未验证项，截图和日志请去掉密钥或个人信息。

合并到 `main` 会触发[正式部署](./release)。请在发布前确认目标资源与迁移方案。
