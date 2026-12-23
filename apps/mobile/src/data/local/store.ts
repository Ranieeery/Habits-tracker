import { invalidateNotifications } from "../notification-revision.ts";
import { createReminderActions } from "./reminder-actions.ts";
export type { ReminderPreview } from "./reminder-actions.ts";
import {
	fullHistoryIds,
	readInsightSnapshot,
	type InsightSnapshot,
} from "./insight-range.ts";
// SQL statements of the local database: the server mirror, the outbox of
// mutations, and small key/value metadata. No domain rules here: those live
// in @habits/core (`materialize`, `remapIds`, ...) and in the repository and
// sync engine that call this store.
import { createWeeklyOutbox } from "./weekly-outbox.ts";
import {
	type ApiErrorBody,
	type CalendarDate,
	type Completion,
	type DesktopOrganization,
	DesktopOrganizationSchema,
	HistoryArchive,
	type Habit,
	type HabitReschedule,
	type Mutation,
	type MutationResult,
	type NotificationNotice,
	OccurrenceException,
	RoutineLifecycle,
	ScheduleHistory,
	type SyncChanges,
	UserSettings,
} from "@habits/contracts";
import {
	addDays,
	habitDependency,
	isCalendarDate,
	isCurrentNotice,
	todayIn,
	remapIds,
} from "@habits/core";
import {
	clearGoalMirror,
	createGoalMirror,
	type GoalMirror,
} from "./goal-mirror.ts";
import {
	clearWeeklyMirror,
	createWeeklyMirror,
	type WeeklyMirror,
} from "./weekly-mirror.ts";
import {
	createGoalOutbox,
	commitGoals,
	type GoalCommit,
} from "./goal-outbox.ts";
import { migrate } from "./migrations.ts";
import {
	projectNotification,
	type LocalNotificationInput,
	type LocalNotification,
} from "./notification-projection.ts";
import { projectWidget, type WidgetSnapshot } from "./widget-projection.ts";
import type { SqlDatabase, SqlExecutor, SqlValue } from "./sql.ts";

export type OutboxState = "pending" | "applied" | "failed";

export interface OutboxEntry {
	/** Local insertion order. */
	seq: number;
	mutation: Mutation;
	state: OutboxState;
	attempts: number;
	lastError: ApiErrorBody | null;
	createdAt: number;
}

export interface Mirror {
	habits: Habit[];
	completions: Completion[];
	/** Postponed occurrences (2.16.0), tombstones included. */
	reschedules: HabitReschedule[];
}

export interface DateRange {
	from: CalendarDate;
	to: CalendarDate;
}

export interface OutboxCounts {
	pending: number;
	failed: number;
}

export interface CommitSyncPullInput {
	userId?: string;
	goals?: GoalCommit;
	changes: PulledChanges;
	cursor: string;
	clearAppliedOutbox?: boolean;
	organization?: DesktopOrganization;
	recurringOverdueFrom?: CalendarDate | null;
	snapshotSeq?: number;
	reset?: boolean;
}

type MetaKey =
	| "reminder_confirmation"
	| "confirmed_reminder_date"
	| "confirmed_reminder_mutation"
	| "notification_binding"
	| "notice_digest"
	| "notice_reminder"
	| "weekly_version"
	| "history_archive"
	| "user_id"
	| "cursor"
	| "last_synced_at"
	| "initial_sync_done"
	/** `SCHEDULE_VERSION` the mirror was pulled with (absent: 1, before 2.2.0). */
	| "schedule_version"
	/**
	 * `MIRROR_VERSION` the mirror was pulled with (absent: 1, before 2.16.0:
	 * no postponements).
	 */
	| "mirror_version"
	| "settings"
	| "recurring_overdue_from"
	| "org_synced"
	| "lock_owner"
	| "lock_until";

interface HabitRow extends Omit<
	Habit,
	"schedule" | "lifecycle" | "schedule_history" | "exceptions"
> {
	schedule: string;
	lifecycle: string | null;
	schedule_history: string | null;
	exceptions: string | null;
}

interface OutboxRow {
	seq: number;
	mutation_id: string;
	payload: string;
	state: OutboxState;
	attempts: number;
	last_error: string | null;
	created_at: number;
}

const HABIT_COLUMNS =
	"id, name, description, schedule, start_date, archived_at, sort_key, created_at, updated_at, deleted_at, lifecycle, schedule_history, exceptions";
const COMPLETION_COLUMNS =
	"id, habit_id, date, completed_at, created_at, updated_at, deleted_at";
const RESCHEDULE_COLUMNS =
	"id, habit_id, original_date, from_date, to_date, sequence, created_at, updated_at, deleted_at";

