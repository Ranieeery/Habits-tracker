# apps/mobile

Expo (SDK 57) + Expo Router, the primary client (target: Android). See the root `CLAUDE.md` for rules, `docs/ARCHITECTURE.md` for the architecture and `DESIGN.md` for design, and `AGENTS.md` (Expo template) for Expo-specific guidance: always check the versioned Expo docs before using an Expo/RN API.

## Running it

Keep lifecycle edits in the offline queue using `lifecycle.create` and `lifecycle.update`. An older API must reject them individually so the user can retry. See [lifecycle rules](../../docs/ARCHITECTURE.md#ciclo-de-vida) and [device checks](../../docs/MANUAL-CHECKS.md#2170-routine-lifecycle).

A development build is required (not Expo Go): secure storage, haptics, push, SQLite and background tasks need native modules. Any new native module (or config plugin change) needs a new development build.

1. `cp apps/mobile/.env.example apps/mobile/.env` and pick the API (see below). `EXPO_PUBLIC_API_URL` is inlined by Metro, so changing it needs a Metro restart, not a new build.
2. Build and install the development APK once (again only after adding a native dependency or changing a config plugin in `app.json`):
   - **EAS Build (recommended, no Android SDK needed):** from the repo root, `gh workflow run mobile-build -f profile=development` (GitHub Actions, Linux). The build compares fingerprints (expo-updates), and `eas build` started from Windows fails with "Runtime version mismatch" (pnpm folder names differ); from Linux, macOS or WSL, `cd apps/mobile` and `pnpm dlx eas-cli@latest build --profile development --platform android` works. The first run links an Expo project (writes `extra.eas.projectId` to `app.json`). Install the APK from the QR code/link.
   - **Local:** `pnpm --filter mobile exec expo run:android`. Needs JDK 17 (`JAVA_HOME`), Android Studio with SDK Platform 36, `ANDROID_HOME=%LOCALAPPDATA%\Android\Sdk`, `platform-tools` on `Path`, and Windows long paths enabled. `android/` is generated (CNG) and gitignored: never edit it.
3. `pnpm --filter mobile start` and open the app on the phone.

### Push notifications (Android)

Push tokens need Firebase, and both steps below change the native app (new development build):

1. Firebase console: create a project, add an Android app with the app's package (`android.package` in `app.json`), download `google-services.json` to `apps/mobile/` (public identifiers, commit it; `app.config.js` only references it when the file exists).
2. Firebase > Project settings > Service accounts > Generate new private key; upload it with `eas credentials` (Android > Google Service Account > FCM V1). That JSON is a secret: never commit it.
3. Rebuild the development build (`gh workflow run mobile-build -f profile=development`).

Permission is asked only when reminders are turned on in Ajustes. Without Firebase, enabling reminders reports this device as unavailable; Web Push devices and the rest of the app keep working.

### Production builds and OTA updates

- Settings shows the running JS version from the bundled package and the native APK version and build via `expo-application`. Keep manual OTA checks compatible with automatic launch checks. A downloaded update must never force a restart while the user is active.

- `expo-updates` with `runtimeVersion: { policy: "fingerprint" }` and `updates.url` in `app.json`; the app checks on launch and applies a downloaded update on the next launch.
- `eas.json` profiles: `development` (dev client), `preview` and `production` (internal APKs, channels `preview` and `production`, EAS environments of the same names, `EXPO_PUBLIC_API_URL` from the EAS environment; `production` auto-increments `versionCode`, `appVersionSource: remote`). All share the same Android package, so installing one replaces the other.
- **New build vs OTA**: native dependencies, config plugins, native `app.json` fields (permissions, icons, splash, package, plugins), `google-services.json` or the Expo SDK change the fingerprint and need `eas build`; JS/TS and assets go out as `eas update`. The `deploy` workflow publishes the update on channel `production` after the API is deployed, only when `apps/mobile`, a package it uses or the lockfile changed. Every update must work with the production API and with older outboxes (additive contracts only).
- Credentials: Android keystore and FCM V1 key live in EAS (`eas credentials`); the owner keeps a keystore copy outside the repo. Never commit `credentials.json`, keystores or the service account JSON (`.gitignore` covers them).
- First production build, install, updates and rollback (`eas update:rollback`): `docs/DEPLOYMENT.md`, "Mobile: builds e updates (EAS)".

### Pointing at an API

- **Local, USB (recommended):** `pnpm --filter api dev`, phone on USB with debugging on, `adb reverse tcp:8787 tcp:8787` and `adb reverse tcp:8081 tcp:8081` (Metro), `EXPO_PUBLIC_API_URL=http://localhost:8787`. Sign in as `dev@habits.local` / `habits-dev-password` after `db:seed:local`.
- **Local, Wi-Fi:** `pnpm --filter api dev -- --ip 0.0.0.0`, `EXPO_PUBLIC_API_URL=http://<PC LAN IP>:8787` (debug builds allow cleartext HTTP).
- **Production:** `EXPO_PUBLIC_API_URL=<origin>/api` (the public gateway; `habits-api` has no URL of its own).

The value is the API base without `/v1` and without a trailing slash. The API already trusts the `habits://` origin (Better Auth `expo()` plugin), so no server change is needed per environment.

## Layout

- `src/app/`: routes only (thin files re-exporting screens). `_layout.tsx` gets the services (`getServices()`), creates the QueryClient, wires the sync engine's events to it (data changed → invalidate, settings changed, 401 → sign out keeping the database), imports `data/sync/background.ts` (the task must be defined at module scope), keeps the splash up while the session is restored, and switches between `login` and `(app)` with `Stack.Protected`. `(app)/_layout.tsx`: `InitialSyncGate` (starts the sync triggers; until the first full pull of this user finishes it shows its progress, or an offline/error state, instead of the app), then `SettingsGate` (the user's settings, from the local copy). Tabs (2.6.0, the web's order): `(app)/(tabs)/index` (Hoje, path `/`, opened first), `history` (the heatmap), `habits`. Stack screens: `settings` (behind the gear of `features/shell/tab-header.tsx`), `day/[date]` (`YYYY-MM-DD`, or `hoje` for old links; days opened from the heatmap), `habit/new`, `habit/[id]`, `sync` (modals). Notifications carry `/day/hoje`; `notificationPath` turns it into `/` and the responder uses `router.navigate`.
- `src/data/`: the only layer that knows where data comes from. `repository.ts` (domain interface), `remote-repository.ts` (HTTP via `@habits/api-client`: settings, push devices, and the cookie-authenticated `fetch`), `errors.ts` (`DataError` kinds and pt-BR messages), `auth.ts` (Better Auth + `expoClient`), `hooks.ts` (TanStack Query hooks the screens use, sync hooks re-exported), `today.ts` (`useToday`, settings context), `services.ts` (one instance per JS context via `getServices()`; the only `Date.now()`, device time zone and id generator; `prepareLocalData` binds the database to the signed-in user), `query-client.ts` (`networkMode: "always"`: data is local), push: `push.ts`, `push-logic.ts` (pure), `push-registration.ts`, `push-hooks.ts`, and `NotificationsRepository` in `repository.ts` (remote: push needs the server).
- Android widget (2.44.0): `modules/habits-widget` is an autolinked local Expo module. Keep its bridge optional for older APKs. `LocalStore.readWidget` uses a single read transaction. Only publish counts and freshness metadata. Invalidate pending reads on logout and account switches. See the [architecture](../../docs/ARCHITECTURE.md#widget-android) and [checks](../../docs/DEVELOPMENT.md#widget-android).
- `src/data/local/`: the device database. `sql.ts` (minimal `SqlDatabase` interface), `expo-sql.ts` (expo-sqlite, `withExclusiveTransactionAsync`; since 2.6.0 transactions run one at a time per JS context through `serial.ts`, since each exclusive transaction opens its own connection and two at once failed with database is locked, plus `busy_timeout` for the background task), `migrations.ts` (versioned schema by `PRAGMA user_version`: append, never edit a shipped version; version 2 (2.4.0) adds `habits.sort_key`, version 3 (2.12.0) `habits.description`, version 4 (2.16.0) the `reschedules` mirror), `store.ts` (all SQL: server mirror, outbox, meta, lease), `local-repository.ts` (the `HabitsRepository` the app uses: reads `materialize(mirror, outbox)` from core and builds day/year views with core's `dayView`/`summarizeYear`; writes one outbox mutation and call `notifyLocalWrite`; habits are listed and shown in the user's order (core `sortHabits`), and a new habit gets `keyAfterLast` so it is last before it syncs; settings from the local copy). `testing/` is for Vitest only: `node-sql.ts` (`node:sqlite` adapter), `fake-server.ts` (in-memory server on core's rules).
- `src/data/sync/`: `engine.ts` (push → pull → settings, lock + lease, backoff with jitter, status for the UI), `transport.ts` (requests with a 20 s timeout, error classification, `Date`/`Retry-After` headers), `triggers.ts` (`useSyncTriggers`: launch, foreground, network via `expo-network`, every 5 min, background registration after the first sync), `background.ts` (`habits-sync` task, expo-background-task), `failures.ts` (pt-BR descriptions of refused changes), `hooks.ts`.
- `src/features/sync/`: `initial-sync-gate.tsx`, `sync-indicator.tsx` (heatmap header and Ajustes), `sync-screen.tsx` (status, "Sincronizar agora", clock warning, failures with "Tentar de novo"/"Descartar").
- `src/features/notifications/notification-responder.tsx` (in the authenticated layout): registers the token, handles taps (also from a cold start) by opening `/day/hoje`, and shows foreground notifications as a toast (the handler hides the banner and sound).
- `src/features/<screen>/`: screens and their components. `features/day/edit-day-sheet.tsx` (2.3.0): `EditDayFooter`, the footer of a past day inside the window: "Editar este dia" opens a confirmation bottom sheet (Modal, Cancelar focused, back/tap outside cancel), then the same footer is "Concluir edição"; the day screen shows the `warning` notice "Editando dia passado" on top of the list, keeps the unlock in component state (keyed by date; the background keeps it), and shows "Desfazer" after every change through `useToast` options (an action, 6 s; `useDismissToast` removes it when the day locks or the screen closes). `features/day/new-habit-sheet.tsx`: today's "Novo hábito" (the day screen's fixed footer, full width: one-handed reach, never over the list) opening a bottom sheet (React Native `Modal` + keyboard-controller's `KeyboardAvoidingView`, no sheet library) with the same `HabitForm` as the habits tab; one id per opening (`useNewId`), written to the outbox like any habit (works offline); when the habit does not count today, a toast with core's `newHabitNotice`. `src/ui/`: shared primitives (Button, TextField, states, Toast, `BottomSheet` (2.15.0, extracted from "Novo hábito": Modal, keyboard-aware, no slide with "remove animations"), Screen with an optional fixed `footer` (reported to the toast while focused, so toasts sit above it: `useToastAnchor`, `lib/toast-position.ts`) and a `background` layer (`ui/backdrop.tsx`), `motion.ts` (pulse/release), `CheckboxBox` (animated), splash, `fonts.ts` + `DisplayText` (display face), `Wordmark`, `useReducedMotion` (live `AccessibilityInfo`), `Choice` chips, `DatePicker` (inline month calendar, 44 dp days, no native picker) and `QuarterTimePicker` (hour -/+ and minutes 00/15/30/45)). `features/habits/habit-form.tsx` renders core's `habit-draft.ts` ("Repetição", fields per kind, "Começa em", preview, an `Alert` before changing a repetition); `features/day/upcoming-section.tsx` is "Próximos" on today; the habits tab shows `formatSchedule`, Ativos and Histórico via [managementLists](../../docs/ARCHITECTURE.md#histórico-e-organização), `useAllHabits`, `useTaskFirsts` and "Incompatível". `features/today/` (2.6.0): `today-screen.tsx` is the Hoje tab (`TabHeader`, `TimezoneBanner`, `week-strip.tsx` from `week-strip-model.ts`, then `DayView` with `inTabs`; the chosen day is memory only and resets when the tab loses focus). `features/heatmap/` (`DESIGN.md` "Mobile"): `heatmap-screen.tsx` is the Histórico tab (`TabHeader`, date, `overview-strip.tsx` from core's `overviewStats` with the previous year's summary only when `overviewNeedsPreviousYear` says so, year arrows within core's `heatmapYearRange`, the grid and legend; today's cell opens the Hoje tab); `heatmap-grid.tsx`: horizontal `FlatList` of week columns keyed by year (a past year opens at its end), 28 dp days in 32 dp slots, one `Pressable` and one `adjustable` accessibility element per week (`dayIndexAt`, `stepDay`, `weekLabel`, `dayValue` in `heatmap-layout.ts`), press highlight, columns memoized on `weekSignature`, entrance sweep and today's pulse with Reanimated; `heatmap-states.tsx` (breathing skeleton, empty, error); 2.10.0: `day-preview-bubble.tsx` (hold a square to see its day; gesture in `heatmap-grid.tsx`, `cellAt`/`previewLines`/`bubbleLeft` in `heatmap-layout.ts`); 2.14.0: the screen passes core's `PREVIEW_DAYS`, `canOpen` accepts the preview cells (dashed `styles.preview`, no level), so a tap opens their day, the hold bubble says "Dia futuro" and TalkBack reaches them; the legend ends with "Futuro"; `day-screen.tsx` renders a preview day read only (`PreviewContent` + `features/day/preview-list.tsx`, core's `previewItems` over the local `getDay`, offline) and a later date as "Este dia ainda está longe"; 2.7.0: `habit-filter.tsx`, `trend-section.tsx`, `highlights-section.tsx`, `per-habit-section.tsx` and `insights-format.ts` (see D20 in `docs/DECISIONS.md`). `features/day/`: `DayView` (exported; the `day/[date]` route and the Hoje tab), `use-day-items.ts` + `day-items-list.tsx` (2.8.0: the reusable rows of a day; on today, "today's items" with the overdue habits first, which `local-repository.ts` `getDay` adds through core's `todayView` over the local data of `overdueRange(today)`, offline), `habit-row.tsx` (one row in a `night-surface` panel; 2.13.0: the deadline badge `due` (`deadlineLabel`) and `doneOn` ("Já concluída em", checkbox off), with the "Com prazo" header in `day-items-list.tsx`; 2.12.0: the note icon when the habit has a description, opening `features/habits/description-sheet.tsx`, whose "Abrir descrição completa" leads to `habit/about/[id]` (`habit-about-screen.tsx`, rendered by `ui/description-text.tsx`, which holds all description typography: `variant` `preview` | `reading`; 2.14.1: the sheet has a two-line display name, a fade over a cut body, a divider and an always-present action row outside the scroll, and no slide with "remove animations"); optional overdue badge below the name, label "Nome, atrasado desde …"; 2.15.0 on the Hoje tab, since 2.16.1 on every day screen (`DayItemsList` `actions`, always passed by `DayView`, so `day/[date]` too): the "⋮" `MoreOptionsButton` and a `LONG_PRESS_MS` (`long-press.ts`, 1 s) long press with a light haptic open `habit-actions-sheet.tsx` (`useHabitActionsSheet`, one per list: items from core's `habitActions`, "Editar hábito" swaps the sheet for `HabitForm`, archive/unarchive with "Desfazer", all through `useUpdateHabit`, offline), the "Arquivado" badge, and with the menu, read-only rows that are no longer `disabled` so the long press works), `use-completion-change.ts` (toggle with haptic and "Desfazer"); 2.16.0: "Adiar" in the same sheet (`reschedule-form.tsx`: core's shortcuts, `DatePicker` within `rescheduleBounds`, `rescheduleSummary`), written as `reschedule.create`/`reschedule.undo` through the repository (`rescheduleHabit` runs core's `checkReschedule` with the local today and sends it as `action_date`), the "Adiado de" badge (`HabitRow` `moved`), `moved-out-notes.tsx` ("Adiado para" on the Hoje tab and preview days) and `preview-list.tsx` with the "⋮" and (2.16.1) the 1 s long press on every row ("Adiar" where it applies, "Editar", the description; no archiving; a tap does nothing); `useScheduleOptions` (`data/hooks.ts`) gives the index to the cards, "Próximos" and the form. Local migration 6 adds the nullable lifecycle column. `MIRROR_VERSION` = 5 triggers a full pull for older mirrors once the device is online. `features/habits/habit-card.tsx`: cards like the web's; `habit-screens.tsx` edit screen: "Arquivar", or for an archived habit "Desarquivar" and "Apagar hábito" (2.11.0, `useDeleteHabit`/`useRestoreHabit`, "Desfazer" in the toast); the Hábitos tab has "Novo hábito" in its footer and a "Reordenar" mode (`features/habits/reorder-list.tsx`, long-press drag or arrows, `useReorderHabit` for daily items and `weeklyReorder` with `useRecordWeekly` for weekly goals). `src/lib/`: pure helpers (dayjs pt-BR formatting and `capitalizeFirst`, `withAlpha` (`color.ts`), time zone banner rule, `calendar.ts` for the time picker; the month calendar logic is core's `calendar.ts`, shared with the web).

