# Cloudflare Turnstile

Turnstile verifies a visitor before a protected action. The browser receives a public sitekey. The server uses the matching secret to validate the result.

## Enable verification

1. In the Cloudflare dashboard create a [Turnstile widget](https://developers.cloudflare.com/turnstile/get-started/) for the public blog hostname. Add the actual Pages hostname or the custom domain used by readers.
2. Put the secret in `CF_TURNSTILE_SECRET` and redeploy. This Worker secret takes precedence over the fallback secret stored through admin settings. Keep it private.
3. In `/admin/` open the Turnstile section in system settings, enter the public sitekey, enable verification and save.
4. Keep the current admin session open. In a separate browser session check the blog sign-in, signup and admin login forms before closing the original session.

## What is verified

Password sign-in, normal signup and [third-party authorization](./oauth) require verification when enabled. Complete the challenge before choosing a provider. The return from a successful authorization uses the verified one-time state. New authorization attempts need a fresh challenge. Posting a comment or reply also requires verification.

[Turnstile tokens](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/) expire after five minutes and are single-use. Reload the widget when a challenge expires. If it fails to appear, check the configured hostname, the public sitekey and the response from `/api/config/system`. A missing secret or a mismatched pair can cause server verification to fail.
