# API overview

The browser uses the blog's same-origin `/api` routes. Most endpoints return JSON. Media responses stream bytes. OAuth callbacks complete browser authorization. The web client sends `X-Shirine-Session: cookie` for an HttpOnly session.

## Accounts

| Method and path | Purpose |
| --- | --- |
| `GET /api/health` | API health |
| `GET /api/auth/setup/status` | Check first-run setup state |
| `POST /api/auth/setup/admin` | Complete an authorized initial setup |
| `POST /api/auth/register`, `POST /api/auth/login` | Create a reader account or sign in |
| `GET /api/auth/me`, `POST /api/auth/logout` | Read the current account or sign out |
| `GET /api/auth/oauth/providers` | List enabled third-party providers |
| `POST /api/user/checkin`, `GET /api/user/history` | Reader check-in and history |
| `GET /api/user/profile`, `PUT /api/user/profile` | Read or update the signed-in account |

See [Turnstile](./turnstile), [OAuth](./oauth), [email](./email) and [phone signup](./sms) for the optional authorization steps.

## Content and media

- `GET /api/posts` accepts pagination and `view=metadata`. Read a post at `/api/posts/:slugOrId`. `/api/albums` and `/api/moments` list albums and moments. Restricted content requires the appropriate [access conditions](./permissions).
- `GET /api/config/site` and `GET /api/config/system` return site and public system settings. Administrative configuration requires an admin session.
- `GET /api/storage` and `PUT /api/storage` manage private storage destinations. Use `POST /api/storage/:id/test` to check listing access.
- `POST /api/upload` accepts multipart fields `file` and optional `storage`. List files with `GET /api/upload` using `storage` and `cursor`. Use the returned signed `/api/blob/` URL when displaying a file. The Worker also checks the file's content permissions.

## Discussions

The discussion key combines the resource type and its numeric ID, such as `post:15`, `moment:8` or `album:3`. A new item can set `commentPolicy` to `public`, `login_required` or `off`.

| Method and path | Purpose |
| --- | --- |
| `GET /api/discussions/:key` | List messages by page |
| `POST /api/discussions/:key` | Post text and optional images. Set `parentId` for a reply. Guests provide a name. |
| `PUT /api/discussions/:key/likes/:id` | Set the boolean `liked` state |
| `GET` or `PUT /api/discussions/:key/policy` | Read or change the policy as an administrator |
| `GET /api/discussions/moderation` | Browse comments as an administrator |
| `PUT` or `DELETE /api/discussions/moderation/:id` | Change `pinned` or delete a message |

[Comments and private storage](./comments-storage) covers visibility, moderation and provider setup.