## Rules

- Screens never import `@habits/api-client` or call `fetch`; they use the hooks in `src/data/hooks.ts`. Date, schedule, ratio, level and grid logic comes from `@habits/core` only.
- The session cookie lives only in expo-secure-store, managed by the Better Auth Expo plugin (`storagePrefix: "habits"`); API calls send it as a `Cookie` header with `credentials: "omit"`. Never use AsyncStorage for it and never log headers, cookies or session data.
- Any `unauthorized` error from a query, mutation or sync signs out (clears SecureStore) and the guard shows the login; the device database is kept for the same user. Network failures never sign out. "Sair" in Ajustes wipes the database after warning about unsynced changes; a different user signing in wipes it before anything shows.
- Screens never touch the database, the outbox or the sync engine directly: hooks only (`useSyncStatus`, `useSyncFailures`, ...). Habit and completion writes are local and instant; only settings and push need the network.
- Colors only from `@habits/design-tokens`: Tailwind classes from the preset, or token objects for style props NativeWind does not cover (navigation options, icons, heatmap cells, `boxShadow`), with alpha only through `withAlpha` on a token. No hex literals in `src/`. Keep `night-*` NativeWind classes for both palettes. Read `usePalette()` for JS styles. The root theme provider supplies NativeWind variables and navigation colors, using a device-local preference in expo-sqlite/kv-store. Keep `userInterfaceStyle` automatic for System mode. `src/tokens-guard.test.ts` fails on the removed names (`bg-surface`, `colors.muted`…).
- Display text (numbers, year, panel titles, mark) uses `DisplayText` (Bricolage, `ui/fonts.ts`), never `font-display` (on Android the family name is per weight); other text stays in the system font. Motion uses Reanimated (`.get()`/`.set()` on shared values, React Compiler) and stops with `useReducedMotion()`.
- NativeWind `className` works on React Native core components; for third-party ones (SafeAreaView, KeyboardAwareScrollView, Reanimated views) use `style` or wrap a core `View`.
- Touch targets >= 44 dp (`min-h-touch`, `size-touch`); forms live inside `Screen` (keyboard-aware scroll, needed because Android is edge-to-edge).
- Tests: Vitest for modules without React Native imports (`src/**/*.test.ts`, node environment); no component tests. The local store and the sync engine run their real SQL on Node's `node:sqlite` in memory (`data/local/testing/`), against a fake server built on core's sync rules. `pnpm --filter mobile test`.