function toHabit({
	schedule,
	lifecycle,
	schedule_history,
	exceptions,
	...row
}: HabitRow): Habit {
	return {
		...row,
		schedule: JSON.parse(schedule) as Habit["schedule"],
		...(exceptions && {
			exceptions: OccurrenceException.array().parse(JSON.parse(exceptions)),
		}),
		...(schedule_history && {
			schedule_history: ScheduleHistory.parse(JSON.parse(schedule_history)),
		}),
		...(lifecycle && {
			lifecycle: RoutineLifecycle.parse(JSON.parse(lifecycle)),
		}),
	};
}

function toEntry(row: OutboxRow): OutboxEntry {
	return {
		seq: row.seq,
		mutation: JSON.parse(row.payload) as Mutation,
		state: row.state,
		attempts: row.attempts,
		lastError: row.last_error
			? (JSON.parse(row.last_error) as ApiErrorBody)
			: null,
		createdAt: row.created_at,
	};
}

function placeholders(count: number): string {
	return Array.from({ length: count }, () => "?").join(", ");
}

async function setMetaIn(
	tx: SqlExecutor,
	key: MetaKey,
	value: string | null
): Promise<void> {
	if (value === null) {
		await tx.run("DELETE FROM meta WHERE key = ?", [key]);
	} else {
		await tx.run(
			"INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
			[key, value]
		);
	}
}

/** A pulled page: `reschedules` is absent from an API older than 2.16.0. */
type PulledChanges = Omit<SyncChanges, "reschedules"> & {
	reschedules?: readonly HabitReschedule[];
};

async function writeMirror(tx: SqlExecutor, changes: PulledChanges) {
	for (const habit of changes.habits) {
		await tx.run(
			`INSERT OR REPLACE INTO habits (${HABIT_COLUMNS}) VALUES (${placeholders(13)})`,
			[
				habit.id,
				habit.name,
				// Absent in records from an API older than 2.12.0.
				habit.description ?? "",
				JSON.stringify(habit.schedule),
				habit.start_date,
				habit.archived_at,
				habit.sort_key,
				habit.created_at,
				habit.updated_at,
				habit.deleted_at,
				habit.lifecycle ? JSON.stringify(habit.lifecycle) : null,
				habit.schedule_history ? JSON.stringify(habit.schedule_history) : null,
				habit.exceptions ? JSON.stringify(habit.exceptions) : null,
			]
		);
	}
	// REPLACE also drops a row with the same (habit_id, date) and another id:
	// the server's id for a habit and date wins.
	for (const completion of changes.completions) {
		await tx.run(
			`INSERT OR REPLACE INTO completions (${COMPLETION_COLUMNS}) VALUES (${placeholders(7)})`,
			[
				completion.id,
				completion.habit_id,
				completion.date,
				completion.completed_at,
				completion.created_at,
				completion.updated_at,
				completion.deleted_at,
			]
		);
	}
	// Absent from an API older than 2.16.0.
	await writeReschedules(tx, changes.reschedules ?? []);
}

async function writeReschedules(
	tx: SqlExecutor,
	rows: readonly HabitReschedule[]
) {
	for (const row of rows) {
		await tx.run(
			`INSERT OR REPLACE INTO reschedules (${RESCHEDULE_COLUMNS}) VALUES (${placeholders(9)})`,
			[
				row.id,
				row.habit_id,
				row.original_date,
				row.from_date,
				row.to_date,
				row.sequence,
				row.created_at,
				row.updated_at,
				row.deleted_at,
			]
		);
	}
}

async function rewritePayloads(tx: SqlExecutor, entries: OutboxEntry[]) {
	for (const entry of entries) {
		await tx.run("UPDATE outbox SET payload = ? WHERE mutation_id = ?", [
			JSON.stringify(entry.mutation),
			entry.mutation.mutation_id,
		]);
	}
}

function emptyOrganization(): DesktopOrganization {
	return { version: 0, classifications: {}, merges: [] };
}

function maxDate(a: CalendarDate, b: CalendarDate): CalendarDate {
	return a >= b ? a : b;
}

async function currentUserIdIn(tx: SqlExecutor): Promise<string> {
	const row = await tx.first<{ value: string }>(
		"SELECT value FROM meta WHERE key = 'user_id'"
	);
	return row?.value ?? "";
}

async function writeDesktopOrganizationIn(
	tx: SqlExecutor,
	userId: string,
	org: DesktopOrganization,
	options?: { force?: boolean; snapshotSeq?: number }
): Promise<void> {
	const validated = DesktopOrganizationSchema.parse(org);
	const force = options?.force === true;
	const hasSeq = options?.snapshotSeq !== undefined;
	const seq = options?.snapshotSeq ?? 0;
	const guard = force
		? ""
		: " WHERE desktop_organization.version <= excluded.version";
	const seqUpdate = hasSeq ? ", snapshot_seq = excluded.snapshot_seq" : "";
	await tx.run(
		`INSERT INTO desktop_organization (user_id, version, classifications, merges, snapshot_seq)
		VALUES (?, ?, ?, ?, ?)
		ON CONFLICT (user_id) DO UPDATE SET
			version = excluded.version,
			classifications = excluded.classifications,
			merges = excluded.merges${seqUpdate}${guard}`,
		[
			userId,
			validated.version,
			JSON.stringify(validated.classifications),
			JSON.stringify(validated.merges),
			seq,
		]
	);
	await setMetaIn(tx, "org_synced", "1");
}

