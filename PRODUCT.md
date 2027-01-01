# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Daymark is for someone keeping track of their own recurring activities. They might check whether they took a pill or used their eye drops, look up when they last changed the sheets, or log a workout.

## Product Purpose

Answer "Did I already do this?" A person should be able to find the relevant activity in Today, see what they recorded, and confirm it with one tap. They can undo a mistaken tap immediately.

## Positioning

The same record serves the person checking a routine today and looking it up later. Named slots distinguish morning from evening. Extra occurrences have their own entries. People can delete them in the editor and undo a new or deleted occurrence, including its stock change. A repeat-after-completion tracker starts its next interval on the recorded day of its latest confirmed slot or extra occurrence. Skips leave the due date in place. For medication, confirming a linked occurrence can also record the stock used.

## Operating Context

Today separates scheduled progress from optional logging. People can show just the scheduled slots or see off-day activities alongside them. Each tracker lists today's extra count and the latest known extra time. People log activities as they happen, record a missed entry for yesterday directly from Today, and use Weeks to review or correct a particular day. Tracker history brings recent slots, notes, and extra occurrences together. People can edit a specific record or review its conflict directly from that list. When someone remembers only a detail, Journal searches across trackers and dates. They can see the rest of a matching day, correct an entry, and return to their results. Patterns helps them see frequency and gaps over time. Inventory shows how much of a supply is left. A person can create and link a new supply while setting up a tracker, with a single save.

## Capabilities and Constraints

- Activity and inventory tracking are free to use in a browser without an account. Once the app has downloaded, logging, review, inventory, and backups work offline.
- Daymark Preview installs alongside Daymark for testing. It has its own on-device workspace, with no accounts or sync. Reminder settings stay on the device. Preview can display test notifications on demand. Scheduled delivery is disabled. Use sample data only.
- Invited accounts add cross-device sync and scheduled notifications. Signing in opens a separate workspace. Moving local history into an account requires an explicit backup import.
- Unknown means unrecorded. Skipped means the person deliberately recorded a skip. Conflicting edits stay visible until the person chooses a version.
- Scheduling reminders requires signing in. People choose a time, cadence, and lock-screen detail level for each reminder on a tracker or slot. A reminder opens Today and never records an activity. Reminders run independently of completion and pause on archive. Signing out stops delivery on that device and keeps reminder preferences for the next sign-in. Only active accounts receive scheduled notifications. Reminders keep repeating in the last saved time zone without periodic app visits. Opening Daymark online updates the time zone after travel. Web Push needs a connection and an active subscription and can arrive late or fail.
- Archiving keeps a tracker's history and past stock deductions. People can undo an archive or restore trackers later. Selection works on one list at a time and can be narrowed by category.
- Permanent deletion requires confirmation and removes the selected trackers and their full history. People review any increase in linked stock before confirming. Local deletion works offline. Account deletion requires a connection and takes precedence over unsynced edits on other devices when they reconnect. Saved backup files and other workspaces remain separate.
- An activity keeps its recorded day after travel. Times display in the device's zone with a separate date when needed. A clock correction uses that local date.
- Journal includes archived trackers and retired slots. Searches stay in the active view and out of shared links, backups, and sync.
- People can export their history and check a saved backup against the active workspace. Device loss or clearing browser data can erase the browser's copy.

## Product Principles

- Keep the everyday confirmation fast as tracking and inventory gain detail. Put notes, corrections, and stock history within reach of the person who needs them.
- Preserve the whole single-device workflow. Someone opening Daymark offline after setup must be able to check, record, and correct an activity without signing in.
- Show what the record supports. A blank slot leaves the question open. Undoing a linked confirmation restores the quantity it consumed.

## Evidence on Hand

The [README](README.md) describes the supported workflows and storage limits. The [local workspace scenarios](tests/browser/local.spec.ts), [journal scenarios](tests/browser/journal.spec.ts), and [inventory scenarios](tests/browser/inventory.spec.ts) exercise those behaviors in the browser.
