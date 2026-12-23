# Changelog

All notable changes to Habits are documented in this file. API, web and mobile always share one version.

The format is based on [Keep a Changelog 1.1.0](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

Versions before 2.0.0 (the legacy app made of three separate projects: Fastify server, React web and Expo mobile) are not detailed here; their code is kept in the git history at the tag `legacy-1.x`.

## [Unreleased]

## [2.52.1] - 2026-12-23

### Fixed

- Version 2.52.1 prevents a late local read on Android from restoring outdated progress after a completion, undo or reversal. Today also refreshes successful changes if the last of several saves fails.
- The web home link now has a 44 px minimum touch height. Keyboard users can skip the navigation and focus the main content on signed-in pages.

## [2.52.0] - 2026-12-23

### Changed

- Version 2.52.0 lets Android remove identified notifications that have expired, lost their last pending item or no longer match notification preferences. Dismissed alerts stay dismissed. Notifications received in the background may require manual dismissal if Android does not provide enough information to identify them.

## Versions 2.16.3 through 2.51.0

### Changed

- Version 2.51.0 groups progress, quick entries and overdue actions inside each Android habit card in Active and History. The chart opens progress details. The overflow menu includes linked occurrences and moving items between General and Archived. Cancelled tasks distinguish a previous completion from the current status.

### Fixed

- Version 2.50.1 preserves a completion made on another device when you undo an offline reminder. Once sync takes the change, Undo opens Today for review. A detected clock discrepancy also limits reminders to review.
- The notification service rechecks settings and devices before each delivery and ignores receipts for devices that changed accounts during dispatch.

### Added

- Version 2.50.0 adds Review to reminders received while the Android app is open. Enable in-app confirmation in notification settings to complete one eligible item after reviewing its name. Offline changes can be undone before sync picks them up. Tapping a system notification continues to open Today.
- Version 2.49.0 adds a morning summary to Today on Android, including offline edits and a pending sync indicator. In-app reminders check local progress before asking you to complete something. Android may still show the original push before the app runs.
- Version 2.48.0 filters repeated, expired and previous-account summaries and reminders inside the open Android app when paired with a compatible server. Tapping a notification still opens Today.
- Version 2.47.0 prepares Android to calculate morning summaries and reminders from the same rules as the server, including unsynced changes on the device. Delivery and notification buttons remain unchanged.

### Fixed

- Version 2.46.1 rejects incomplete exports, keeps multiline names in one spreadsheet row and protects text starting with control characters. JSON preserves the original text. Android also drops stale drag previews when a renamed item changes its row height.

### Added

- Version 2.46.0 adds Settings → Data → Export on the web and Android. Save a complete JSON history or a date-filtered CSV, track progress and cancel before saving. The Android document picker requires a new APK.
- Version 2.45.0 prepares a private, paginated account export with complete JSON history and separate CSV tables for daily occurrences, weekly goals and ledger entries.
- Version 2.44.0 adds a resizable Android home screen widget with offline counts for today, overdue items and weekly goals. Tap to open Today without previous filters. The widget keeps names private and requires a new APK.
- Version 2.43.0 prepares offline counts for today's open items, recoverable overdue items and actionable weekly goals on Android. The home screen widget is still a separate prototype.
- Version 2.42.0 lets you long-press a handle in Habits → Active → Reorder on Android and drag daily items or weekly goals within their own lists. The up and down buttons remain available, and changes work offline.
- Version 2.41.0 lets you compare the selected map month, quarter or year with an earlier year on web and Android. Review which habits contributed, see changes in rates and comparable amounts, and keep the original map selection when you close the comparison.
- Version 2.40.0 adds interactive charts to habit details on web and Android. Select a period to filter its records, compare on-time completion with actual amounts, and see historical targets, averages and coverage. Changes of unit start a separate series.
- Version 2.39.0 adds Weekly Review to Insights on web and Android. Check your last completed week or browse earlier weeks, open individual days and see which missed obligations were recovered. The current week separates today’s activity from closed days and shows remaining weekly goals.
- Version 2.38.0 lets you search for a habit and open its history from Insights, Habits or a single-habit map on web and Android. Compare periods, trace results back to individual days or weeks and review a task’s timeline. Android also works offline after the first sync.
- Version 2.37.0 adds the data layer for longer Insights reports and offline comparisons on Android. The existing Insights screen still compares the last 4 or 12 weeks through yesterday.
- Version 2.36.0 shows a separate weekly goal count in the morning digest. The daily reminder includes weekly goals on Saturday or when every remaining available day is needed. Weekly names, units and amounts stay private. On Android, tapping either notification now returns to today even after browsing another date.
- Version 2.35.0 lets you create flexible weekly routines on web and Android. Count distinct days, sessions, quantities or time. Record progress from Today or Active habits, review each day's subtotal and undo or correct entries. The weekly map filter highlights days with progress without affecting daily scores or streaks.

- Version 2.34.0 keeps weekly changes on Android across restarts and reconnects. Sync shows rejected changes and lets you review the confirmed balance before reapplying an eligible edit. Weekly tracking screens are still planned.

- Version 2.33.0 stores weekly routines, goal versions and progress separately for each account. Sending the same operation twice preserves the original receipt. Android can store a local copy. Offline recording and the weekly screens are still planned.

### Fixed

- Version 2.41.1 refreshes Android reports after queued weekly progress syncs and clarifies screen reader labels in Weekly Review. On web, habit details keep the current period available when the previous period fails to load and let you retry. Reports follow account changes.
- Version 2.32.1 lets web users retry the same progress entry when the server reports a temporary write conflict. Retrying keeps the original identifier so it cannot count twice.

### Added

- Version 2.32.0 lets you track routines by quantity or duration on web and Android. Set a target and quick increment, add the exact amount left, correct a total, undo an entry or review its history. Earlier occurrences keep their original goals, and Android queues entries offline.

### Added

- Version 2.31.0 lets Android users view quantitative progress in Today and review pending changes in Settings → Sync. Offline changes survive restarts. When another device changes a total, users can compare it with their correction before confirming or discarding it. Goal creation and entry controls are still planned.

### Added

- Version 2.30.0 adds storage and API support for quantitative goals. The Android database upgrade preserves existing habits and pending changes. Goal entry screens are still planned.

### Added

- Version 2.29.0 adds numbered and nested lists, headings, quotes, inline and fenced code, and underscore italics to habit descriptions on web and Android.

### Changed

- Habits keeps creation prominent and groups bulk actions. History restores the selected view, filters and scroll position on return. Insights shows changes in percentage points, and Settings explains notification permissions on the current device.

### Added

- Version 2.28.0 lets you browse the heatmap by year, quarter or month, review totals for the selected habits and return to today on web and Android. A circle marks perfect days. An outline distinguishes zero completions from an empty day, and a diagonal marks a confirmed pause when filtering a single routine. The streak threshold stays at 80%.

### Changed

- Version 2.27.0 simplifies creating and editing routines and tasks on web and Android. Review the schedule, expand optional fields and save without scrolling to the bottom. Tasks keep the option to reuse a previous entry.

### Added

- Version 2.26.0 splits History into General and Archived on web and Android. Search both sections and move records without reopening them or changing past activity.

### Fixed

- Version 2.25.1 fixes Undo after checking or unchecking a habit on the web. Today keeps completed items in their custom order on Android and the web.

### Added

- Version 2.25.0 adds a navigable week below the desktop heatmap. A wider day panel keeps actions and deadlines together, with the next 14 days listed below the week.
- Version 2.24.0 puts pending items first in Today on Android and the web. Collapse completed items or switch back to your custom order on each device. On small web screens, pick a recent day from the week strip and expand the year when needed.
- Version 2.23.0 adds light, dark and system themes on Android and the web. Settings remembers the choice on each device. Empty controls, button labels on hover and keyboard focus are easier to see in both palettes.
- Version 2.22.0 shows the running app version in Settings on Android and the web. Check for updates and choose when to restart or reload. Android also shows the installed APK version and build number.

### Security

- Version 2.21.2 updates Android link decoding and fixes vulnerable dependencies in the build and development tools.

### Fixed

- Version 2.21.1 keeps the morning digest aligned with Today after an overdue item is completed. The recovery stays on the map without increasing the planned goal.

### Added

- Version 2.21.0 lets you complete, postpone or excuse overdue items from Active. Today shows recovered items separately from the planned goal. Postponements respect breaks, the last day and the next occurrence. Deploy the API first to accept overdue postponements.

- Version 2.20.0 lets you excuse a single occurrence without lowering your rate, record a miss with an optional reason, and undo either decision. Weekday, interval and yearly schedules now support postponement before the next occurrence. Apply D1 migration 0014 and deploy the API before web and Android.

- Version 2.19.0 keeps past days intact when you change a schedule on web or Android. You can also preview and confirm a correction from the beginning. Offline edits keep their effective date. Apply D1 migration 0013 and deploy the API before updating either client.

- Version 2.18.0 brings Active and History tabs to habit management on web and Android. Search by name, filter by type and status, and inspect linked occurrences. Actionable overdue tasks stay active. Deploy the API before the web client for single-date completion history. No additional migration is required.

- Set a routine's last day or duration, pause one or several routines for vacation, and resume without creating missed days. Cancelling and reopening a task keeps its identity. Doing it again links a new task to the previous history.
- Version 2.17.0 uses additive D1 migration `0012` and mobile SQLite migration 6. Back up D1 and apply pending migrations before deploying the API, then update the web and Android clients. Older apps cannot display routine periods. Update them before setting the first period.

### Changed

- On the web, hover over or focus the archive icon to see whether it cancels a task or archives an item and how to undo it.
- Classification menus show whether the category is automatic or manual. Pin the current category, switch to the other one or restore automatic classification.

### Security

- Dependencies updated within their current minor and patch ranges (Hono, Expo SDK 57 patches, TanStack, Vitest, Workbox and others), closing 54 of the 60 advisories reported by `pnpm audit`. The 6 left (`decode-uri-component`, `minimatch`, `glob`, `esbuild`, `deepmerge`) are only fixed in new majors of transitive dependencies of Expo, Workbox and drizzle-kit.
- Dependabot now watches the npm dependencies too: weekly grouped PRs with minor and patch updates (versions set by the Expo SDK excluded), and security PRs as soon as an alert opens.

### Changed

- Documentation restructured: README as the entry point, `docs/` for architecture, decisions, development, deployment, roadmap and manual checks, this changelog as the only version history, MIT license and a security policy. No behavior change.

## [2.16.2] - 2026-10-14

### Fixed

- Closing a habit form (create or edit, web dialogs and mobile sheets and screens) with unsaved changes now asks "Descartar alterações?" first, with "Continuar editando" as the default; without changes, after typing and erasing, or with only spaces, it closes at once. Saving never asks.

## [2.16.1] - 2026-10-14

### Fixed

- The habit actions menu also appears on days opened from the history (web and mobile) and on every row of the preview days; only the web home "Hoje" panel stays without it.

## [2.16.0] - 2026-10-14

### Added

- Postpone one occurrence of a single-date or days-of-month habit ("Adiar"): up to 2 times, up to 90 days ahead and before the next occurrence, without a failure on its original date; the failure and the overdue rule move to the new date, and a completion in between fulfills it early. Works offline on the mobile.
- "Adiado de" and "Adiado para" notes on the affected days, and "Desfazer" for the last postponement.

### Changed

- Database migration `0008` (new `habit_reschedules` table) and mobile local migration 4. Update the phone before postponing anything; older apps keep showing the habit on its original date.

## [2.15.0] - 2026-10-14

### Added

- Habit actions menu on the rows of the Hoje tab, from a "⋮" button, a right click (web) or a 1 s long press (mobile): "Editar hábito" without leaving the day, "Ver descrição completa", and "Arquivar" at once with "Desfazer" (or "Desarquivar").
- "Arquivado" badge on today and past days for archived habits.

## [2.14.1] - 2026-10-14

### Changed

- Redesigned description quick look on web and mobile: the name on two lines at most, a body that fades out when cut, and an always-present "Abrir descrição completa" action. The mobile sheet no longer slides with "remove animations".

## [2.14.0] - 2026-10-14

<!-- verify: the previous version table dated this release 2026-10-13; the release commit is dated 2026-10-14 -->

### Added

- The heatmap previews the next 7 days as dashed, read-only cells; opening one shows what is planned for that day ("Dia futuro, somente leitura"). Statistics ignore future days, and dates past today + 7 are blocked. "Futuro" in the legend.

### Fixed

- The web home screen no longer scrolls sideways at 390 px when a habit has a long description.

## [2.13.0] - 2026-10-13

### Added

- Tasks with a deadline ("Até uma data"): done any day until the due date (only the first completion counts), listed under "Com prazo" on today with "faltam N dias", "Vence amanhã" or "Vence hoje"; a failure on the due date when still open, then overdue for 15 days.
- "Já concluída em DD/MM" on a missed due date done later; settled tasks move to "Passados"; the morning digest says "Vence hoje" and "Vence amanhã".

### Changed

- A due date is locked once it has passed. Schedule version 3: older clients never see deadline tasks, so update the phone before creating the first one.

## [2.12.0] - 2026-10-13

### Added

- Habit descriptions in plain text with **bold**, _italic_, lists and links (nothing rendered as HTML), a note icon on the day's rows with a quick look, and a habit page with the whole text.

### Changed

- Database migration `0007` (additive) and mobile local migration 3.

## [2.11.0] - 2026-10-13

### Added

- Delete archived habits (they leave every day, past ones too) with "Desfazer" for 6 s, on the web and on the mobile (offline).

## [2.10.1] - 2026-10-13

### Fixed

- The mobile "Novo hábito" sheet stays visible with the keyboard open: it shrinks to the space above the keyboard and the form scrolls inside.

## [2.10.0] - 2026-10-13

### Added

- Mobile heatmap: hold a square to see its date and result in a bubble, slide to sweep other days, lift to close. A quick tap still opens the day.

## [2.9.0] - 2026-10-13

### Added

- New app icon (adaptive and themed), notification icon, splash and web icons (favicon, Apple touch, PWA and maskable) drawn from the app's mark.

### Changed

- The mobile app needs a new build for this version (native assets changed); later versions reach it as over-the-air updates.

## [2.8.1] - 2026-10-13

### Fixed

- The web says "Não foi possível ativar o resumo" when turning the morning digest on fails, and a failed save shows one message instead of two.

## [2.8.0] - 2026-10-13

### Added

- Overdue habits: a days-of-month, single-date or yearly habit missed on its day shows first on today's list with "Atrasado desde DD/MM" for up to 15 days, marked with today's date. The missed day keeps its failure and nothing counts twice.
- The morning digest lists overdue habits and the reminder counts them.

## [2.7.1] - 2026-10-13

### Fixed

- The mobile month-day picker keeps each chosen day a separate square, and "Todo ano" pages through months with arrows.

## [2.7.0] - 2026-10-12

### Added

- Mobile history insights: habit filter, weekly trend, year highlights and per-habit rows.
- Calendar-style pickers for days of the month and yearly habits; light motion (press, day fade, reorder slide).

### Fixed

- The tab bar sits above the Android navigation buttons; shorter name placeholder.

## [2.6.0] - 2026-10-12

### Added

- Mobile tabs Hoje (opened first, with a strip of the last 7 days), Histórico and Hábitos, with Ajustes behind a gear.
- Habit cards with a reorder mode on the mobile (offline).

### Changed

- Every mobile screen uses the new visual identity; toasts sit above fixed footers.

### Removed

- The old color palette and its token names.

## [2.5.0] - 2026-10-12

### Changed

- Redesigned mobile home screen: the new visual identity and display font, overview numbers, a one-handed layout with a "Hoje" panel, a GitHub-style grid with an entrance animation, and new loading, empty and error states.

## [2.4.0] - 2026-10-12

<!-- verify: the first redesign commit (dc5e876) still carried 2.3.0; the version was bumped in 9503f5f -->

### Added

- User-defined habit order: drag, keyboard or buttons on the web (database migration `0006`).
- Overview numbers on the heatmap (runs of strong days, week and month), a "Hoje" panel and a keyboard-navigable grid with a tooltip.
- Esc and ←/→ on the day screen; settings parity with the mobile (today's date, one-click device time zone, sign-out confirmation).

### Changed

- Redesigned web app with the new visual identity and display font, habit cards and centered reading screens.

## [2.3.0] - 2026-10-12

### Added

- Edit past days up to 30 days back after a confirmation, and "Desfazer" after every change.

## [2.2.0] - 2026-10-11

<!-- verify: year navigation (a40e375) landed in a separate commit after a27f06e, still as 2.2.0 -->

### Added

- Flexible schedules: every N days, days of the month, a single date and yearly.
- "Próximos" on today, a morning digest at 09:00 and an option to hide habit names in notifications.
- Year navigation on the heatmap.

### Changed

- Reminder times move to 15-minute steps (database migration `0005`).

## [2.1.0] - 2026-10-11

### Added

- Create a habit from today's view (web dialog, mobile bottom sheet, offline on the mobile).

### Changed

- The app version is left out of the mobile build fingerprint, so version bumps alone still reach installed builds over the air (this change itself needed a new build).

## [2.0.0] - 2026-10-11

<!-- verify: the tag v2.0.0 points at 5ce71d4; the legacy removal (459b407) and the mobile build workflow (1436969) still carried 2.0.0 after it -->

### Added

- Complete rewrite as a monorepo: Hono API on Cloudflare Workers with D1, React PWA and an Expo Android app sharing contracts and domain logic.
- Single-owner authentication, Web Push and Expo push reminders, and offline-first sync on the mobile.
- CI/CD with GitHub Actions, D1 backups to R2 and production deploy.

### Removed

- The legacy app (kept in the git history).

### Security

- Legacy hardcoded VAPID keys are no longer used; production keys are generated per instance and kept as secrets.

[Unreleased]: https://github.com/Ranieeery/Habits-tracker/compare/v2.16.2...HEAD
[2.16.2]: https://github.com/Ranieeery/Habits-tracker/compare/v2.16.1...v2.16.2
[2.16.1]: https://github.com/Ranieeery/Habits-tracker/compare/v2.16.0...v2.16.1
[2.16.0]: https://github.com/Ranieeery/Habits-tracker/compare/v2.15.0...v2.16.0
[2.15.0]: https://github.com/Ranieeery/Habits-tracker/compare/v2.14.1...v2.15.0
[2.14.1]: https://github.com/Ranieeery/Habits-tracker/compare/v2.14.0...v2.14.1
[2.14.0]: https://github.com/Ranieeery/Habits-tracker/compare/v2.13.0...v2.14.0
[2.13.0]: https://github.com/Ranieeery/Habits-tracker/compare/v2.12.0...v2.13.0
[2.12.0]: https://github.com/Ranieeery/Habits-tracker/compare/v2.11.0...v2.12.0
[2.11.0]: https://github.com/Ranieeery/Habits-tracker/compare/v2.10.1...v2.11.0
[2.10.1]: https://github.com/Ranieeery/Habits-tracker/compare/v2.10.0...v2.10.1
[2.10.0]: https://github.com/Ranieeery/Habits-tracker/compare/v2.9.0...v2.10.0
[2.9.0]: https://github.com/Ranieeery/Habits-tracker/compare/v2.8.1...v2.9.0
[2.8.1]: https://github.com/Ranieeery/Habits-tracker/compare/v2.8.0...v2.8.1
[2.8.0]: https://github.com/Ranieeery/Habits-tracker/compare/v2.7.1...v2.8.0
[2.7.1]: https://github.com/Ranieeery/Habits-tracker/compare/v2.7.0...v2.7.1
[2.7.0]: https://github.com/Ranieeery/Habits-tracker/compare/v2.6.0...v2.7.0
[2.6.0]: https://github.com/Ranieeery/Habits-tracker/compare/v2.5.0...v2.6.0
[2.5.0]: https://github.com/Ranieeery/Habits-tracker/compare/v2.4.0...v2.5.0
[2.4.0]: https://github.com/Ranieeery/Habits-tracker/compare/v2.3.0...v2.4.0
[2.3.0]: https://github.com/Ranieeery/Habits-tracker/compare/v2.2.0...v2.3.0
[2.2.0]: https://github.com/Ranieeery/Habits-tracker/compare/v2.1.0...v2.2.0
[2.1.0]: https://github.com/Ranieeery/Habits-tracker/compare/v2.0.0...v2.1.0
[2.0.0]: https://github.com/Ranieeery/Habits-tracker/compare/legacy-1.x...v2.0.0