export interface LocalStore
	extends
		ReturnType<typeof createWeeklyOutbox>,
		GoalMirror,
		WeeklyMirror,
		ReturnType<typeof createReminderActions>,
		ReturnType<typeof createGoalOutbox> {
	readNotification(
		user: string,
		input: LocalNotificationInput
	): Promise<LocalNotification | null>;
	readWidget(user: string, at: number): Promise<WidgetSnapshot | null>;
	readInsightRange(
		user: string,
		range: DateRange & { previous?: DateRange },
		now: number,
		newId: () => string
	): Promise<InsightSnapshot>;
	getHistoryArchive(): Promise<{
		userId: string;
		archive: HistoryArchive | null;
	}>;
	saveHistoryArchive(userId: string, archive: HistoryArchive): Promise<boolean>;
	readPushBinding(user: string): Promise<string | null>;
	setPushBinding(user: string, binding: string | null): Promise<boolean>;
	shouldDismissNotice(
		user: string,
		notice: NotificationNotice,
		now: number
	): Promise<boolean>;
	claimPushNotice(
		user: string,
		notice: NotificationNotice,
		now: number
	): Promise<"generic" | LocalNotification["message"]>;
	getMeta(key: MetaKey): Promise<string | null>;
	setMeta(key: MetaKey, value: string | null): Promise<void>;
	/**
	 * Makes the database belong to `userId`, wiping it first if it holds
	 * another user's data. Returns true when it wiped something.
	 */
	ensureUser(userId: string): Promise<boolean>;
	/** Deletes every record, the outbox and all metadata. */
	wipe(): Promise<void>;

	/**
	 * The server's records: every habit, and the completions in `range`
	 * (none for `"habits"`, all when omitted).
	 */
	readMirror(
		range?: DateRange | "habits" | "tasks",
		options?: { recurringOverdueFrom?: CalendarDate }
	): Promise<Mirror>;
	/** Every outbox entry, in insertion order. */
	readOutbox(): Promise<OutboxEntry[]>;
	/** Atomically closes reminder undo before returning a queue to the sender. */
	readOutboxForPush(user: string): Promise<OutboxEntry[]>;
	counts(): Promise<OutboxCounts>;

	/** A local change: one transaction inserting the mutation. */
	enqueue(mutation: Mutation, now: number): Promise<void>;
	/** Atomically deletes a failed entry and inserts a replacement pending entry. */
	replaceFailedMutation(
		failedMutationId: string,
		replacement: Mutation,
		now: number
	): Promise<void>;
	/**
	 * Records the server's answers: applied and duplicate entries become
	 * `applied` (replayed until the next full pull), rejected ones `failed`;
	 * canonical completion ids replace local ones in every entry still kept.
	 */
	applyPushResults(
		sent: readonly OutboxEntry[],
		results: readonly MutationResult[]
	): Promise<void>;
	/** Marks entries failed without sending them (e.g. blocked dependents). */
	failEntries(
		failures: readonly { mutationId: string; error: ApiErrorBody }[]
	): Promise<void>;
	/** A transient failure: counts the attempt, keeps the entries pending. */
	noteAttempt(
		mutationIds: readonly string[],
		error: ApiErrorBody
	): Promise<void>;
	/** Failed entries back to pending (keeps their place in the order). */
	retry(mutationIds: readonly string[]): Promise<void>;
	discard(mutationIds: readonly string[]): Promise<void>;

	/**
	 * Writes a pulled page and its cursor in one transaction, so an
	 * interrupted pull resumes from the last page written. The last page also
	 * drops the `applied` entries: the mirror now has their result.
	 */
	applyPullPage(page: {
		changes: PulledChanges;
		cursor: string;
		has_more: boolean;
	}): Promise<void>;
	/**
	 * Atomically commits accumulated pull changes, cursor, optional org/rollout
	 * metadata, and optionally clears `applied` outbox entries.
	 */
	commitSyncPull(input: CommitSyncPullInput): Promise<void>;
	/** Drops the mirror and the cursor (server asked for a full pull). */
	resetMirror(): Promise<void>;

	getDesktopOrganization(): Promise<DesktopOrganization>;
	setDesktopOrganization(
		org: DesktopOrganization,
		options?: { force?: boolean; snapshotSeq?: number }
	): Promise<void>;
	getRecurringOverdueFrom(): Promise<CalendarDate | null>;

	getSettings(): Promise<UserSettings | null>;
	setSettings(settings: UserSettings): Promise<void>;

	/**
	 * Cross-context lock (the background task runs its own JS context):
	 * true if `owner` holds it until `now + ttlMs`.
	 */
	acquireLease(owner: string, now: number, ttlMs: number): Promise<boolean>;
	releaseLease(owner: string): Promise<void>;
}

