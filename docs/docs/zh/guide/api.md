# REST API 接口文档

Shirine 后端使用 Cloudflare Workers 和 Hono。大部分接口返回 JSON，媒体读取接口返回文件流，第三方登录回调返回网页。

---

## 统一响应格式

```json
{
  "success": true,
  "data": {}
}
```

---

## 一、用户与认证接口 (`/api/auth`, `/api/user`)

| 路径 | 方法 | 权限要求 | 描述 |
| :--- | :--- | :--- | :--- |
| `/api/auth/register` | `POST` | 公开 | 注册普通用户，默认使用邮箱，管理员可开启手机号注册 |
| `/api/auth/login` | `POST` | 公开 | 使用用户名、邮箱或已登记的手机号登录 |
| `/api/auth/setup/admin` | `POST` | 初始化 | 在满足初始化授权条件时创建首位超级管理员 |
| `/api/auth/me` | `GET` | 登录用户 | 获取当前登录用户的详细信息与积分 |
| `/api/auth/logout` | `POST` | 登录用户 | 退出登录 |
| `/api/user/checkin` | `POST` | 登录用户 | 每日打卡签到，计算积分奖励与连签天数 |
| `/api/user/history` | `GET` | 登录用户 | 获取个人签到记录历史 |
| `/api/user/profile` | `PUT` | 登录用户 | 更新个人昵称、头像或密码 |

网页使用同源 `/api`，请求头带有 `X-Shirine-Session: cookie`。注册、登录和改密后由服务端设置 HttpOnly Cookie，响应正文不返回会话令牌。独立 API 客户端仍可使用 Bearer 令牌。开启 Turnstile 时，普通登录、注册与第三方授权均须先完成验证。

---

## 二、博文接口 (`/api/posts`)

| 路径 | 方法 | 权限要求 | 描述 |
| :--- | :--- | :--- | :--- |
| `/api/posts` | `GET` | 公开 | 支持分页、分类、标签和搜索，`view=metadata` 仅取列表信息 |
| `/api/posts/:slugOrId` | `GET` | 智能权限 | 获取单篇博文详情（未满足权限时脱敏） |
| `/api/posts/slug/:slug` | `GET` | 智能权限 | 优先匹配别名，包括纯数字别名。没有匹配时再尝试编号 |
| `/api/posts/:id/unlock` | `POST` | 登录用户 | 使用账户积分永久解锁指定文章 |
| `/api/posts/:id/password/verify` | `POST` | 公开 | 验证博文密码，其他访问要求仍生效 |
| `/api/posts` | `POST` | 管理员 | 发布新博文 |
| `/api/posts/:id` | `PUT` | 管理员 | 更新博文内容与权限设定 |
| `/api/posts/:id` | `DELETE` | 管理员 | 删除指定博文 |

详情、解锁和密码验证均可用 `?by=id` 限定为数据库编号。读者按别名打开博文时使用 `/api/posts/slug/:slug`，拿到编号后可用 `POST /api/posts/1/unlock?by=id` 解锁。若原文已被删除，此请求会失败，积分不会花到同名文章上。

---

## 三、相册图库接口 (`/api/albums`)

| 路径 | 方法 | 权限要求 | 描述 |
| :--- | :--- | :--- | :--- |
| `/api/albums` | `GET` | 公开 | 获取相册列表 |
| `/api/albums/:id` | `GET` | 智能权限 | 获取相册详情及照片列表 |
| `/api/albums/:id/unlock` | `POST` | 登录用户 | 使用账户积分永久解锁相册 |
| `/api/albums/:id/password/verify` | `POST` | 公开 | 验证相册密码，其他访问要求仍生效 |
| `/api/albums` | `POST` | 管理员 | 新建相册 |
| `/api/albums/:id` | `PUT` | 管理员 | 更新相册信息 |
| `/api/albums/:id` | `DELETE` | 管理员 | 删除指定相册 |

相册详情、积分解锁和密码验证默认优先匹配分享别名。已知数据库编号时，使用 `GET /api/albums/1?by=id`、`POST /api/albums/1/unlock?by=id` 或 `POST /api/albums/1/password/verify?by=id`，避免选中别名恰好为 `1` 的其他相册。更新和删除必须使用编号。

博文和相册的列表、详情分别返回积分记录 `isPurchased` 和当前访问权限 `isUnlocked`。是否展示正文、照片和评论以 `isUnlocked` 为准。若 `isPurchased` 为真且详情的 `lockReason` 为 `password_required`，只需重新验证密码。编辑时省略 `password` 会保留原密码。移除密码时传入空字符串，并同步取消仅密码保护模式。积分必须为非负整数，访问密码最长 128 个字符。

新建或更新可提交布尔值 `draft` 和 `hidden`，以及字符串数组 `tags`。草稿仅管理员可读。隐藏相册不出现在公开列表或站点地图中，直接访问仍需满足相册权限。

---

## 四、动态日记接口 (`/api/moments`)

