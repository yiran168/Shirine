# REST API 接口文档

Shirine 后端使用 Cloudflare Workers 和 Hono。大部分接口返回 JSON，媒体读取接口返回文件流，第三方登录回调返回网页。

---

下表中的「管理员」指管理权限和站长。只读和编辑账号能使用的接口另行标明。详见[权限说明](./permissions)。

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
| `/api/auth/register` | `POST` | 公开 | 开放注册时使用邮箱创建账号，可选手机号注册 |
| `/api/auth/login` | `POST` | 公开 | 使用用户名、邮箱或已登记的手机号登录 |
| `/api/auth/setup/admin` | `POST` | 初始化 | 在满足初始化授权条件时创建首位超级管理员 |
| `/api/auth/me` | `GET` | 登录用户 | 获取当前登录用户的详细信息与积分 |
| `/api/auth/logout` | `POST` | 登录用户 | 退出登录 |
| `/api/user/checkin` | `POST` | 登录用户 | 每日打卡签到，计算积分奖励与连签天数 |
| `/api/user/history` | `GET` | 登录用户 | 获取个人签到记录历史 |
| `/api/user/profile` | `PUT` | 登录用户 | 更新个人昵称、头像或密码。`nickname` 为 1 到 64 个字符的单行文字。可带 `expectedUserId` 确认当前账号，不符时返回 HTTP 409 和 `PROFILE_ACCOUNT_CHANGED` |

网页使用同源 `/api`，请求头带有 `X-Shirine-Session: cookie`。注册、登录和改密后由服务端设置 HttpOnly Cookie，响应正文不返回会话令牌。独立 API 客户端仍可使用 Bearer 令牌。启用「登录与注册」人机验证时，普通登录、注册、发码和第三方授权均须先完成验证。