- Add native/Expo packages with `pnpm exec expo install <pkg>` so versions match the SDK; check with `pnpm dlx expo-doctor`.
- Styling: NativeWind 4 (Tailwind v3). `tailwind.config.js` uses the preset from `@habits/design-tokens/tailwind-v3-preset`; `src/global.css` is wired in `metro.config.js` and `babel.config.js`. `react-native-css-interop` is a direct dependency and must match the version `nativewind` pins. `@babel/plugin-transform-react-jsx` is a devDependency only because the NativeWind/css-interop preset loads it by name without declaring it (a clean install cannot resolve it otherwise); keep it.
- The version is in both `package.json` and `expo.version` in `app.json`, the same as api and web (the latest is the newest `CHANGELOG.md` entry); bump them together with every feature or fix (policy in the root `CLAUDE.md`). `fingerprint.config.js` keeps the versions out of the runtime fingerprint; `versionCode` is managed by EAS (remote, auto-incremented).
- Native colors in `app.json` (window, splash, adaptive icon background, notification color) must equal `nightColors` (`src/app-config.test.ts`); the icon and splash PNGs come from `pnpm --filter @habits/design-tokens brand` (2.9.0), never edited by hand, and any change to them needs a new build.
- `*.config.js` files are CommonJS (ESLint override in `eslint.config.mjs`); the Vitest config is `vitest.config.mts` because the package is CommonJS.

