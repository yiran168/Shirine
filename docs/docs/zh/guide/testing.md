# 测试指南

测试使用 Bun 自带的 `bun:test`。测试环境用内存 SQLite 和模拟存储执行应用逻辑，不需要正式站账号。请先按[本地开发](./development)安装依赖。

## 运行检查

在项目根目录依次执行以下命令。

```bash
bun run check:architecture
bun run check
bun run build
node scripts/check-docs-links.mjs
bun run check:cloudflare
node scripts/check-pages-render.mjs
bun test
```

架构检查会从 Svelte 组件和 Astro 浏览器脚本出发，沿着本地导入、转出和动态导入检查依赖。如果浏览器代码间接引入服务端请求、数据库绑定或内容集合，日志会列出依赖路径。只用到类型时可以写 `import type`，需要运行时数据时请在服务端读取，只把当前组件用到的字段传入页面。

源码清单检查会统计文件并检查可解析的脚本。它还会核对原子组件目录与清单，报告漏登、重复、文件缺失或元数据不完整的组件。可以单独运行 `bun run check:manifest`。`bun run check` 运行服务端 TypeScript 和前端 Astro 检查，`bun run build` 打包 Worker、Pages 和 Rspress 文档。[容量检查](./capacity)读取新生成的 `server/dist` 和 `client/dist`，因此需要先构建。

单独运行 `node scripts/check-api-runtime.mjs` 可复查 API 的运行时兼容性。脚本使用项目固定的 Wrangler 和 `server/wrangler.jsonc`，将所有外部请求交给本地模拟服务。它会检查 AI 分类和标签、确认前不发布、私有 S3 上传、歌词、OAuth 回调、验证码和 30 条回复的批量通知，也会确认接口收到跳转响应时不会转发密钥。