export function createLocalStore(open: () => Promise<SqlDatabase>): LocalStore {
	let ready: Promise<SqlDatabase> | null = null;
	const db = () => {
		ready ??= open().then(async (database) => {
			await migrate(database);
			return database;
		});
		ready.catch(() => {
			ready = null;
		});
		return ready;
	};

	const local: LocalStore = bindStore(db, () => invalidateNotifications(local));
	return local;
}

function noticeVersions(tx: SqlExecutor, user: string) {
	return tx.first<{ seq: number; version: number }>(
		`SELECT
 max(coalesce((SELECT facts_seq FROM goal_sync WHERE user_id=?),0),
 coalesce((SELECT facts_seq FROM weekly_sync WHERE user_id=?),0),
 coalesce((SELECT snapshot_seq FROM desktop_organization WHERE user_id=?),0)) AS seq,
 coalesce((SELECT version FROM desktop_organization WHERE user_id=?),0) AS version`,
		[user, user, user, user]
	);
}

// Reuse getDay and localWeekly on a single transaction. Their usual nested
// read transactions must use this executor rather than queue behind themselves.
function readOnlyDatabase(tx: SqlExecutor): SqlDatabase {
	const reject = (): never => {
		throw new Error("Read-only projection");
	};
	const executor: SqlExecutor = { first: tx.first, all: tx.all, run: reject };
	return {
		...executor,
		transaction: (task) => task(executor),
		exec: reject,
		close: reject,
	};
}