| 路径 | 方法 | 权限要求 | 描述 |
| :--- | :--- | :--- | :--- |
| `/api/moments` | `GET` | 公开 | 获取动态日记列表 |
| `/api/moments` | `POST` | 管理员 | 发布新动态日记（支持心情、位置与图片） |
| `/api/moments/:id` | `DELETE` | 管理员 | 删除动态日记 |

---

## 五、友链申请与管理 (`/api/friends`)

| 路径 | 方法 | 权限要求 | 描述 |
| :--- | :--- | :--- | :--- |
| `/api/friends` | `GET` | 公开 | 获取已批准友链列表 |
| `/api/friends/apply` | `POST` | 公开 | 访客提交友链申请 |
| `/api/friends/:id` | `PUT` | 管理员 | 更新友链或批准状态 (`status: approved`) |
| `/api/friends/:id` | `DELETE` | 管理员 | 删除友链 |

---

## 六、全站与系统管理 (`/api/admin`, `/api/config`)

| 路径 | 方法 | 权限要求 | 描述 |
| :--- | :--- | :--- | :--- |
| `/api/admin/stats` | `GET` | 管理员 | 获取全站概览统计数据 |
| `/api/admin/users` | `GET` | 管理员 | 分页获取所有注册用户列表 |
| `/api/admin/users/:id/points` | `PUT` | 管理员 | 调整指定用户的积分余额（支持正负增减） |
| `/api/admin/users/:id/role` | `PUT` | 超级管理员 | 变更用户角色 (`superadmin`/`admin`/`user`) |
| `/api/admin/users/:id/status` | `PUT` | 管理员 | 封禁或解封用户 |
| `/api/config/site` | `GET` | 公开 | 获取全站视觉与基础配置 |
| `/api/config/site` | `PUT` | 管理员 | 更新全站视觉配置 |
| `/api/config/system` | `GET` | 公开 | 获取公开系统配置 (Turnstile 开关等) |
| `/api/config/system/admin` | `GET` | 管理员 | 读取系统设置与签到规则，已设置的密钥会被遮蔽 |
| `/api/config/system` | `PUT` | 管理员 | 保存签到规则、Turnstile 密钥及看板娘配置 |

---

## 七、媒体库与存储桶

| 路径 | 方法 | 权限要求 | 描述 |
| :--- | :--- | :--- | :--- |
| `/api/storage` | `GET` | 管理员 | 读取可用的存储桶和默认上传位置，响应不含密钥 |
| `/api/storage` | `PUT` | 管理员 | 保存 `channel` 配置或 `defaultId` |
| `/api/storage/:id/test` | `POST` | 管理员 | 测试当前存储桶的列举权限 |
| `/api/upload` | `POST` | 管理员 | 以 multipart 表单上传图片或音频，字段为 `file` 和可选的 `storage` 桶标识 |
| `/api/upload` | `GET` | 管理员 | 用 `storage` 指定存储桶，使用 `cursor` 读取下一页 |
| `/api/upload/references?key=…` | `GET` | 管理员 | 传入完整对象键，返回引用总数 `report.count`、前 25 条 `report.examples` 和当前引用版本 `report.revision` |
| `/api/upload/:key` | `DELETE` | 管理员 | 对完整对象键使用 `encodeURIComponent`。如果有引用，需要在管理员确认后传入 `?confirmedReferences=当前版本`。未确认或引用记录发生变化会返回 `409 MEDIA_IN_USE` 及更新后的清单 |
| `/api/blob/:key` | `GET` | 按引用内容授权 | 读取媒体，支持单段 Range 请求，访客需要有效短期签名 |

## 八、原生评论

`:key` 使用内容类型与数字 ID 组合，例如 `post:15`、`moment:8`、`album:3`。新建内容时可以传入 `commentPolicy`，可选值为 `public`、`login_required` 和 `off`。详见[评论与多存储桶指南](./comments-storage)。

| 路径 | 方法 | 权限要求 | 描述 |
| :--- | :--- | :--- | :--- |
| `/api/discussions/:key` | `GET` | 具备内容访问权限 | 每页 20 条。传入 `focus` 评论编号可定位到该评论所在页，返回的 `page` 是实际页码。若本站当前评论区中找不到该编号，则使用请求的 `page`，默认第 1 页 |
| `/api/discussions/:key` | `POST` | 按评论设置 | 提交 `content`、`images`，回复时带上 `parentId`，访客填写 `name` |
| `/api/discussions/:key/likes/:id` | `PUT` | 按评论设置 | 将 `liked` 设为布尔值以点赞或取消点赞 |
| `/api/discussions/:key/policy` | `GET`、`PUT` | 管理员 | 读取或保存当前内容的 `policy` |
| `/api/discussions/moderation` | `GET` | 管理员 | 分页查询全站评论 |
| `/api/discussions/moderation/:id` | `PUT`、`DELETE` | 管理员 | 更新 `pinned` 或删除评论 |
