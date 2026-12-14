# Cloudflare Turnstile 人机验证

访客完成验证后，浏览器将一次性验证结果交给本站，Worker 使用配套的私钥向 Cloudflare 验证。

## 开启验证

1. 在 Cloudflare 控制台[创建 Turnstile 组件](https://developers.cloudflare.com/turnstile/get-started/)，添加实际使用的 Pages 域名或自定义域名。
2. 将私钥设置到 `CF_TURNSTILE_SECRET` 后重新部署。Worker 中配置的私钥优先于管理后台保存的备用私钥。不要把私钥填在站点密钥栏。
3. 在 `/admin/` 的系统设置中找到 Turnstile，填入公开的站点密钥，开启验证并保存。
4. 保留当前管理员窗口，在另一个浏览器会话中测试前台登录、注册和后台登录，确认通过后再关闭原来的管理窗口。

## 验证范围

普通账号登录、注册和[第三方授权](./oauth)都需要先完成验证。第三方授权成功返回时，使用本次验证对应的一次性状态。重新发起授权需要重新验证。发表评论和回复时也要完成验证。

[Turnstile 令牌](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/)有效期为五分钟，每个令牌只能使用一次。过期时请重新加载验证组件。若没有出现验证区域，检查绑定域名、站点密钥和同域 `/api/config/system` 的响应。私钥未配置或与站点密钥不配对会导致服务端验证失败。