function bindStore(
	db: () => Promise<SqlDatabase>,
	onPreferencesChanged?: () => void
): LocalStore {
	const readOutboxWith = async (tx: SqlExecutor) =>
		(
			await tx.all<OutboxRow>(
				"SELECT seq, mutation_id, payload, state, attempts, last_error, created_at FROM outbox ORDER BY seq"
			)
		).map(toEntry);

	const getMeta = async (key: MetaKey) =>
		(
			await (
				await db()
			).first<{ value: string }>("SELECT value FROM meta WHERE key = ?", [key])
		)?.value ?? null;

	const wipeWith = async (tx: SqlExecutor) => {
		await clearWeeklyMirror(tx);
		await clearGoalMirror(tx);
		for (const table of [
			"weekly_outbox",
			"goal_outbox",
			"habits",
			"completions",
			"reschedules",
			"desktop_organization",
			"outbox",
			"meta",
		]) {
			await tx.run(`DELETE FROM ${table}`);
		}
	};

	return {
		...createReminderActions(async (task) =>
			(await db()).transaction((tx) => {
				// Keep all nested repository calls in this single exclusive transaction.
				const connection: SqlDatabase = {
					...readOnlyDatabase(tx),
					run: tx.run,
					transaction: (fn) => fn(tx),
				};
				return task(bindStore(async () => connection));
			})
		),
		...createGoalMirror(db, currentUserIdIn),
		...createWeeklyMirror(db, currentUserIdIn),
		...createWeeklyOutbox(db, currentUserIdIn),
		...createGoalOutbox(db, currentUserIdIn),
		getMeta,
		async readPushBinding(user) {
			return (await db()).transaction(async (tx) => {
				if (!user || (await currentUserIdIn(tx)) !== user) return null;
				return bindStore(async () => readOnlyDatabase(tx)).getMeta(
					"notification_binding"
				);
			});
		},
		async setPushBinding(user, binding) {
			return (await db()).transaction(async (tx) => {
				if (!user || (await currentUserIdIn(tx)) !== user) return false;
				const snapshot = bindStore(async () => readOnlyDatabase(tx));
				if ((await snapshot.getMeta("notification_binding")) !== binding) {
					await setMetaIn(tx, "notification_binding", binding);
					await setMetaIn(tx, "notice_digest", null);
					await setMetaIn(tx, "notice_reminder", null);
				}
				return true;
			});
		},
		// Reading the tray must never consume a foreground delivery.
		async shouldDismissNotice(user, notice, now) {
			return (await db()).transaction(async (tx) => {
				if (!user || (await currentUserIdIn(tx)) !== user) return false;
				const snapshot = bindStore(async () => readOnlyDatabase(tx));
				if ((await snapshot.getMeta("notification_binding")) !== notice.binding)
					return false;
				const settings = UserSettings.safeParse(await snapshot.getSettings());
				if (!settings.success || now < notice.generated_at) return false;
				const prefs = settings.data;
				const today = todayIn(prefs.timezone, now);
				if (now >= notice.expires_at || notice.date < today) return true;
				if (notice.show_titles && !prefs.show_titles_in_notifications)
					return true;
				if (
					notice.kind === "digest"
						? !prefs.morning_digest_enabled
						: prefs.reminder_time === null
				)
					return true;
				if (
					notice.date !== today ||
					notice.date !== todayIn(prefs.timezone, notice.generated_at)
				)
					return false;
				// A delayed pull must not turn a newer push into an empty day.
				const row = await noticeVersions(tx, user);
				if (
					!row ||
					row.seq < notice.facts_seq ||
					row.version < notice.organization_version
				)
					return false;
				const decision = await projectNotification(snapshot, user, {
					kind: notice.kind,
					date: notice.date,
					nowMs: now,
					allowCompletion: false,
				});
				return decision?.status === "remove";
			});
		},
		// One high-water mark per kind, shared by all foreground listeners. It
		// survives restarts and never stores the notification text or a target.
		async claimPushNotice(user, notice, now) {
			return (await db()).transaction(async (tx) => {
				if (!user || (await currentUserIdIn(tx)) !== user) return null;
				const snapshot = bindStore(async () => readOnlyDatabase(tx));
				if ((await snapshot.getMeta("notification_binding")) !== notice.binding)
					return null;
				const key =
					notice.kind === "digest" ? "notice_digest" : "notice_reminder";
				const last = await snapshot.getMeta(key);
				if (last && last >= notice.date) return null;
				const settings = UserSettings.safeParse(await snapshot.getSettings());
				if (!settings.success) return null;
				const row = await noticeVersions(tx, user);
				if (
					!row ||
					!isCurrentNotice(notice, now, {
						timezone: settings.data.timezone,
						factsSeq: row.seq,
						organizationVersion: row.version,
					})
				)
					return null;
				await setMetaIn(tx, key, notice.date);
				// Local edits can supersede the server text only on a matching
				// snapshot. Consume empty slots too so undo never revives them.
				if (
					notice.kind === "digest"
						? !settings.data.morning_digest_enabled
						: settings.data.reminder_time === null
				)
					return null;
				if (
					notice.facts_seq !== row.seq ||
					notice.organization_version !== row.version
				)
					return "generic";
				const decision = await projectNotification(snapshot, user, {
					kind: notice.kind,
					date: notice.date,
					nowMs: now,
					allowCompletion: false,
				});
				if (!decision || decision.status === "preserve") return "generic";
				if (decision.status === "remove") return null;
				return notice.show_titles && settings.data.show_titles_in_notifications
					? decision.message
					: "generic";
			});
		},
		async readNotification(user, input) {
			if (!user) return null;
			const database = await db();
			const decision = await database.transaction(async (tx) => {
				if ((await currentUserIdIn(tx)) !== user) return null;
				const snapshot = readOnlyDatabase(tx);
				return projectNotification(
					bindStore(async () => snapshot),
					user,
					input
				);
			});
			// The account may have been replaced as the read transaction ended.
			return (await currentUserIdIn(database)) === user ? decision : null;
		},
		async readWidget(user, at) {
			if (!user) return null;
			return (await db()).transaction(async (tx) => {
				if ((await currentUserIdIn(tx)) !== user) return null;
				const org = await tx.first<{ snapshot_seq: number }>(
					"SELECT snapshot_seq FROM desktop_organization WHERE user_id = ?",
					[user]
				);
				if (!org) return null;
				const snapshot = readOnlyDatabase(tx);
				return projectWidget(
					bindStore(async () => snapshot),
					user,
					at,
					org.snapshot_seq
				);
			});
		},
		async getHistoryArchive() {
			return (await db()).transaction(async (tx) => {
				const userId = await currentUserIdIn(tx);
				const row = await tx.first<{ value: string }>(
					"SELECT value FROM meta WHERE key = 'history_archive'"
				);
				return {
					userId,
					archive:
						row && userId ? HistoryArchive.parse(JSON.parse(row.value)) : null,
				};
			});
		},
		async saveHistoryArchive(userId, archive) {
			// Ignore a response after sign-out or a more recent write. The meta table
			// is wiped on account changes and survives sync mirror refreshes.
			return (await db()).transaction(async (tx) => {
				if (!userId || (await currentUserIdIn(tx)) !== userId) return false;
				const row = await tx.first<{ value: string }>(
					"SELECT value FROM meta WHERE key = 'history_archive'"
				);
				if (
					row &&
					HistoryArchive.parse(JSON.parse(row.value)).version >= archive.version
				)
					return false;
				await setMetaIn(
					tx,
					"history_archive",
					JSON.stringify(HistoryArchive.parse(archive))
				);
				return true;
			});
		},
		async setMeta(key, value) {
			await setMetaIn(await db(), key, value);
		},
		async ensureUser(userId) {
			return (await db()).transaction(async (tx) => {
				const row = await tx.first<{ value: string }>(
					"SELECT value FROM meta WHERE key = 'user_id'"
				);
				if (row?.value === userId) return false;
				const wiped = row !== null;
				if (wiped) await wipeWith(tx);
				await setMetaIn(tx, "user_id", userId);
				return wiped;
			});
		},
		async wipe() {
			await (await db()).transaction(wipeWith);
		},

		async readMirror(range, options) {
			return readMirrorIn(await db(), range, options);
		},
		async readInsightRange(user, range, now, newId) {
			const database = await db();
			const result = await database.transaction(async (tx) => {
				if (!user || (await currentUserIdIn(tx)) !== user)
					throw new Error("Account changed");
				// Keep both periods on the same SQLite snapshot, including local
				// writes that do not yet have a server sequence.
				const read = (window: DateRange) =>
					readInsightSnapshot(
						tx,
						user,
						window,
						now,
						newId,
						readMirrorIn,
						readOutboxWith
					);
				const current = await read(range);
				if (!range.previous || current.status !== "ready") return current;
				const previous = await read(range.previous);
				if (previous.status !== "ready") return previous;
				return {
					...current,
					previousFacts: previous.facts,
					conflicts: current.conflicts || previous.conflicts,
				};
			});
			if ((await currentUserIdIn(database)) !== user)
				throw new Error("Account changed");
			return result;
		},
		async readOutbox() {
			return readOutboxWith(await db());
		},
		async readOutboxForPush(user) {
			return (await db()).transaction(async (tx) => {
				if (!user || (await currentUserIdIn(tx)) !== user)
					throw new Error("Account changed");
				const entries = await readOutboxWith(tx);
				// A lost response cannot prove a write never reached the server.
				// Serialize the handoff with undo, even across background processes.
				if (
					entries.some(
						(e) => e.state === "pending" && e.mutation.type === "completion.set"
					)
				) {
					await setMetaIn(tx, "confirmed_reminder_mutation", null);
				}
				return entries;
			});
		},
		async counts() {
			const rows = await (
				await db()
			).all<{ state: OutboxState; n: number }>(
				"SELECT state, COUNT(*) AS n FROM (SELECT state FROM outbox UNION ALL SELECT CASE WHEN state='failed' THEN 'failed' ELSE 'pending' END FROM goal_outbox UNION ALL SELECT CASE WHEN state='failed' THEN 'failed' ELSE 'pending' END FROM weekly_outbox) GROUP BY state"
			);
			const of = (state: OutboxState) =>
				rows.find((row) => row.state === state)?.n ?? 0;
			return { pending: of("pending"), failed: of("failed") };
		},

		async enqueue(mutation, now) {
			await (
				await db()
			).transaction((tx) =>
				tx.run(
					"INSERT INTO outbox (mutation_id, type, habit_id, payload, created_at) VALUES (?, ?, ?, ?, ?)",
					[
						mutation.mutation_id,
						mutation.type,
						mutation.type === "habit.create" ||
						mutation.type === "lifecycle.create"
							? mutation.id
							: habitDependency(mutation),
						JSON.stringify(mutation),
						now,
					]
				)
			);
		},
		async replaceFailedMutation(failedMutationId, replacement, now) {
			await (
				await db()
			).transaction(async (tx) => {
				const existing = await tx.first<{ state: OutboxState }>(
					"SELECT state FROM outbox WHERE mutation_id = ?",
					[failedMutationId]
				);
				if (!existing || existing.state !== "failed") return;
				await tx.run("DELETE FROM outbox WHERE mutation_id = ?", [
					failedMutationId,
				]);
				await tx.run(
					"INSERT INTO outbox (mutation_id, type, habit_id, payload, created_at) VALUES (?, ?, ?, ?, ?)",
					[
						replacement.mutation_id,
						replacement.type,
						replacement.type === "habit.create" ||
						replacement.type === "lifecycle.create"
							? replacement.id
							: habitDependency(replacement),
						JSON.stringify(replacement),
						now,
					]
				);
			});
		},
		async applyPushResults(sent, results) {
			const byId = new Map(results.map((r) => [r.mutation_id, r]));
			await (
				await db()
			).transaction(async (tx) => {
				const canonical = new Map<string, string>();
				for (const entry of sent) {
					const { mutation } = entry;
					const result = byId.get(mutation.mutation_id);
					if (!result) {
						await tx.run(
							"UPDATE outbox SET attempts = attempts + 1 WHERE mutation_id = ?",
							[mutation.mutation_id]
						);
					} else if (result.status === "rejected") {
						await tx.run(
							"UPDATE outbox SET state = 'failed', attempts = attempts + 1, last_error = ? WHERE mutation_id = ?",
							[
								JSON.stringify(
									result.error ?? {
										code: "unknown",
										message: "Rejected",
									}
								),
								mutation.mutation_id,
							]
						);
					} else {
						if (
							mutation.type === "completion.set" &&
							result.canonical_id &&
							result.canonical_id !== mutation.id
						) {
							canonical.set(mutation.id, result.canonical_id);
						}
						await tx.run(
							"UPDATE outbox SET state = 'applied', attempts = attempts + 1, last_error = NULL WHERE mutation_id = ?",
							[mutation.mutation_id]
						);
					}
				}
				if (canonical.size === 0) return;
				const kept = await readOutboxWith(tx);
				const remapped = remapIds(
					kept.map((entry) => entry.mutation),
					canonical
				);
				await rewritePayloads(
					tx,
					kept
						.map((entry, i) => ({ ...entry, mutation: remapped[i]! }))
						.filter((entry, i) => entry.mutation !== kept[i]!.mutation)
				);
			});
		},
		async failEntries(failures) {
			await (
				await db()
			).transaction(async (tx) => {
				for (const { mutationId, error } of failures) {
					await tx.run(
						"UPDATE outbox SET state = 'failed', last_error = ? WHERE mutation_id = ?",
						[JSON.stringify(error), mutationId]
					);
				}
			});
		},
		async noteAttempt(mutationIds, error) {
			await (
				await db()
			).transaction(async (tx) => {
				for (const id of mutationIds) {
					await tx.run(
						"UPDATE outbox SET attempts = attempts + 1, last_error = ? WHERE mutation_id = ?",
						[JSON.stringify(error), id]
					);
				}
			});
		},
		async retry(mutationIds) {
			await (
				await db()
			).transaction(async (tx) => {
				for (const id of mutationIds) {
					await tx.run(
						"UPDATE outbox SET state = 'pending', last_error = NULL WHERE mutation_id = ? AND state = 'failed'",
						[id]
					);
				}
			});
		},
		async discard(mutationIds) {
			await (
				await db()
			).transaction(async (tx) => {
				for (const id of mutationIds) {
					await tx.run("DELETE FROM outbox WHERE mutation_id = ?", [id]);
				}
			});
		},

		async applyPullPage({ changes, cursor, has_more }) {
			await (
				await db()
			).transaction(async (tx) => {
				await writeMirror(tx, changes);
				await setMetaIn(tx, "cursor", cursor);
				if (!has_more) {
					await tx.run("DELETE FROM outbox WHERE state = 'applied'");
				}
			});
		},
		async commitSyncPull(input) {
			await (
				await db()
			).transaction(async (tx) => {
				const userId = await currentUserIdIn(tx);
				if (input.userId !== undefined && input.userId !== userId)
					throw new Error("Account changed");
				if (input.goals)
					await commitGoals(
						tx,
						userId,
						input.goals,
						input.snapshotSeq,
						!!input.reset
					);
				if (input.reset) {
					// Weekly sync has its own independent reset cursor.
					if (!input.goals) await clearGoalMirror(tx);
					await tx.run("DELETE FROM habits");
					await tx.run("DELETE FROM completions");
					await tx.run("DELETE FROM reschedules");
				}
				await writeMirror(tx, input.changes);
				await setMetaIn(tx, "cursor", input.cursor);
				if (input.clearAppliedOutbox !== false) {
					await tx.run("DELETE FROM outbox WHERE state = 'applied'");
				}
				if (input.recurringOverdueFrom !== undefined) {
					await setMetaIn(
						tx,
						"recurring_overdue_from",
						input.recurringOverdueFrom
					);
				}
				if (input.organization !== undefined) {
					await writeDesktopOrganizationIn(tx, userId, input.organization, {
						...(input.snapshotSeq !== undefined && {
							snapshotSeq: input.snapshotSeq,
						}),
					});
				} else if (input.snapshotSeq !== undefined) {
					await tx.run(
						"UPDATE desktop_organization SET snapshot_seq = ? WHERE user_id = ?",
						[input.snapshotSeq, userId]
					);
				}
			});
		},
		async resetMirror() {
			await (
				await db()
			).transaction(async (tx) => {
				await tx.run("DELETE FROM habits");
				await tx.run("DELETE FROM completions");
				await tx.run("DELETE FROM reschedules");
				await clearGoalMirror(tx);
				await clearWeeklyMirror(tx);
				await tx.run("DELETE FROM desktop_organization");
				await setMetaIn(tx, "cursor", null);
				await setMetaIn(tx, "org_synced", null);
				await setMetaIn(tx, "recurring_overdue_from", null);
			});
		},

		async getDesktopOrganization() {
			const database = await db();
			const userId = await currentUserIdIn(database);
			const row = await database.first<{
				version: number;
				classifications: string;
				merges: string;
			}>(
				"SELECT version, classifications, merges FROM desktop_organization WHERE user_id = ?",
				[userId]
			);
			if (!row) return emptyOrganization();
			try {
				const parsed = DesktopOrganizationSchema.safeParse({
					version: row.version,
					classifications: JSON.parse(row.classifications),
					merges: JSON.parse(row.merges),
				});
				return parsed.success ? parsed.data : emptyOrganization();
			} catch {
				return emptyOrganization();
			}
		},
		async setDesktopOrganization(org, options) {
			await (
				await db()
			).transaction(async (tx) => {
				const userId = await currentUserIdIn(tx);
				await writeDesktopOrganizationIn(tx, userId, org, options);
			});
			onPreferencesChanged?.();
		},
		async getRecurringOverdueFrom() {
			const value = await getMeta("recurring_overdue_from");
			return value && isCalendarDate(value) ? value : null;
		},

		async getSettings() {
			const value = await getMeta("settings");
			if (!value) return null;
			// A copy saved by 2.1.0 lacks the 2.2.0 fields: the schema fills
			// their defaults.
			const stored: unknown = JSON.parse(value);
			const parsed = UserSettings.safeParse(stored);
			return parsed.success ? parsed.data : (stored as UserSettings);
		},
		async setSettings(settings) {
			await setMetaIn(await db(), "settings", JSON.stringify(settings));
			onPreferencesChanged?.();
		},

		async acquireLease(owner, now, ttlMs) {
			return (await db()).transaction(async (tx) => {
				const rows = await tx.all<{ key: MetaKey; value: string }>(
					"SELECT key, value FROM meta WHERE key IN ('lock_owner', 'lock_until')"
				);
				const holder = rows.find((row) => row.key === "lock_owner")?.value;
				const until = Number(
					rows.find((row) => row.key === "lock_until")?.value ?? 0
				);
				if (holder && holder !== owner && until > now) return false;
				await setMetaIn(tx, "lock_owner", owner);
				await setMetaIn(tx, "lock_until", String(now + ttlMs));
				return true;
			});
		},
		async releaseLease(owner) {
			await (
				await db()
			).transaction(async (tx) => {
				const holder = await tx.first<{ value: string }>(
					"SELECT value FROM meta WHERE key = 'lock_owner'"
				);
				if (holder?.value !== owner) return;
				await setMetaIn(tx, "lock_owner", null);
				await setMetaIn(tx, "lock_until", null);
			});
		},
	};
}

