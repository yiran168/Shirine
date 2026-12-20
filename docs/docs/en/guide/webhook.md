# Reply, moderation and friend request notifications

## Receive replies

Sign in and open the avatar menu. An unread indicator leads to replies and their original threads. In-site reminders work independently of email.

1. An administrator configures a sender and credentials in [email settings](./email), enables subscriptions for replies and site updates and saves the settings.
2. Open account security from your avatar. If your address is unverified, request a code and enter the code from your own mailbox. Complete [Turnstile](./turnstile) if enabled.
3. Enable reply email in your subscriptions and save. Clear the same checkbox and save to unsubscribe. Owners and managers may also opt in to notifications about queued comments and friend requests.

Enabling the feature leaves each user in control of their own subscription. Messages describe the event and where to review it. Replying to yourself does not send a notification. A staff event can notify up to 20 eligible managers by email.

## Send Feishu group reminders

Owners and managers can enable reminders for pending comments and friend requests separately under system settings.

1. Add a [Feishu custom bot](https://open.feishu.cn/document/client-docs/bot-v3/add-custom-bot) to the intended group. Enable signature verification and save the webhook URL and signing secret.
2. Enter the full URL starting with `https://open.feishu.cn/open-apis/bot/v2/hook/`. If the bot verifies signatures, supply its matching secret. Select events and save.
3. Submit a comment requiring moderation with a test account. Look for a generic reminder in the group, then review it in [comment management](./comments-storage). Reminders omit comment text, images, email addresses and sign-in links.

Leave credentials blank to retain the saved values. When changing the URL, enter the corresponding secret again. You can disable the bot and clear its credentials. Keep both values private.

## Troubleshooting

Check the event type, the saved subscription and the verified address. Verification, recovery and notifications share the site's email budget. A separate cap reserves capacity for account emails. Feishu reminders are limited to five per minute. Delivery failures leave submissions and moderation available in the dashboard.
