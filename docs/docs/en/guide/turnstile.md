# Cloudflare Turnstile

Turnstile verifies a visitor before a protected action. The browser receives a public sitekey. The server uses the matching secret to validate the result.

[Allow registration](./admin#allow-registration) controls whether the site accepts new accounts. You can pause registration while keeping verification on.

## Enable verification

1. In the Cloudflare dashboard create a [Turnstile widget](https://developers.cloudflare.com/turnstile/get-started/) for the public blog hostname. Add the actual Pages hostname or the custom domain used by readers.
2. Put the secret in `CF_TURNSTILE_SECRET` and redeploy. This Worker secret takes precedence over the fallback secret stored through admin settings. Keep it private.
3. In `/admin/`, open **System settings → Registration and verification**, enable the scopes you need under Turnstile, enter the public sitekey and select **Save registration and verification**. Both scopes use the same key pair.
4. Keep the current admin session open. In a separate browser session check the blog sign-in, signup and admin login forms before closing the original session.

## What is verified

- **Sign-in and registration** covers public and dashboard sign-in, signup, sending registration codes and [third-party authorization](./oauth). Each new authorization attempt needs a fresh challenge.
- **Comments and replies** covers public comment forms for guests and signed-in users, including staff. Signed-in editors and managers replying to an existing comment from the dashboard do not need a second challenge. The server checks the account, content access, discussion policy and parent comment. Reading and liking are unaffected.

The two switches are independent. After an upgrade, comment verification starts with the previous verification setting. To verify only account actions, leave **Sign-in and registration** on and turn off **Comments and replies**. To check the result, reload a public discussion in a separate window and check for the widget below the comment box.

[Turnstile tokens](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/) expire after five minutes and are single-use. Reload the widget when a challenge expires. If it fails to appear, check the configured hostname, the public sitekey and the response from `/api/config/system`. A missing secret or a mismatched pair can cause server verification to fail.
