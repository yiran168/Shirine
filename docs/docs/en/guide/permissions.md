# Accounts, access and points

## Accounts

The first superadmin signs in with deployment credentials or completes the [setup wizard](./deploy). When [registration is open](./admin#allow-registration), ordinary signup and first-time third-party authorization create readers. Readers can earn points and join discussions. They have no dashboard access.

Open **/admin/ → Users → Workspace access**, choose a level and confirm. Staff accounts use the `admin` role with one of three levels.

| Access | Capabilities |
| --- | --- |
| Read only | View the overview, saved drafts, restricted posts, albums, comments and media. Preview and copy site links. |
| Editor | Also create, edit and publish content, upload media, use personal working copies, revisions and configured AI tools, set comment policies, reply and like. |
| Manager | Also delete content and media, moderate discussions and friend requests, manage accounts, points, storage and settings. |

**Read-only staff can see restricted content.** Give access only to trusted collaborators. Read-only accounts cannot comment or like. Personal working copies belong to the author. Staff accounts do not use reader points.

Only the owner can grant or revoke manager access. Managers can switch others between member, read-only and editor access. Staff cannot change their own level or the owner's. Changing a level invalidates the affected account's sessions. Sign in again to use the new access. Existing administrators retain management access on upgrade.

Open the avatar menu and select your name to edit your display name, see your comments and read incoming replies. You can also select your own avatar in a discussion to edit your name.

| State | Menu items |
| --- | --- |
| Guest | Sign in, plus Sign up when registration is open |
| Reader | Daily check-in, Change avatar, Sign out |
| Administrator | Admin panel, Change avatar, Sign out |

Choose from 50 preset character avatars. The menu updates when a new avatar is saved. A reader who has checked in sees **Checked in today** until the next day. Administrators have no daily points action.

## Security and recovery

Open account security from your avatar. Changing a local password requires the current password and signs out other devices. Signing out everywhere also ends the current session, so save your work first. Manage a third-party account's password on its provider's site.

Configure [email](./email), enable verified-email recovery and save. Existing readers can verify their address from account security. A password reset requires a verified mailbox and a code valid for five minutes. Complete Turnstile first if enabled. Closing registration leaves recovery available. Verified readers can also opt in to [email notifications](./webhook).

Only owners and managers can access the [AI workbench](./workbench) to moderate comments, create posts and moments or manage individual reader accounts. Change staff permissions in user management.

## Access rules

- **Public** content is readable without an account. A public article may contain individual [members-only sections](./comments-storage).
- **Login required** content is available after signing in.
- **Points required** content can be unlocked by spending check-in points. The purchase belongs to the account and item. Reopening it on that account does not spend points again.
- **Passwords** may apply alongside other requirements. Expired password access can require another verification even when the points purchase is still valid.

If the price changes while the page is open, the unlock button asks you to refresh and review the new price. That attempt costs no points. Earlier purchases remain valid.

### Covers, photos and thumbnails

A locked post or album uses the same soft-focus landscape on its card and detail page. The build blurs public landscapes bundled with the site. Existing posts and albums pick up this change automatically. Locked albums also show their title, public description, total photo count and access prompt. The API omits the actual cover, first photo and thumbnail URLs until the reader meets every requirement. Selecting the first photo as a cover does not make it public. An image used only inside a members-only article section also stays out of the public preview.

The media library checks current access for originals, thumbnails and link renewal. When the same file is attached to both public and restricted content, the restriction still applies. Upload a separate public preview for public content.

Keep storage private. For R2, check both [the managed domain and custom domains](https://developers.cloudflare.com/r2/buckets/public-buckets/). Files on external hosts, in public buckets or in the site's public directory may be served directly. Changes to blog permissions cannot recall copies already downloaded.

A discussion inherits its item's reading requirements. Eligible visitors can reply or like a comment only when allowed by the discussion policy. Review [comments and storage](./comments-storage) for moderation and media access.