## Manual checks and decisions

Pending device checks per version: `docs/MANUAL-CHECKS.md`. Mobile decisions (build, auth, startup, data layer, heatmap): `docs/DECISIONS.md` (D12, D14).

## Schedule history

SQLite v7 persists schedule history. Queue schedule.update with the original effective date and preserve the outbox across full pulls. See [schedule rules](../../docs/ARCHITECTURE.md#versões-da-repetição).

## Occurrence exceptions

SQLite v8 persists exceptions. Replay exception.set in order, preserving the outbox across full pulls. See [occurrence rules](../../docs/ARCHITECTURE.md#exceções-por-ocorrência).

## Overdue actions

Preserve manual order in Today when toggling completions. Use dayItems for the planned goal and recovered count. Keep historical map totals inclusive of recovered completions. See [overdue rules](../../docs/ARCHITECTURE.md#atrasados).

## History placement

Use the account-scoped `/v1/history-archive` resource for History placement. Keep this separate from habit lifecycle and classification. See [history rules](../../docs/ARCHITECTURE.md#geral-e-arquivados).

## Habit forms

Follow [creation and editing](../../DESIGN.md#criação-e-edição). Keep the first-habit shortcut, task reuse and schedule change confirmation. Test field errors in collapsed sections and check the save action with the keyboard open.

## Heatmap periods

Use the shared grid, interval and summary helpers in core. Keep the [heatmap legend](../../DESIGN.md#mapa-de-atividade) consistent with the week strip and preserve the seven-day preview across period boundaries.

## Habits and History

Keep history filters and scroll state scoped to the signed-in account. Keep the view in memory within the authenticated stack. Never put searches in route parameters. Render descriptions using the shared [parser](../../docs/ARCHITECTURE.md#formatação-das-descrições) and DescriptionText.

## Quantitative goal mirror

SQLite v9 stores goal histories, accepted entries and a separate per-account pull cursor. Use `applyGoalPullPage` with the account and cursor captured before the request. A false result discards a stale page. Wait for `has_more` to be false before treating the ledger as complete. Full mirror resets clear the goal feed too, preserving the outbox. SQLite v10 adds a per-account goal outbox. The engine commits both streams via `commitSyncPull` only after their snapshot sequences agree. Preserve the queue through resets and keep applied entries until reflected in the mirror. Use the goal hooks exported by `data/hooks.ts` for progress and conflict review. See [offline goals](../../docs/ARCHITECTURE.md#fila-de-metas-no-android).

Use `useDayGoals` for occurrence summaries and `useGoalProgress` for editing and history. Send quantitative writes through `useRecordGoal` with the account captured at read time. Save the routine before its first goal and retry only the missing operation. Keep binary tasks on their existing path.

## Weekly routines

SQLite v11 stores the [weekly mirror](../../docs/ARCHITECTURE.md#metas-semanais). Only pass global weekly pull pages to `applyWeeklyPullPage`. Range queries have independent cursors. SQLite v12 adds the [weekly outbox](../../docs/ARCHITECTURE.md#fila-semanal-no-android). Use `useWeeklyRange` and `useRecordWeekly` with the captured account. Commit all pull pages through `commitWeeklyPull` and keep acknowledged writes until the mirror includes their revision. Resolve conflicts through `useWeeklyQueue`.

Use `features/weekly` for [weekly UI](../../docs/P3-METAS-SEMANAIS.md#etapa-4-implementada). Keep active ordering independent of completion. Apply `weeklyMapGrid` only to the display grid and keep weekly IDs out of daily summary queries.

Resolve push taps with `notificationDestination`. Reset the selected day with the account's current date before navigating to Hoje. Preserve legacy history links.

For [range insights](../../docs/ARCHITECTURE.md#insights-por-intervalo), pass both windows to `store.readInsightRange` together. Read only ready snapshots and refresh after sync, even if the weekly ledger did not change.

Use `useInsightReport` for individual habit details. Keep the selected window and filters on the detail screen while opening a day or week. Invalidate `queryKeys.insights` after local writes.

Weekly Review reads the selected week through `useReviewReport`. Use `reviewPeriod` to follow the account's calendar and `weeklyReview` to project the local snapshot. Keep the week selected when opening a day or a weekly routine.

Pass the map kind through `evolution` navigation with the local dates. Render `InsightDetail.chart` from the same offline snapshot as the rows. Resolve the selected bounds against the latest series after sync.

Use `useInsightWindows` to read both annual comparison windows together. Keep the year and filter override inside the sheet. Require a ready local snapshot and previous facts before showing a comparison.

After a weekly push, reconcile a newer account sequence once in the same sync cycle. Keep the report snapshot checks in place even after reconciliation.

## Data export

Keep prepared files out of SQLite and query caches. The settings workflow in `src/data/account-export.ts` gates generation on sync and a clean outbox. Cancel active exports before account changes. The local `modules/habits-export` bridge uses Android's document picker and requires a new native build. See [device checks](../../docs/MANUAL-CHECKS.md#2460-exportação-de-dados).

## Habit management cards

Keep progress and overdue controls inside the management card. The shared CardHeader keeps editing, evolution and the action menu as independent touch targets. Archive placement follows the primary item for linked occurrences. Only management views pass card actions to WeeklyCard. See [device checks](../../docs/MANUAL-CHECKS.md#2510-cartões-de-hábitos-no-android).

## Notification decisions

Keep reminder confirmations inside the foreground app and opt-in per account on the device. Capture eligibility at receipt, revalidate in the SQLite transaction and pair the outbox mutation with the consumption marker. A system notification response can only navigate. Undo may discard an unsent reminder mutation before readOutboxForPush claims it. Never enqueue an inverse that could erase another device’s completion. See [notification rules](../../docs/ARCHITECTURE.md#notificações-push-e-cron).

Refresh the in-app day summary after local writes, applied sync changes and foreground transitions. Keep it independent of push permissions and server delivery claims. Dismiss only a still-present, verified envelope for the relevant binding. Never recreate a dismissed alert. Do not schedule a parallel local alert, replace text or enable native actions before the [device checks](../../docs/MANUAL-CHECKS.md#p6-viabilidade-das-notificações-no-android).

LocalStore.readNotification projects the signed-in account's local facts without network calls or writes. Verify the session before consuming it. Preserve unknown counts on incomplete sync and conflicts. Eligibility alone must never trigger a completion. Keep foreground receipt claims separate from default taps and native tray delivery. Invalidate registration on session changes. See [notification rules](../../docs/ARCHITECTURE.md#notificações-push-e-cron).