async function readMirrorIn(
	database: SqlExecutor,
	range?: DateRange | "habits" | "tasks",
	options?: { recurringOverdueFrom?: CalendarDate; insightsUser?: string }
): Promise<Mirror> {
	const habits = (
		await database.all<HabitRow>(
			`SELECT ${HABIT_COLUMNS} FROM habits ORDER BY created_at, id`
		)
	).map(toHabit);
	const reschedules = await database.all<HabitReschedule>(
		`SELECT ${RESCHEDULE_COLUMNS} FROM reschedules ORDER BY habit_id, original_date, sequence`
	);
	if (range === "habits") return { habits, completions: [], reschedules };
	const params: SqlValue[] = [];
	let where = "";
	if (range === "tasks") {
		where =
			" WHERE habit_id IN (SELECT id FROM habits WHERE json_extract(schedule, '$.type') IN ('once','deadline'))";
	} else if (range) {
		params.push(range.from, range.to);
		// Deadline tasks (2.13.0) count through their first completion,
		// whatever the range, and a postponed occurrence (2.16.0) is
		// fulfilled by one from its nominal date on: all of theirs come along.
		where =
			" WHERE (date BETWEEN ? AND ? OR habit_id IN (SELECT id FROM habits WHERE json_extract(schedule, '$.type') = 'deadline' OR EXISTS (SELECT 1 FROM json_each(schedule_history) WHERE json_extract(value, '$.schedule.type') = 'deadline')) OR habit_id IN (SELECT habit_id FROM reschedules WHERE deleted_at IS NULL)";
		if (options?.insightsUser) {
			where = ` WHERE (date BETWEEN ? AND ? OR habit_id IN (${fullHistoryIds})`;
			params.push(options.insightsUser);
		}
		if (options?.recurringOverdueFrom) {
			const recurringFrom = options.recurringOverdueFrom;
			const monthlyMin = maxDate(recurringFrom, addDays(range.to, -32));
			const yearlyMin = maxDate(recurringFrom, addDays(range.to, -367));
			where +=
				" OR (deleted_at IS NULL AND date >= ? AND date <= ? AND habit_id IN (SELECT id FROM habits WHERE deleted_at IS NULL AND archived_at IS NULL AND json_extract(schedule, '$.type') = 'monthly_days'))" +
				" OR (deleted_at IS NULL AND date >= ? AND date <= ? AND habit_id IN (SELECT id FROM habits WHERE deleted_at IS NULL AND archived_at IS NULL AND json_extract(schedule, '$.type') = 'yearly'))";
			params.push(monthlyMin, range.from, yearlyMin, range.from);
		}
		where += ")";
	}
	const completions = await database.all<Completion>(
		`SELECT ${COMPLETION_COLUMNS} FROM completions${where} ORDER BY date`,
		params
	);
	return { habits, completions, reschedules };
}