关闭[开放注册](./admin#开放注册)后，`POST /api/auth/register`、`POST /api/auth/email/send` 和 `POST /api/auth/sms/send` 返回 HTTP 403 及 `REGISTRATION_CLOSED`。第三方授权回调仅允许已关联账号登录。

---

## 二、博文接口 (`/api/posts`)

| 路径 | 方法 | 权限要求 | 描述 |
| :--- | :--- | :--- | :--- |
| `/api/posts` | `GET` | 公开 | 支持分页、分类、标签和搜索，`view=metadata` 仅取列表信息 |
| `/api/posts/:slugOrId` | `GET` | 智能权限 | 获取单篇博文详情（未满足权限时脱敏） |
| `/api/posts/slug/:slug` | `GET` | 智能权限 | 优先匹配别名，包括纯数字别名。没有匹配时再尝试编号 |
| `/api/posts/:id/unlock` | `POST` | 登录用户 | 使用账户积分永久解锁指定文章 |
| `/api/posts/:id/password/verify` | `POST` | 公开 | 验证博文密码，其他访问要求仍生效 |
| `/api/posts` | `POST` | 编辑及以上 | 发布新博文 |
| `/api/posts/:id` | `PUT` | 编辑及以上 | 更新博文内容与权限设定 |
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
| `/api/albums` | `POST` | 编辑及以上 | 新建相册 |
| `/api/albums/:id` | `PUT` | 编辑及以上 | 更新相册信息 |
| `/api/albums/:id` | `DELETE` | 管理员 | 删除指定相册 |

相册详情、积分解锁和密码验证默认优先匹配分享别名。已知数据库编号时，使用 `GET /api/albums/1?by=id`、`POST /api/albums/1/unlock?by=id` 或 `POST /api/albums/1/password/verify?by=id`，避免选中别名恰好为 `1` 的其他相册。更新和删除必须使用编号。

积分解锁时，建议把用户看到的积分价格作为 `cost` 参数提交，例如 `POST /api/posts/1/unlock?by=id&cost=5` 或 `POST /api/albums/1/unlock?by=id&cost=5`。首次购买时，如果价格已变或内容已不再要求积分，接口返回 `409` 和 `ACCESS_CHANGED`，不扣分。重新读取详情，让用户确认后再提交。已购买的内容不会重复扣分。旧客户端省略 `cost` 时按服务端当前价格处理。

受限相册在锁定时返回空的 `cover`、`coverFocus` 和照片列表，省略 `coverThumbnail`，保留 `photoCount`。锁定的文章也会清空 `image` 和 `coverFocus`。只有所有条件满足后，解锁响应才会包含可用的封面。前端不能用首张照片或历史缓存填补被清空的字段。

博文和相册的列表、详情分别返回积分记录 `isPurchased` 和当前访问权限 `isUnlocked`。是否展示正文、照片和评论以 `isUnlocked` 为准。若 `isPurchased` 为真且详情的 `lockReason` 为 `password_required`，只需重新验证密码。编辑时省略 `password` 会保留原密码。移除密码时传入空字符串，并同步取消仅密码保护模式。积分必须为非负整数，访问密码最长 128 个字符。

新建或更新可提交布尔值 `draft` 和 `hidden`，以及字符串数组 `tags`。草稿仅管理员可读。隐藏相册不出现在公开列表或站点地图中，直接访问仍需满足相册权限。

---

## 四、动态日记接口 (`/api/moments`)

| 路径 | 方法 | 权限要求 | 描述 |
| :--- | :--- | :--- | :--- |
| `/api/moments` | `GET` | 公开 | 获取动态日记列表 |
| `/api/moments` | `POST` | 编辑及以上 | 发布新动态日记（支持心情、位置与图片） |
| `/api/moments/:id` | `PUT` | 编辑及以上 | 更新动态内容 |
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
| `/api/admin/stats` | `GET` | 只读及以上 | 获取全站概览统计数据 |
| `/api/admin/users` | `GET` | 管理员 | 分页获取所有注册用户列表 |
| `/api/admin/users/:id/points` | `PUT` | 管理员 | 调整指定用户的积分余额（支持正负增减） |
| `/api/admin/users/:id/role` | `PUT` | 管理员 | 指定 `role` 为 `admin` 并传 `workspaceAccess`（`read`、`edit`、`manage`），或传 `role: "user"` 撤销后台权限。仅站长可变更管理权限 |
| `/api/admin/users/:id/status` | `PUT` | 管理员 | 封禁或解封用户 |
| `/api/config/site` | `GET` | 公开 | 获取全站视觉与基础配置 |
| `/api/config/site` | `PUT` | 管理权限 | 更新全站视觉配置 |
| `/api/config/site?view=layout` | `GET` | 公开 | 读取页面公共配置，可用 `section` 指定一个页面的数据 |
| `/api/config/reader` | `GET` | 公开 | 获取首屏布局、公开系统设置和导航，可选择附带一个栏目及已发布动态数 |
| `/api/config/site?view=settings` | `GET` | 管理权限 | 读取可编辑的站点、名片、公告和音乐配置。导航和友链申请分别用 `view=navigation` 和 `view=friends` |
| `/api/config/collections/:key` | `GET`、`PUT` | 管理权限 | 单独读取和保存一个栏目 |
| `/api/config/system` | `GET` | 公开 | 返回 `registrationEnabled`、`turnstileEnabled`（登录与注册）和 `commentTurnstileEnabled`（评论与回复）等公开设置 |
| `/api/config/system/admin` | `GET` | 管理员 | 读取系统设置与签到规则，已设置的密钥会被遮蔽 |
| `/api/config/system` | `PUT` | 管理员 | 按需提交布尔值 `registrationEnabled`、`turnstileEnable`（登录与注册）或 `commentTurnstileEnabled`，也可保存签到规则、验证密钥和看板娘配置 |

栏目键为 `projects`、`devices`、`skills`、`compass`、`anime`、`timeline`。前台可通过 `GET /api/config/site?view=layout&section=anime` 读取公共布局和追番列表。友链页的 `section` 使用 `friendApplyInfo`。无参数的站点接口继续兼容旧客户端。

完整页面可请求 `GET /api/config/reader?section=anime&stats=1`。响应的 `data` 包含 `version: 1`、`layout`、`system`、`navigation` 和 `momentCount`。省略 `stats=1` 会跳过动态计数。省略 `section` 只读取通用布局。无效的栏目或统计参数返回 `400`。公开配置无需转发读者凭据。前后端分批升级时，前台会在同一次请求的剩余时间内尝试旧版单项接口。

后台先读取栏目响应中的 `data.items` 和 `data.version`，编辑后将 `items` 和原 `version` 一起发回同一地址。保存成功后使用返回的新版本。返回 `409 COLLECTION_CHANGED` 时请保留本地内容，重新读取后合并。若读取时返回 `503`，请稍后重试，避免把默认内容当成原始配置保存。

账号接口返回的 `workspaceAccess` 对普通用户为 `null`。更新时可带上 `previous`（原权限或 `user`），原值变化时返回 `409`。更改成功后目标账号须重新登录。

管理员可以向 `PUT /api/config/site` 提交 `{"cursorEffect":{"enabled":true,"style":"stars","intensity":40}}`。样式可选 `white`、`theme`、`stars`、`ripple` 或 `fireflies`，强度为 1 到 100 的整数。无效配置返回 `400 INVALID_CURSOR_EFFECT`。`GET /api/config/site` 返回前台默认值，读者和管理员的个人偏好仅保存在浏览器。

修改前台默认效果时，建议将上次读取的 `cursorEffect` 对象作为 `previousCursorEffect` 一同提交。若其他窗口已将默认值改为不同的设置，接口返回 `409 CURSOR_CONFLICT`，`current` 为当前默认值，该请求不会写入其他字段。请让管理员选择保留哪个效果，再用最新值作为比较依据重新提交。只改站名等其他字段时无需发送这两个对象。

看板娘的公开配置只提供当前模型地址 `live2dModel`、台词、语言和前后台开关。模型库 `live2dModels` 仅通过管理员接口读取。保存时可以只提交需要变更的字段，例如 `{"live2dAdminEnable":false}`。提交模型库时，每项都要有名称 `name` 和唯一的 JSON 清单地址 `url`。地址或列表不合规时会返回 `400 INVALID_MASCOT`，同次提交的其他设置也不会写入。请选择可公开加载的模型，切勿填入临时签名或存储凭据。详见[看板娘配置](./live2d)。

---

### 外观方案

管理账号可用 `GET /api/config/appearance` 读取个人方案 `presets` 和站点上一次已发布外观 `previous`。向同一路径发送 `PUT`，用 `action: "save"`、`name` 和 `settings` 新建方案，或用 `action: "remove"` 和 `id` 删除自己的方案。每个账号最多保存 10 个方案。

用于保存方案的 `settings` 只允许 `themeHue`、`topAppBarAlign`、`liquidGlassMode`、`cursorEffect` 和 `readingLayout`。旧方案省略布局时沿用主题默认值。发布时向 `PUT /api/config/site` 提交修改的字段，使用 `previousAppearance` 携带编辑开始时的外观。收到 `409 APPEARANCE_CONFLICT` 时先比较 `current` 再决定如何合并。

`readingLayout` 需完整提供下列五个字段。每项都允许 `null`，表示跟随主题。间距 `gap` 是 8–24 的整数，圆角 `radius` 是 0–32 的整数，背景不透明度 `opacity` 是 50–100 的整数。两个侧栏的数组须分别包含该栏所有组件，每个只出现一次。

```json
{"gap":16,"radius":20,"opacity":85,"primary":["profile","music","announcement","categories","tags"],"secondary":["stats","calendar","toc"]}
```

## 七、媒体库与存储桶

`GET /api/storage` 的 `canUpload` 表示当前账号能否上传，`r2Available` 表示是否绑定 R2。S3 存储桶的 `channels[].canUpload` 会同时考虑账号权限、启用状态和凭据配置。编辑账号可以选择可上传的存储桶，只读账号可以浏览。两种账号都不会收到桶地址、区域或凭据。选择器只显示服务端返回的可用目标，最终写入仍由服务器鉴权。

| 路径 | 方法 | 权限要求 | 描述 |
| :--- | :--- | :--- | :--- |
| `/api/storage` | `GET` | 只读及以上 | 读取可用的存储桶和默认上传位置，响应不含密钥 |
| `/api/storage` | `PUT` | 管理员 | 保存 `channel` 配置或 `defaultId` |
| `/api/storage/:id/test` | `POST` | 管理员 | 测试当前存储桶的列举权限 |
| `/api/upload` | `POST` | 编辑及以上 | 以 multipart 表单上传图片或音频，字段为 `file` 和可选的 `storage` 桶标识 |
| `/api/upload` | `GET` | 只读及以上 | 用 `storage` 指定存储桶，使用 `cursor` 读取下一页 |
| `/api/upload/references?key=…` | `GET` | 管理员 | 传入完整对象键，返回引用总数 `report.count`、前 25 条 `report.examples` 和当前引用版本 `report.revision` |
| `/api/upload/replacement` | `GET` | 管理员 | 传 `key`、`page`，返回 `targets`、`total`、`more` 和 `snapshot`。只有带 `revision` 的位置可以改写。跨页全选时检查快照是否一致 |
| `/api/upload/replacement` | `POST` | 管理员 | multipart 表单传 `file`、`original`、`storage` 和 JSON 字符串 `references`。每批 1 至 4 个不同位置，每项含 `kind`、`id`、`revision`。逐项检查 `results[].status` 的 `updated`、`changed` 或 `failed`。旧版仅传单项 `reference` 仍可用 |
| `/api/upload/:key` | `DELETE` | 管理员 | 对完整对象键使用 `encodeURIComponent`。如果有引用，需要在管理员确认后传入 `?confirmedReferences=当前版本`。未确认或引用记录发生变化会返回 `409 MEDIA_IN_USE` 及更新后的清单 |
| `/api/blob/:key` | `GET` | 按引用内容授权 | 读取媒体，支持单段 Range 请求，访客需要有效短期签名 |

## 八、原生评论

`:key` 使用内容类型与数字 ID 组合，例如 `post:15`、`moment:8`、`album:3`。新建内容时可以传入 `commentPolicy`，可选值为 `public`、`login_required` 和 `off`。详见[评论与多存储桶指南](./comments-storage)。

| 路径 | 方法 | 权限要求 | 描述 |
| :--- | :--- | :--- | :--- |
| `/api/discussions/:key` | `GET` | 具备内容访问权限 | 每页 20 条。传入 `focus` 评论编号可定位到该评论所在页，返回的 `page` 是实际页码。若本站当前评论区中找不到该编号，则使用请求的 `page`，默认第 1 页 |
| `/api/discussions/:key` | `POST` | 按评论设置 | 提交 `content`、`images`，回复时带上 `parentId`。开启评论验证时提交 `turnstileToken`。署名取自当前账号或显示为访客，忽略 `name`。可传 `expectedAuthor`（本人账号 ID，访客为 `null`），会话不符时返回 HTTP 409 和 `DISCUSSION_ACCOUNT_CHANGED` |
| `/api/discussions/:key?view=summary` | `GET` | 具备内容访问权限 | 只取原文信息和 `interaction`，包含评论数、原文获赞数及当前点赞状态 |
| `/api/moments?view=interactions` | `GET` | 按动态权限 | 按 `moment:数字ID` 返回已有讨论的汇总，供登录后批量更新 |
| `/api/discussions/:key/reaction` | `PUT` | 按评论设置 | 传入布尔值 `liked` 设置原文点赞状态，重复提交同一状态不会重复计数 |
| `/api/discussions/:key/comments/:id` | `DELETE` | 已登录的评论作者 | 删除自己的评论，保留已有回复。只读账号不可用 |
| `/api/discussions/activity` | `GET` | 已登录 | `view=mine` 或 `view=replies`，将返回的 `cursor` 作为 `before` 查看更早的记录 |
| `/api/discussions/:key/likes/:id` | `PUT` | 按评论设置 | 将 `liked` 设为布尔值以点赞或取消点赞 |
| `/api/discussions/:key/policy` | `GET`、`PUT` | 只读可查，编辑及以上可写 | 读取或保存当前内容的 `policy` |
| `/api/discussions/moderation` | `GET` | 只读及以上 | 传 `target=post:15` 可限定原文。配合 `view=published` 或 `view=pending` 可加 `focus=unread`，分页前筛选未读。管理员在待审列表还可用 `focus=flagged` |
| `/api/discussions/moderation/:id` | `PUT`、`DELETE` | 管理员 | 更新 `pinned` 或删除评论 |
| `/api/discussions/moderation/summary` | `GET` | 只读及以上 | 获取审核模式、待办统计和未读数。可按 `target` 读取单组统计。仅管理员还会收到 `review.eligible`（可审查数）和 `review.flagged`（建议移除数） |
| `/api/discussions/moderation/groups` | `GET` | 只读及以上 | 按原文分组，每页 18 组。支持 `view=sources`、`unread` 等状态及 `kind`、`q`、`page`。管理员可用 `view=pending&focus=flagged` 查看有移除建议的分组 |
| `/api/discussions/moderation/badge` | `GET` | 只读及以上 | 返回当前账号未读数、待审数和已发布、待审两个列表的最新编号 |
| `/api/discussions/moderation/read` | `PUT` | 只读及以上 | 传 `scope`（原文编号或 `*`）和此前读取的 `published`、`pending` 编号，只更新本账号 |
| `/api/discussions/moderation/reply/:key` | `POST` | 编辑及以上 | 传 `expectedAuthor`、`parentId` 和 `content`，后台回复已有评论 |
| `/api/discussions/moderation/settings` | `PUT` | 管理员 | `mode` 可选 `direct`、`guests`、`all` |
| `/api/discussions/moderation/batch` | `POST` | 管理员 | 提交 1 至 30 个 `ids`，`action` 支持 `approve`、`reject`、`handled`、`reopen`、`remove` |
| `/api/discussions/moderation/mutes` | `GET` | 管理员 | 查看当前受限账号 |
| `/api/discussions/moderation/mutes/:id` | `PUT` | 管理员 | 按用户 ID 设置 `days`，支持 1、7、30，填 0 解除 |

使用 `conversation=评论编号` 可读取该条评论所在的整段对话，按时间升序分页，`total` 是对话内条数，`interaction.comments` 仍为整篇内容的有效评论数。支持 `focus` 跨页定位。

前台评论列表支持 `sort=latest`、`oldest`、`popular`，同一排序下可带 `focus`。提交成功返回 `201` 和评论 ID，进入审核队列返回 `202` 和 `pending: true`。后台列表支持 `kind`、`view`、`q` 和 `page`。待审核 ID 只用于通过和拒绝。

## 九、写作与概览

只读账号可以访问概览和管理列表。搜索索引维护需要管理权限，其他写作接口需要编辑或管理权限。使用说明见[文章与动态写作](./writing)。

| 方法与路径 | 用途 |
| --- | --- |
| `GET /api/admin/stats?activity=1` | 获取统计、待办、个人暂存稿入口和 30 天活动，`kind=likes` 表示正文获赞 |
| `GET /api/admin/writing/:tab` | `tab` 取 `posts` 或 `moments`。列表按编号倒序返回，含草稿，排除回收站内容。把返回的 `before` 原样传入下一次请求，直到得到 `null` |
| `GET /api/admin/writing/:tab?item=12` | 更新单条列表记录。仅当返回的 `item` 与请求一致且 `data` 为空数组时，从列表移除该条。不能同时传 `before` |
| `GET /api/admin/editor/document/:kind/:id` | `kind` 取 `post` 或 `moment`。按编号读取当前可编辑版本及 `editToken`。附件不完整时返回 `422 INVALID_ATTACHMENTS`，保留原数据 |
| `GET /api/admin/editor/labels/:kind` | 取最多 500 个分类和 12 个常用标签，包含草稿，排除回收站内容 |
| `GET /api/admin/editor/draft/:slot` | 本人的暂存稿。文章位置为 `new` 或文章 ID，动态位置为 `moment-new` 或 `moment-数字ID` |
| `PUT /api/admin/editor/draft/:slot` | 提交 `document` 和 `version`。新建时版本传空字符串，后续传上次返回的版本 |
| `DELETE /api/admin/editor/draft/:slot?version=…` | 删除指定版本的个人暂存稿 |
| `GET /api/admin/editor/history/:id` | 获取一篇文章最近的 10 个旧版本 |
| `GET /api/admin/editor/history/:id/:version` | 取回指定历史文稿，客户端确认后通过文章更新接口保存 |
| `POST /api/admin/editor/search-index` | 为最多 12 篇缺少索引的公开旧文补建索引，仅返回剩余数量 `remaining`。概览会自动调用 |
| `GET /api/admin/ai/status` | 查询模型、地址、启用状态和密钥配置状态。系统设置的 `aiEnabled` 为 `false` 时暂停新调用，保留已存密钥 |
| `POST /api/admin/ai/models` | 查询服务商的模型列表 |
| `POST /api/admin/ai/generate` | 提交 `prompt`、模型和生成参数。支持 JSON 结果和 `stream: true` 流式结果 |

写作、内容运营和备份请求用 `X-Shirine-Reader` 传打开工作区时的用户编号，服务端仍以当前会话认证。编号与会话不符时返回 `409 ACCESS_CHANGED`。停止当前操作，保留未保存的修改，确认登录身份后再继续。读取存储配置、导出媒体清单、分片续传、改名、替换和删除文件时，整个操作使用同一个编号。

定时发布会校验数据库里的附件。`POST /api/admin/editions/check` 在 `stored: true` 时会报告 `invalidAttachments`。此时不能创建排期，已到期的任务会保留草稿并标记 `issue: "attachments"`。只提交 `draft: false` 也不能跳过校验。

新建或更新文章、动态时可加 `?result=receipt`，成功后 `data` 只返回 `id`，文章还返回 `slug`。省略时保持原有响应格式。

修改文章、动态时带上编辑时读取的 `editToken`。内容或暂存稿发生版本冲突会返回 `409`，保留当前输入并重新读取后合并。`GET /api/posts` 的 `search` 最长 120 个字符，可配合 `view=metadata` 搜索公开正文、标题、可见摘要、分类和标签。

公开搜索时传 `public=1&view=metadata&snippets=1&filters=1` 和 `search`，按需指定 `category`、`tag`、`page` 和 `pageSize`。默认按相关度排序，可用 `sort=newest` 或 `sort=oldest` 切换时间顺序。`searchFilters.categories` 和 `searchFilters.tags` 按关键词统计，`pagination.total` 反映筛选后的条数。

### 共享修订

以 `/api/admin/editor/reviews/:id` 为路径，`id` 是博文编号。

- `GET` 返回可访问的修订和审核人选。提交时用 `PUT` 发送 `document`、`editToken`、`version` 和可选的 `reviewerId`。首次提交的版本是空字符串。
- 提交人或站长可向 `/assign` 发送 `POST`，传当前 `version` 和新 `reviewerId`，传 `null` 可取消指派。改派后使用响应中的新版本。
- 指定审核人可向 `/return` 发送 `version` 和 `note` 退回，或向 `/approve` 发送 `version` 和 `editToken` 发布，均使用 `POST`。未指派时由有管理权限的账号处理。收到 `409 PRIVACY_CHECK` 后，先核对登录可见段落，再决定是否加上 `confirmPrivacy: true`。

## 批量读取和整理内容

`GET /api/posts?window=1&public=1&offset=0` 读取首批已发布博文。增加 `view=metadata` 可跳过正文。每批最多 100 篇正文或 500 条元数据，大文稿会提前分批。省略 `window=1` 时使用 `page` 和 `pageSize`，含正文时每页最多 10 条。

归档、日历和相关文章可用 `GET /api/posts?window=1&public=1&view=metadata&projection=directory&offset=0`。目录包含公开标题、路径、日期、分类、标签、置顶状态和字数。它不返回封面、摘要或解锁结果。若保留已有侧栏，无需重新统计字数，可加上 `&words=0`，此时查询跳过正文，响应也省略 `words`。文章列在目录中不代表可阅读正文。搜索、分类和标签查询沿用原接口。

首页保留当前读者的会话，用 `GET /api/posts?window=1&public=1&view=metadata&projection=cards&cardStart=0&cardSize=8` 请求第一屏。起点 `cardStart` 从 0 计算，`cardSize` 支持 1 到 50，下一页使用 8 和 8。翻页时可传 `words=0`，可见卡片仍有字数。每批的 `nextOffset` 只用于继续读取同一份目录，期间保持卡片范围不变。

- 返回 `cards` 数组时，`data` 是目录。按文章 ID 匹配 `cards`，再使用卡片的访问状态。数组为空表示这一批没有当前页的卡片。
- 小站和旧版接口可能只返回 `data` 中的完整卡片。省略 `projection` 可请求原有完整列表。若文章在读取期间变动或同秒发布的文章跨批排序后未匹配，请重新获取完整列表，不能用目录代替权限检查。

`GET /api/moments`、`GET /api/albums` 和 `GET /api/pages` 的列表也支持 `offset`。请将响应顶层的 `nextOffset` 原样用于下一次请求，直到它为 `null`。不要用返回条数判断是否读完。博文、动态和相册可用 `public=1` 请求前台视图。动态首屏使用 `initial=1&public=1`，最多返回 10 条。后面还有内容时可从 `filters` 获取总数和常用筛选项。导航使用 `GET /api/pages?view=navigation`。

仅整理分类或标签时，向 `PUT /api/posts/:id` 或 `PUT /api/moments/:id` 发送 `taxonomyOnly: true`、布尔值 `previousDraft` 和一对新旧值。分类使用 `previousCategory` 与 `category` 字符串，标签使用 `previousTags` 与 `tags` 字符串数组。遇到 `409` 时重新核对未完成的记录，已成功的修改会保留。

## 账号、通知和媒体

| 接口 | 用途 |
| --- | --- |
| `GET /api/auth/security` | 当前账号的密码、邮箱验证和订阅能力 |
| `POST /api/auth/security/send`、`POST /api/auth/security/confirm` | 验证邮箱或找回密码，`purpose` 为 `verify` 或 `reset` |
| `POST /api/auth/logout-all` | 退出当前账号全部设备 |
| `GET /api/discussions/activity?view=unread` | 读取未读回复，`badge=1` 只取提示状态 |
| `GET`、`PUT /api/notifications` | 个人订阅。保存时提供 `userId` 和布尔字段 `replies`、`comments`、`friends` |
| `GET`、`PUT /api/notifications/bot` | 管理账号配置飞书机器人。读取时不返回凭据 |
| `GET /api/friends/mine`、`PUT /api/friends/:id/resubmit` | 查看自己的申请，修改被退回的申请后重新提交 |
| `PUT /api/upload/name` | 提交 `key`、`preset`、`previous` 和 `name` 修改显示名称，冲突时返回 409 |
| `POST /api/upload/usage` | 按同一个 `storage` 分批检查 `keys`，每次 1 至 30 项，仅管理账号可用 |

较大音频可直接将文件作为 `POST /api/upload` 的请求体。设置真实的音频 `Content-Type`、十进制字节数 `X-Shirine-Size`、由 `encodeURIComponent` 编码的 `X-Shirine-Filename`，并用 `X-Shirine-Storage` 指定存储桶。单个音频最大 50 MiB。

## AI 工作台

仅站长和管理账号可访问 `/api/admin/workbench` 下的接口。写请求使用 JSON。执行范围见 [工作台说明](./workbench)。

| 相对路径 | 用途 |
| --- | --- |
| `GET /status`、`PUT /rules` | 获取工作台状态、版本和当日用量，保存执行设置 |
| `GET /targets?kind=comment` | 搜索任务对象，可传 `q` 与 `before` |
| `POST /review-pending` | 一次审查一条待审文字评论。传策略 `version`、队列最新编号 `through`，可限定原文 `target`。返回 `more` 时将 `targetId` 作为下一次的 `before` |
| `POST /jobs` | 新建 `article`、`moment`、`member`、`comment` 或 `queue` 任务 |
| `GET /progress/:requestId` | 只读取当前发起人的任务进度，不返回提示词或正文。查无记录时 `data.task` 为 `null` |
| `GET /jobs`、`GET /jobs/:id` | 列表支持 `kind`、`view`、`before`。详情可含实际变更 `effect` 和撤销信息 `reversal` |
| `POST /jobs/:id/:action` | `approve` 确认、`draft` 改存草稿、`cancel` 取消、`restore` 恢复评论、`undo` 撤销符合条件的写作或账号操作，撤销时传 `{"confirm":true}` |

新任务需要当前策略的 `version`、布尔值 `direct` 和 16 至 80 位的 `requestId`，由字母、数字、下划线或短横线组成。同一任务重试时复用该编号。写作另传 `prompt` 和 `publish`。审核传 `targetId`。账号操作还需 `prompt`、`action` 和 `amount`。收到响应后检查任务的 `state`，只有 `done` 表示已执行。