按 [Pages 免费方案](https://developers.cloudflare.com/pages/platform/limits/)检查静态资源，最多 20,000 个文件，单个文件不超过 25 MiB。`workerUncompressedMiB` 统计 Pages Worker 各模块未压缩的合计大小，[上限为 64 MiB](https://developers.cloudflare.com/changelog/post/2026-09-04-increased-worker-size-limit/)。`workerGzipMiB` 供跟踪压缩体积变化。

页面渲染检查使用项目锁定的 Wrangler 和本地 Worker 运行时。它读取 `client/wrangler.toml`，用模拟接口打开首页、动态、相册、归档、关于、博文和管理后台，校验 HTML、站内切换所需的容器、图标与看板娘的启用和关闭状态。博文检查覆盖开启评论、关闭评论及正文未解锁三种情况，还会核对 GitHub 仓库卡片的显示。运行时只监听本机，测试无需正式站凭据。

文章列表测试会将同一批内容分别以访客、已登录读者和管理员身份读取，核对封面、积分购买记录和密码保护。它还会检查置顶顺序、同一秒发布的文章、跨 500 篇边界的翻页、超长中文标题和旧版接口回退。可单独运行 `bun test test/tier2-boundaries/post-index.test.ts`。

直接打开链接或刷新时，页面应包含完整导航和侧栏。站内切换时，Swup 发送 `X-Requested-With: swup`，读取页面头部、`main`、`#toc` 和 `#config-carrier`，原有播放器和看板娘保留在浏览器中。调整切换区域时，请同步更新 `client/astro.config.mjs`、主布局和渲染检查。脚本还会交替使用会员与访客身份读取相册、核对四种语言的日历，并验证媒体分段请求能返回正确的字节。

本地渲染耗时包含模拟接口和运行时开销。排查线上资源超限时，请记录发生时间、路径和响应的 `CF-Ray`，再对照 [Cloudflare 的错误说明](https://developers.cloudflare.com/workers/observability/errors/) 和对应部署的 CPU、内存指标。请勿在公开问题中粘贴 Cookie 或带签名的媒体地址。

渲染检查也会读取打包后的样式，确认四种液态玻璃都保留了模糊规则，并检查前后台首次渲染的玻璃设置。它会在同一个 Worker 上交替使用两份模拟配置和文章列表，核对名片链接、分类、标签、日历、字数和玻璃设置是否跟随当前请求。

检查移动导航时，可在本地延迟加载 `SiteNavigationDrawer` 脚本。第一次点击应在加载后打开菜单，再次点击、点别处或按 Esc 应取消。桌面端可在 1280 像素宽度下切换到日语和英语，检查「更多」和搜索按钮均可独立点击。用键盘打开搜索框，按 Esc 后焦点应回到搜索按钮。

要检查登录、注册、换头像或个人中心的加载恢复，可在本地阻止对应的 `AuthModal`、`AvatarModal` 或 `UserDrawer` 脚本或样式。恢复网络后点弹窗里的「重试」，应能在原页继续操作，不能出现两条相同的错误提示。部分浏览器会记住失败的脚本请求。如果再次失败，先关闭弹窗，保留尚未提交的评论等内容，再选择「重载页面」。也可运行 `bun test test/tier2-boundaries/lazy-panel.test.ts` 检查并发加载与样式恢复。

在本地打开「系统与设置」，分别延迟站点配置和系统配置请求。两项读取都完成后，才应允许修改站点标题、注册、人机验证、签到、横幅、名片和公告。让其中一个请求失败，检查页面顶部的「重试」。重试期间其他独立加载的服务设置应保留输入。输入标题后模拟 AI 工作台加载失败，取消切换后核对文字。若未改动任何内容，切换栏目不应弹出放弃修改的提示。

只排查某个模块时可以指定测试文件。

```bash
bun test test/tier2-boundaries/proxy-media.test.ts
bun test test/tier2-boundaries/github-cards.test.ts
bun test test/tier2-boundaries/public-indexes.test.ts
bun test test/tier2-boundaries/cross-feature-auth-regression.test.ts
bun test test/tier2-boundaries/auth-viewport.test.ts
bun test test/tier2-boundaries/registration-policy.test.ts
bun test test/tier2-boundaries/comment-profile.test.ts
bun test test/tier3-combinations/oauth-lifecycle.test.ts
bun test test/tier4-scenarios/cloudflare-deployment-workflow.test.ts
```

发布前的体积检查还会扫描构建后脚本和样式引用的带哈希文件，包括动态导入时才加载的样式。如果报告缺少资源，先按报错中的文件名检查对应模块，再重新构建。

## 写作与审核回归

```bash
bun test test/tier2-boundaries/editor-history.test.ts test/tier2-boundaries/editor-tools.test.ts
bun test test/tier2-boundaries/inbox.test.ts test/tier2-boundaries/writing-assistant.test.ts
bun test test/tier2-boundaries/settings-load.test.ts test/tier2-boundaries/lazy-panel.test.ts
bun test test/tier2-boundaries/music-track-editor.test.ts test/tier2-boundaries/settings-anchor.test.ts test/tier3-combinations/admin-publication.test.ts
bun test test/tier2-boundaries/post-search.test.ts test/tier2-boundaries/admin-content-list.test.ts
bun test test/tier2-boundaries/writing-guide.test.ts test/tier2-boundaries/asset-recovery.test.ts
bun test test/tier2-boundaries/writing-page.test.ts test/tier2-boundaries/navigation-progress.test.ts
bun test test/tier2-boundaries/toolbar-intent.test.ts test/tier2-boundaries/settings-patch.test.ts
bun test test/tier2-boundaries/panel-motion.test.ts test/tier2-boundaries/cursor-effects.test.ts
bun test test/tier2-boundaries/mascot-models.test.ts test/tier2-boundaries/mascot-preload.test.ts
bun test test/tier2-boundaries/audio-embed.test.ts test/tier2-boundaries/storage-channels.test.ts
bun test test/tier2-boundaries/workspace-access.test.ts test/tier2-boundaries/protected-history.test.ts
bun test test/tier2-boundaries/discussion-activity.test.ts
```

用本地测试数据检查三条跨页面流程。

- 给协作者分配只读权限，确认可以查阅草稿，但无法发布、上传、点赞或修改配置。改为编辑后，用旧会话尝试保存，确认需要重新登录。重新登录后检查发布功能，确认该账号仍无法修改后台权限。
- 在博文、动态和独立页中分别插入一段媒体库音频和一段站内预设。切换编辑模式后核对顺序与名称，发布后检查拖动播放进度、与站点音乐互斥播放，以及退出登录后的受限音频访问。
- 在慢网下点赞后立即展开评论，让较早的评论列表在点赞成功后返回。爱心和获赞数应保持最新状态。再给一条评论点赞，确认正文获赞数不变。用跨两页的回复检查「查看对话」、返回原楼层和个人中心的原文链接。

在桌面和手机写作页连续输入长文，检查正文内没有第二条滚动条。跳到重名标题，依次切换源码、对照、预览和可视化，核对阅读位置。检查长标题回车、文末斜杠命令、草稿对比、刷新后发布与后退。横屏打开语法手册的两套目录，滚到底部并点击最后一项。

在桌面和手机宽度分别新建文章、恢复暂存稿、对照版本和连续发两条动态。验证旧文章中的自定义容器、插图、代码和公式。用两个窗口编辑同一篇文章，第二次保存过期内容应出现冲突。用访客窗口检查登录片段、审核前后的评论和搜索总数。AI 自动化测试使用模拟服务，无需真实密钥。

新建动态，写入正文后按后退并取消离开，检查最新输入仍在。暂存后从概览的「继续写作」打开，核对内容并恢复。分别延迟读取暂存稿、保存请求和图片上传，切回动态后核对最后一次输入、缩略图和说明。关闭自动暂存后重复操作，确认没有自动写入。正文中的 `Ctrl/⌘ + Enter` 应只提交一次，在图片说明、位置和 AI 输入框中不得提交。

延迟第一次动态列表请求，切到概览再切回，最后释放第一次请求。列表应保留第二次的结果。让博文列表的第二页读取失败，确认未显示不完整的新列表，旧行的编辑和删除不可点。点列表中的「重新加载」恢复，确认新写的内容仍在。把同一张图添加两次，填写不同说明，换序、暂存并发布。按正文找到对应动态，核对独立写作页的说明和前台图片的替代文字。

## 浏览器回归

### 慢网与站内跳转

1. 在本地生产构建中，延迟首页和后台的主样式文件，允许带有 `?retry=1` 的同一路径正常返回。首次访问等待 5 秒后应各发起一次备用预载。备用文件先到时页面应恢复显示，地址和表单保持不变。再进入动态、相册并后退，检查主样式仍只有一份。
2. 分别让原请求先成功、备用请求失败。确认页面仍使用原文件。打开省流模式或模拟 3G，再次进入后不应有备用请求。
3. 在测试数据库里打开[阅读统计](./admin)，从首页依次进入已发布的博文、动态和相册。各连续停留 4 秒以上，在后台确认每条增加一次。未解锁、提前离开和关闭统计时均不应增加。关闭统计会清空累计值，请勿用生产数据测试此步骤。
4. 在另一个窗口切换开放注册。第一个窗口通过站内链接进入登录可见的内容，核对解锁卡和头像菜单的注册入口。关闭注册时应仍能登录。

### 管理与编辑

- 从 AI 工作台打开模型设置，分别延迟账号模块及其接口响应。配置区域应保持可见，开始滚动或切换栏目后不应被拉回。加载完成前，模型字段应为禁用状态。
- 用静音 WAV 测试上传。失败后原链接和时长应保持不变。快速切换两个音频地址，倒序返回时长，检查旧请求不会覆盖新值或手动输入。在 320 像素宽度切换后台语言，确认当前导航项和选中的播放方式完整显示。
- 在已有标签的博文和动态中使用「推荐标签」。清空建议后重新填写，再应用和撤销，检查正文及原标签。模拟未完成的流式响应，确认无法直接写入文稿。

- 在桌面与手机上分别开启和关闭减少动态效果，打开搜索，确认输入框能直接输入。按 Tab 或向下方向键选中结果，停留片刻，再按回车打开文章。按 Esc 应返回搜索按钮，焦点移出后应关闭列表。
- 将浏览器默认字号设为 14、16 和 20 像素，分别在 896、1024 和 1280 像素的窗口宽度前后打开搜索。输入关键词后，应只看到一个可输入的搜索框。跨过分界宽度时，旧面板应收起。
- 在手机竖屏和横屏上搜索含连续英文长标题的文章，检查标题能换行，箭头完整可见，列表不需要横向滚动。
- 延迟加载调色板，单击按钮后恢复加载，确认面板能自动展开。重复测试双击、Esc、点空白处和页面跳转，确认取消后不会重新弹出。用 Tab 进入和离开面板，用 Esc 返回按钮。
- 同时打开两个后台窗口。在一处修改默认光效，另一处只改站名，确认两项都保留。再让两边都改光效，分别测试采用最新效果和保留本页选择。模拟系统保存失败，重试时不应重复写入已成功保存的站点字段。
- 用 320 像素宽的窗口逐一切换界面语言，检查调色板的五个图标和名称是否完整。用键盘展开语言菜单与用户菜单，快速关闭再打开，确认控制台中没有无效动画帧的警告。
- 在 Chromium 和 WebKit 中，分别拦截专栏、评论、账号设置的脚本或样式。恢复网络后点击对应模块的「重试」，确认已填的站名保留，样式完整，页面没有刷新或提交。连续失败两次，检查能否继续重试或手动刷新。
- 分别让博文正文和编辑器脚本先返回。加载编辑器失败后，已读到的正文应直接复用，未完成的请求应重新发起。让可视化编辑器首次加载失败，输入 Markdown，再切回可视化模式，确认正文保留。
- 在本地模拟系统设置读取失败，检查保存按钮是否禁用。点击重试并延迟响应，切换到概览后再打开设置，选择另一种效果。恢复旧响应，确认新选择保留，保存前没有写入配置。
- 在后台分别选取前台默认效果和后台个人效果。用两个前台标签页检查切换、关闭、刷新、跟随站点和站内跳转。确认个人关闭后修改站点默认值不会重新开启。分别测试五种效果、调节强度、触屏滑动、输入、拖动、系统和站内的减少动态效果。
- 在手机宽度下从概览恢复一篇文章，核对默认看板娘没有遮住「撤销恢复」。手动拖动后切换写作页，确认位置得到保留。打开发布设置时按 Tab，检查焦点不会移到被盖住的正文。

- 分别在亮色、暗色、手机横屏和竖屏打开首页和后台，检查芙宁娜动画是否在内容就绪后淡出。用触摸、按键和滚轮跳过，切换到站内其他页面应只显示顶部进度条。系统或站内开启减少动态效果后，重新打开页面应跳过动画。
- 在本地延迟加载后台脚本，跳过动画或等待两秒。检查「重载页面」和「返回前台」是否可用，重载后应保留语言。恢复下载后，等待提示应被登录界面替换。禁用 JavaScript 后仍应能返回前台。
- 在本地测试站置顶 20 条评论，从第二页选择回复并通过本站弹窗登录。检查输入框是否显示正确的回复对象，提交后能否看到刚发的回复。取消登录再单独登录，表单应恢复为普通评论。

- 打开注册表单，再在另一个管理窗口关闭[开放注册](./admin#开放注册)。提交旧表单应提示暂停注册。用已有账号登录并查看评论，再开启注册，确认受限文章和相册的入口恢复。
- 写一条评论，在另一个管理窗口开启评论人机验证。提交时应保留草稿并显示验证区域。改昵称后确认自己的回复和引用中的名字同步更新。
- 在 320 像素宽的手机上打开注册，依次聚焦邮箱、昵称和验证码。弹出键盘、横屏和滚到表单底部时，确认输入框与关闭按钮可见。切换到登录应回到顶部，关闭弹窗后焦点应回到原入口。
- 在本地用 [Turnstile 测试密钥](https://developers.cloudflare.com/turnstile/troubleshooting/testing/) 分别模拟成功与失败。验证通过前，发码、登录、注册和第三方入口应不可用。发码后完成新一轮验证，再提交六位验证码。测试失败重试、后台登录页切换语言及展开评论区。请勿把测试密钥用于正式站。
- 使用本地测试账号验证管理员、普通用户和访客三种身份。检查退出后的页面、后退导航以及登录专属段落。
- 发布测试博文、动态和相册。切换上传目标，在媒体库按存储位置核对记录，并检查评论权限、回复、点赞、置顶和删除。
- 分别用桌面和移动视口检查菜单、调色盘、音乐播放状态、看板娘和相册预览。
- 拖动看板娘到正文上方，滚动并展开手机评论，检查人物和左下角按钮保持可见，三枚功能图标可用。手动收起再唤回，停留至少 10 秒，确认人物仍可拖动。检查后台登录按钮可点击，前后台分别记住收起状态。
- 在本地延迟下载看板娘的渲染脚本。预览图出现前应能点到下方表单。图像出现后将人物从图片地址框上拖开，保持按住并恢复下载，确认能继续拖动。模拟脚本加载失败，输入一条评论草稿，点圆箭头重试，确认草稿和人物位置都保留。
- 点击站长头像进入介绍页，返回首页后检查分类栏。预览文章图片与动态图片，再从相册中间一张打开大图，检查左右切换、关闭和站内跳转。确认没有资源加载失败提示。
- 限速后在相册或动态刚显示缩略图时点选两张，确认只打开最后一张。等待时按 Esc、点别处或跳转，确认不会弹出旧图片。在 320 像素宽度下左右滑动图片工具栏，确认每个图标完整可点、关闭键始终可用。切换界面语言后检查按钮提示与读屏名称。
- 在慢速网络下播放一首本地曲目，依次切换动态、相册和归档，再使用后退和前进。等待响应时应能继续阅读当前内容，切换后播放器进度连续、看板娘保持显示、导航高亮与地址一致。快速连续点击时，进度条应在最后一次跳转完成后收起。
- 打开 `/rss.xml`、`/atom.xml` 和 `/sitemap-index.xml`。核对域名和 XML，并确认登录专属正文未出现在公开输出。

模拟服务可以验证协议和应用逻辑。第三方授权、短信和邮件送达、实际对象存储与在线音乐可用性还需各平台的测试账号或测试资源。
