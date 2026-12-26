# AI workbench

Owners and accounts with **Manage** access can open the workbench from the dashboard or at `/admin/ai/`. It starts paused. Read-only and editor accounts cannot run workbench tasks. The editor's [writing assistant](./writing) can be used independently.

## Switching views without losing edits

Use the dashboard's AI workspace link or the workbench's return link to switch views. The header stays in place while Shirine checks your management access. On a slow connection, choose **Cancel** or press `Esc` to stay on the current page. If the connection fails, retrying the session check does not resubmit a task.

- If a page fails to load, choose **Cancel** to keep any unsaved edits. Open the view again when your connection returns. Shirine will retry missing styles. If a direct link stalls, you can reload that page or go back to the public site.
- If asked to discard a brief, execution settings or article edits, choose **Cancel** to keep editing. Confirming discards the unsaved input once the switch succeeds.
- Wait for a task or save to finish before switching views. Use **Pause all** to stop automatic processing. Cancelling navigation leaves running tasks alone.
- Signing out in another tab forces the current page to recheck your session. Save important changes before signing out.

Pausing keeps unsubmitted post and moment briefs in this page. Switch tasks to retrieve each brief and publishing choice. Save important text before refreshing or closing the page. If another manager grants wider permissions, pending input returns to preview.

When another manager changes the settings while you edit them, compare the latest settings with the proposed merge. Load the latest settings or keep your edits, then review the result and authorize it again. Saving invalidates existing previews. They remain in the full activity history and no longer count toward pending confirmations.

## Try it with a draft

1. Enable the writing assistant in system settings. Save the provider URL, key and model. In **Execution settings**, check the displayed domain and model.
2. Select **Confirm every task**, set a daily budget, review the permissions and choose **Enable and save**.
3. Start a post and select the draft destination. For example, ask for a guide to rainy-day photography with three indoor exercises for a first-time camera owner.
4. Review the title, body, description, category and tags. Confirm the task, then open the editor to check facts, add a cover and set permissions. Canceling a preview leaves the site unchanged.

## Choose a mode

| Mode | Incoming comments | Writing and account changes |
| --- | --- | --- |
| Confirm every task | Use the existing moderation policy. Select a comment for analysis when needed. | Review and confirm each task. |
| Auto-moderate | Check eligible new comments and move high-confidence removals to recovery. | Confirm each task. |
| Full access | Toggle automatic moderation separately. | Authorize writing and account actions independently. Turn off direct execution on any individual task to see a preview. |

**Full access** is limited to the actions you enable. An administrator still starts writing and account tasks. The workbench cannot grant administrative privileges, change credentials or run arbitrary code.

- **Writing** creates new content. Posts include a title, description, body, category and tags. Moments include text, mood, category and tags. Publishing makes the result public with comments enabled. For a password, points, members-only access or closed comments, save a draft and edit it first.
- **Moderation** works on published and queued text comments. A spam, scam or abuse removal can run automatically when it meets the configured score. The default is 95, adjustable from 80 to 100. Lower-scoring removal proposals require review. Ordinary or uncertain comments keep their current status. A queued comment still needs approval to go live. Pinned, staff and previously processed comments are excluded from automatic removal.
- **Account management** applies one action to one selected reader. Suspend or restore the account, mute comments for 1, 7 or 30 days, unmute or change points by up to 1,000 in either direction. Balances cannot become negative. For direct execution the returned action and amount must match your selection. Asking for a suggestion always requires confirmation.

[Comment management](./comments-storage) also lets you switch automatic review on or off. Batch review of the existing queue proposes a decision for each text comment. Each call uses one unit of the daily allowance. Batch review leaves publication and removal to staff. Check the service, model and threshold before enabling automatic removal.

## Review, recover and pause

Filter **Activity** by task type and state together. Open a record to see who started the task, when the model responded, who applied the change and who reversed it. New records include the original balance, mute deadline or publishing details where applicable. Compare them with the current values after later edits. Older records may lack these details.

Check progress after submitting. Once the server confirms cancellation, it will reject later writes from the task. The provider may already have received and billed the request. After a disconnection, check running tasks before resubmitting. Refreshing progress never calls the model. Jobs still running after three minutes expire. Previews last 24 hours and records last 90 days.

Filter eligible actions, inspect the impact and confirm a reversal. It remains available for up to 24 hours. Later edits, account changes or an expired mute can end the window earlier. Each action can be reversed once.

- Withdrawing a published post or moment preserves its text and comments as a draft. Sent notifications cannot be recalled.
- Reversing points posts a balancing entry. Insufficient credit prevents the deduction.
- Reversing a ban or unban requires the user to sign in again. A restored mute uses its original expiry.

Comments removed by the workbench can be restored for seven days. Pending comments go back to the queue. Check the result if the original content has changed. Manual deletions, published writing and account changes are outside this recovery area.

**Pause all** stops new work and keeps recovery available. Saving different execution settings invalidates outstanding previews. Check and save the settings again after changing the provider or model, or if the authorizing account loses management rights. Review removals regularly. A model score cannot guarantee accuracy.

## Data and usage

The provider receives comment text without images or account details. Writing tasks send your instructions and common categories and tags drawn from up to 200 recent public entries of the same type. Account tasks send your instruction. The dashboard selects the target locally. Keep secrets and sensitive information out of prompts. Explain third-party processing in the site's privacy notice before enabling automatic moderation.

The daily workbench budget is shared across the site. It defaults to 50 calls, accepts 1 to 500 and resets at midnight UTC+8. Failed calls that already reserved a slot count. You can still confirm valid previews when the budget runs out. Your model provider may charge separately. Also monitor [Cloudflare usage](./capacity).
