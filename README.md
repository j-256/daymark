# Daymark

Daymark is a compact tracker for medications, chores, exercise, and home maintenance. It runs at [daymark.lasers.app](https://daymark.lasers.app) on Cloudflare Workers and D1.

- Open a tracker name on Today to edit the named slot or choose Edit beside a specific record in its history. Trackers also offers history for unpinned and archived items.
- Search notes, tracker names, and slots across dates in [Journal](#journal), then open a matching day to see what else happened
- Tap a Today status to confirm, with Undo for mistakes. When the list mixes scheduled and optional slots, **Scheduled only** shows which slots count toward the total. **Show all** brings back off-day and as-needed items.
- Open the extra count beneath a tracker to see its history. Today shows the latest recorded extra time when available. Extras leave the scheduled marks and progress count alone.
- Choose Record for yesterday on Today, then tap the slot you missed. Undo restores its previous state and linked stock. Select the slot name to edit its note or time.
- Cycle weekly cells through unknown, confirmed, and skipped; open Details to choose a date and review slots, notes, and extra logs
- Give a tracker separate named slots, such as morning and evening; log additional occurrences separately
- Sign in to set [reminders](#tracker-reminders) for a tracker or slot and choose what each notification shows on the lock screen
- [Archive or permanently delete trackers](#removing-trackers) individually or by category
- Use Trackers > Reorder to move items up or down; changes save offline and sync across devices. Weekly chores stay complete for their week
- Choose Repeat after completion for chores such as watering a plant. Today shows when the tracker is next due, counted in calendar days from its last confirmed slot or extra occurrence. The first occurrence is due immediately.
- Explore 7, 28, or 90 days of patterns, per-slot counts, and average gaps within the selected range
- Track activities and inventory for free without signing in. History stays in this browser
- Keep logging offline after the app finishes downloading; invited accounts can sync across devices
- Export complete JSON backups and import them on another device or into an invited account
- Check a saved backup against your history, review changes since that copy, and request browser storage protection
- Track medication stock, record refills, review stock history, and flag low supplies in Inventory
- Optionally link a tracker to a supply and deduct a quantity for each newly confirmed slot or extra log; Undo restores stock
- Open the gear dropdown for appearance, layout, Sync now, or All settings; system appearance and Automatic layout are the defaults

Concurrent edits to different records merge automatically. Different edits to the same record remain visible as a conflict until you choose a version. Device clocks and newer snapshots never decide which change wins. Unknown means unrecorded, including an explicitly cleared entry; skipped is a deliberate record.

## First use

Open Daymark and start adding trackers. No account is needed for Today, Weeks, Journal, Patterns, Inventory, or Settings. "On this device" identifies the local workspace. Install the PWA from your browser for a home-screen shortcut. Keep the first visit online until the service worker has cached the complete app.

Main views keep their place in the URL with `#today`, `#weeks`, `#journal`, `#patterns`, `#inventory`, `#trackers`, and `#settings`. You can bookmark or share a view, reload it, and use browser Back and Forward, including offline after the app is cached. Empty or unknown fragments open Today. Signing in or out returns to Today and updates the URL. Reopening an existing account preserves a direct link. URLs identify the view without containing tracker or account data.

The local workspace makes no account, sync, or push API requests. Logging, navigation, journal search, patterns, inventory, and backups run locally. Cached public navigation uses the app shell without fetching a new page. Browsers can still check for service-worker updates, and a changed release downloads a new shell. Clearing or evicting the cache requires another download. Literal zero network traffic across every browser lifecycle is not guaranteed. See [MDN's service-worker lifecycle](https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API/Using_Service_Workers).

Online sync accounts are invite-only. Choose Sign in for sync if the owner has created an account for you. The owner uses [/admin](https://daymark.lasers.app/admin), protected by owner-only Cloudflare Access, to create accounts and share initial credentials privately. There is no invitation or password recovery email. Users can change passwords in Settings; the owner can reset passwords and deactivate accounts. Public self-registration is disabled by the server.

Signing in opens that account's separate history. It never uploads the local workspace automatically. Signing out returns to the local workspace and preserves account history on the device. To move history, export a backup, open the destination workspace, enable "Import from another workspace" in Settings, and import the file. Imported history in an account is then eligible to sync.

## Tracker reminders

Sign in with an invited account to schedule reminders. Open **Trackers** and tap the bell next to an activity. Choose the whole tracker or a slot, set a local time, and repeat daily, on selected days of the week, or every few days from a start date. Use **Add reminder** for another time. Each reminder has its own **Show activity and slot on lock screen** checkbox. Leave it off for a generic Daymark check-in. Turn it on to include the tracker name and any selected slot's name and time. Anyone who can see notification previews may see those details.

Choose **Enable and save reminders** and allow notifications. On [iPhone and iPad](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/), add Daymark to the Home Screen and open it there first. Tap a notification to open Today. Logging or skipping an activity does not cancel a scheduled reminder. Archive pauses reminders, restore resumes them, and permanent deletion removes them. Removing a slot pauses its reminders until you select a different slot or the whole tracker.

In **Settings > All settings > Notifications**, show a local test or turn off delivery for the device while retaining reminder preferences. Preferences stay on this device for each account, outside sync and backups. Signing out stops delivery here. Enable notifications again after signing back in to resume. The scheduling service associates the browser's push address, time zone, reminder times, and repeat rules with your account. The service worker gets display text from this device. Notification setup sends no tracker names, slot names, or history.

Web Push can reach a closed app. It requires network access, browser support, and [server configuration](docs/deployment.md#web-push). Reminders repeat without periodic app visits while the account is active and the push subscription stays valid. Session expiry requires signing in again to edit reminders. Daylight saving changes are automatic. After traveling to a different time zone, open Daymark online to switch the schedule to local time. A skipped clock minute has no alert and a repeated minute uses its first occurrence. Delivery can be delayed, missed, or reduced to a generic check-in if local data is unavailable. Use a separate alarm for time-critical routines.

## Removing trackers

Open **Trackers**. Choose **Archive** to take a tracker off the active list and keep its history in Journal. Undo reverses the change. You can also choose **Show archived trackers** and **Restore** later. Undo after adding a tracker sends it to the archive.

Use the trash icon to review a permanent deletion. For a group, choose **Select**, optionally filter by category, and tap the rows or **Select all**. Choose **Delete** and review the names, entry count, and any changes to linked inventory. **Delete permanently** removes the trackers, all their entries, notes, extra logs, and previous edits. Removing recorded consumption increases the displayed stock count. Independent stock changes and inventory items stay in place.

Deletion cannot be undone. On this device, it works offline and applies only to this browser's local workspace. In a synced account, sign in and connect first. Other devices remove their copies, including any unsynced edits to the deleted trackers, when they next sync. Offline copies can remain until then. Changes to other trackers still sync.

Deletion leaves downloaded backups and other workspaces alone. A workspace that knows about a deletion rejects a backup containing that tracker. Export a new backup after cleanup. A fresh local workspace without that record can import an old file. See [deployment and recovery](docs/deployment.md#permanent-deletion) for provider retention and restore precautions.

## Journal

Open Journal to look through the active workspace, including unpinned and archived trackers. For example, searching for `garden basil` finds a note that mentions basil on a tracker called Garden. Each word can match the tracker name, slot, or note. Capitalization does not matter. Select a tracker or entry type to narrow the results. **With notes** includes notes on unknown slots. Cleared slots without a note and deleted extra logs stay out of the list.

The calendar starts at the latest matching month. On a short screen, choose **Calendar** to open it. Dots under a date show one, two, or at least three matching entries. Use the arrows or the month menu to jump between months with matches. Select a marked date to focus on that day, or select it again to see its month. **All dates** removes the date restriction. **Clear filters** resets the search, tracker, entry type, and date.

Choose **Show full day** beside a match to bring in other entries from that date. The original results carry a **Match** label. **Matches only** returns to the filtered list. Use **Show older entries** to read further back. The calendar and search cover the whole history even before you load more rows.

Use **Edit** to correct a slot or the time and notes on an extra occurrence. Editing an extra keeps its recorded day and original stock use. Choose **Delete extra occurrence** in its editor to remove it and restore the stock. Both logging and deleting an extra offer **Undo**. **Review** opens the selected conflict. A disputed entry shows no single note or time until you choose a version.

Times use your device's time zone. When the local clock falls on a different date from the activity, Daymark shows that date alongside the time. Editing the clock keeps its local date and leaves the activity on its recorded day.

Search runs offline. Daymark adds only `#journal` to the URL. Leaving Journal or reloading resets the filters.

## Appearance and layout

The gear opens quick controls for System, Light, or Dark appearance and Automatic, Compact, or Wide layout. All settings opens the local workspace or account and backup controls. These preferences stay on the device and work offline. Sync now is available after sign-in when the local account is ready and the browser is online.

Automatic follows the window width. Compact caps the app at phone width, with stacked weekly labels and phone-sized dialogs. Wide uses desktop spacing and columns; on smaller screens the main content scrolls horizontally while the gear and navigation remain reachable. Choose Automatic to return to the normal responsive layout. The same choices are available in the full Settings screen.

## Medication inventory

Open Inventory to add a medication, its unit, quantity on hand, and low-stock threshold. Use Refill for incoming stock and Use / discard for quantities used outside a linked tracker or removed from the supply. History lets you undo or restore stock changes. To correct a count, record the difference as a refill or a use/discard. Archiving preserves stock history and deductions from existing links.

In a tracker's settings, select an Inventory item or choose **Add medication** to enter a new supply without leaving the form. Set the quantity per occurrence. **Save tracker and medication** stores the tracker, supply, and opening balance together on this device. Cancelling the draft saves none of them. Undo after saving a new tracker archives the tracker and keeps the supply in Inventory.

Each newly confirmed named slot or extra log consumes the specified quantity. Clearing or skipping the entry, deleting an extra log, or using Undo restores it. Changes to notes or tracker links preserve the amount already recorded, and earlier confirmations are not backfilled. A tracker uses the same quantity for each of its slots and extra logs. Quantities support up to three decimal places, including fractional tablets.

Refills recorded independently on offline devices add together on reconnect. Conflicting consumption or stock changes show "Quantity needs review" until resolved; no device's newer balance replaces another's changes. Negative stock remains visible and does not prevent activity logging. Low stock is a quantity threshold, with no refill ordering, pharmacy connection, or notification service.

## Development

Requires Node 24 or newer and npm. No Cloudflare credentials are needed for local development or verification.

```sh
npm ci
npx playwright install chromium
npm run db:local
npm run dev
```

For an installable, on-device test build with its own icon and storage, see [Daymark Preview](docs/deployment.md#daymark-preview). Run `npm run test:preview` to build and check that version locally.

Open http://localhost:5184 to use the local workspace. For account testing, open http://localhost:5184/admin and create a local owner account. The local owner email is `owner@example.com`; Wrangler simulates the Access identity. Local data and credentials are independent of production. `npm run dev` serves a built client; restart it after client changes.

### Design tooling

With the Impeccable skill installed for your user, open Daymark in Codex or Claude Code. The project hooks call the launcher in `~/.agents/skills/impeccable` for Codex and the active Claude configuration directory's `skills/impeccable` for Claude Code. Open `/hooks` in Codex to review and approve the project hooks, then start a fresh session in the checkout. Run `$impeccable hooks status` to check the wiring. Direct edits to UI files get immediate feedback on issues such as gradient text and contrast. At the end of the turn, the detector checks the touched files against its full rule set.

For live editing, run `npm run dev:design` after `npm ci`, then ask the agent in the same checkout to run `$impeccable live`. Open [the design preview](http://localhost:5173/), pick an element, describe a change, and press Go. Vite serves the on-device workspace with hot reload and a disposable copy of the HTML for the picker. Open the Wrangler server on port 5184 for account, sync, and offline-shell testing.

### Verification

Run the same checks used by CI:

```sh
npm run verify
```

This checks formatting, TypeScript, domain and storage behavior, native authentication against local D1, browser flows, the built offline shell, production configuration, a Worker deployment dry run, and dependency security advisories. Linux CI also installs Chromium's system dependencies with `npx playwright install --with-deps chromium`.

Playwright starts its own Wrangler server on port 5197 and stores its local D1 data in `.wrangler/playwright`. You can leave `npm run dev` running on port 5184 during verification.

The GitHub repository is public. The Verify and deploy workflow runs on pushes, pull requests, and manual dispatch, using Node 24 and Chromium on Linux. Changes to `main` require a pull request and a passing `verify` check. The local integration queue also runs `npm run verify` before publishing an approved task and follows GitHub's branch protection when merging.

Verified changes to protected `main` deploy automatically through the `production` environment, without a separate deployment reviewer. Only the release step receives production credentials. It validates the verified build, checks migration history, records a recovery bookmark when needed, applies reviewed compatible migrations, and activates the exact uploaded Worker version. Pending manual migrations stop the release. See [deployment and recovery](docs/deployment.md) and [migration authoring](docs/migrations.md).

## Data and operational limits

Browser history is stored in isolated local and account workspaces in IndexedDB. Settings exports a complete JSON backup, including tracker definitions, archived records, inventory, stock changes, activity, and conflict history. Imports validate the operation graph and merge atomically without replacing existing edits; repeated imports do not duplicate operations. A backup from another workspace requires the explicit import checkbox. Appearance and layout preferences stay on the device and are not included. Treat backups as private activity history. Offline storage remains on the device after sign-out, so use a trusted browser profile. Daymark requests notification permission when you enable reminders or request a test in Daymark Preview. It requests no location or camera permissions.

In Settings, choose Request storage protection to ask the browser to retain this site's data against automatic eviction. The browser can decline or lack this feature; logging and backups remain available. Chrome and Edge normally decide automatically without a permission prompt. Installing or bookmarking Daymark and using it regularly may help a later request succeed, but cannot guarantee approval. Firefox normally displays a prompt. The app cannot grant this permission itself. Protection covers the site's local and account workspaces together, but does not protect against clearing browser data or losing the device. See [how browsers grant persistent storage](https://web.dev/articles/persistent-storage#how_is_permission_granted) and [browser storage persistence](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria).

To keep a recovery copy, choose Export backup, save the file in a backed-up folder, then select the saved file with Check backup. Checking validates the complete history and compares its operation IDs and content with the active workspace without importing it. Only a complete checked file records a backup checkpoint. Settings shows its check time and changes since that copy; a dismissible reminder appears for existing history without a checked copy, or for new edits when the checked copy is at least a day old. Remind me tomorrow postpones the reminder without claiming a backup exists. Download requests, imports, and successful sync do not establish a checked backup. Checkpoints and postponement belong to each workspace on each device.

New exports include a SHA-256 integrity check; old unsigned backups remain readable. Integrity metadata detects altered files and does not encrypt private history. Normal checking and importing support files up to 20 MB and 50,000 operations. If an export exceeds these limits, Download raw history preserves the complete file for assisted recovery; that file cannot be checked or imported through the normal controls. See the [restore rehearsal](docs/deployment.md#personal-restore-rehearsal) before depending on a device for daily use.

The server appends edits to activity history until someone explicitly deletes the tracker. Archiving a tracker and removing a slot preserve its history. V1 has no shared trackers, automatic pruning, or scheduled backup export. Backup reminders appear only inside the app. Times are displayed in the viewing device's local time; the recorded calendar day stays fixed. Editing notes preserves the original instant, and changing an ambiguous daylight-saving time offers a choice between its first and second occurrence.

See [deployment, recovery, security boundaries, and Cloudflare Free-plan assessment](docs/deployment.md). Licensed under [AGPL-3.0-only](LICENSE).
