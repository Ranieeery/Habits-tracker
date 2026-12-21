// Boundary between D1 rows and contract records. Writes parse the record with
// its `@habits/contracts` schema first, so nothing invalid (e.g. an unknown
// schedule type) reaches the database; reads parse the row back, keeping a
// schedule type this version does not know (a rollback after a newer API
// wrote it) instead of failing every read. `server_seq`
// (the sync cursor, set by triggers) is server bookkeeping: never written here
// and dropped on read.
import {
	WeeklyRoutine,
	WeeklyMutation,
	WeeklyProgressEntry,
	GoalHistory,
	GoalSetMutation,
	GoalProgressEntry,
	Completion,
	Habit,
	HabitReschedule,
	HistoryArchive,
	PushSubscription,
	Schedule,
	UserSettings,
} from "@habits/contracts";
import { roundDownToQuarter } from "@habits/core";
import type {
	weeklyRoutines,
	weeklyEntries,
	goalEntries,
	goalStates,
	CompletionRow,
	completions,
	HabitRescheduleRow,
	HabitRow,
	historyArchive,
	habitReschedules,
	habits,
	PushSubscriptionRow,
	pushSubscriptions,
	UserSettingsRow,
	userSettings,
} from "./schema.ts";

export function fromHistoryArchiveRow(
	row: Pick<typeof historyArchive.$inferSelect, "placements" | "version">
): HistoryArchive {
	return HistoryArchive.parse({
		version: row.version,
		placements: row.placements,
	});
}

export function toHistoryArchiveRow(
	userId: string,
	value: HistoryArchive
): typeof historyArchive.$inferInsert {
	return { user_id: userId, ...HistoryArchive.parse(value) };
}

type HabitInsert = typeof habits.$inferInsert;
type CompletionInsert = typeof completions.$inferInsert;
type HabitRescheduleInsert = typeof habitReschedules.$inferInsert;
type UserSettingsInsert = typeof userSettings.$inferInsert;
type PushSubscriptionInsert = typeof pushSubscriptions.$inferInsert;

/** Drops `user_id`; records never expose it. */
function withoutUserId<T extends { user_id: string }>({
	user_id: _,
	...record
}: T): Omit<T, "user_id"> {
	return record;
}

/** Drops `user_id` and the sync `server_seq`. */
function withoutServerFields<
	T extends { user_id: string; server_seq: number },
>({ server_seq: _, ...row }: T): Omit<Omit<T, "server_seq">, "user_id"> {
	return withoutUserId(row);
}

/** A habit as written: its schedule must be one this version knows. */
const WritableHabit = Habit.extend({ schedule: Schedule });

export function toHabitRow(userId: string, habit: Habit): HabitInsert {
	return { ...WritableHabit.parse(habit), user_id: userId };
}

/**
 * A changed habit for a partial update. The schedule is parsed tolerantly:
 * a changed schedule was already validated with `Schedule` by the request or
 * mutation schema, and an unchanged unknown one (written by a newer API) is
 * not rewritten (`changedHabitFields` writes only the fields a change carries).
 */
export function toHabitPatchRow(userId: string, habit: Habit): HabitInsert {
	return { ...Habit.parse(habit), user_id: userId };
}

export function fromHabitRow(row: HabitRow): Habit {
	const { lifecycle, schedule_history, exceptions, ...habit } =
		withoutServerFields(row);
	return Habit.parse({
		...habit,
		...(exceptions !== null && { exceptions }),
		...(lifecycle !== null && { lifecycle }),
		...(schedule_history !== null && { schedule_history }),
	});
}

export function toCompletionRow(
	userId: string,
	completion: Completion
): CompletionInsert {
	return { ...Completion.parse(completion), user_id: userId };
}

export function fromCompletionRow(row: CompletionRow): Completion {
	return Completion.parse(withoutServerFields(row));
}

export function toRescheduleRow(
	userId: string,
	reschedule: HabitReschedule
): HabitRescheduleInsert {
	return { ...HabitReschedule.parse(reschedule), user_id: userId };
}

export function fromRescheduleRow(row: HabitRescheduleRow): HabitReschedule {
	return HabitReschedule.parse(withoutServerFields(row));
}

export function toUserSettingsRow(
	userId: string,
	settings: UserSettings
): UserSettingsInsert {
	return { ...UserSettings.parse(settings), user_id: userId };
}

/**
 * Reads settings. A reminder time off the 15-minute grid (written by a 2.1.0
 * API between migration `0005` and the 2.2.0 deploy) is rounded down like
 * the migration did, instead of failing the read.
 */
export function fromUserSettingsRow(row: UserSettingsRow): UserSettings {
	const record = withoutUserId(row);
	return UserSettings.parse({
		...record,
		reminder_time:
			record.reminder_time === null
				? null
				: roundDownToQuarter(record.reminder_time),
	});
}

export function toPushSubscriptionRow(
	userId: string,
	subscription: PushSubscription
): PushSubscriptionInsert {
	const parsed = PushSubscription.parse(subscription);
	const empty = {
		endpoint: null,
		p256dh: null,
		auth: null,
		token: null,
		notification_binding: null,
	};
	return { ...empty, ...parsed, user_id: userId };
}

export function fromPushSubscriptionRow(
	row: PushSubscriptionRow
): PushSubscription {
	const { endpoint, p256dh, auth, token, notification_binding, ...common } =
		withoutUserId(row);
	return PushSubscription.parse(
		row.kind === "webpush"
			? { ...common, endpoint, p256dh, auth }
			: {
					...common,
					token,
					...(notification_binding !== null && { notification_binding }),
				}
	);
}

export function toGoalStateRow(
	userId: string,
	habitId: string,
	history: GoalHistory,
	revision: number
) {
	return {
		user_id: userId,
		habit_id: habitId,
		history: GoalHistory.parse(history),
		revision,
	} satisfies typeof goalStates.$inferInsert;
}
export function fromGoalStateRow(row: typeof goalStates.$inferSelect) {
	return {
		habit_id: row.habit_id,
		history: GoalHistory.parse(row.history),
		revision: row.revision,
		server_seq: row.server_seq,
	};
}
export function toGoalEntryRow(
	userId: string,
	change: GoalSetMutation | GoalProgressEntry
) {
	const entry = "mutation" in change ? GoalProgressEntry.parse(change) : null;
	const mutation = entry?.mutation ?? GoalSetMutation.parse(change);
	return {
		user_id: userId,
		habit_id: mutation.habit_id,
		mutation_id: mutation.mutation_id,
		origin_date:
			mutation.type === "goal.set"
				? mutation.version.effective_date
				: mutation.origin_date,
		mutation,
		delta: entry?.delta ?? null,
		write_token: crypto.randomUUID(),
	} satisfies typeof goalEntries.$inferInsert;
}
export function fromGoalEntryRow(row: typeof goalEntries.$inferSelect) {
	return GoalProgressEntry.parse({ mutation: row.mutation, delta: row.delta });
}
export function fromGoalMutationRow(row: typeof goalEntries.$inferSelect) {
	return row.delta === null
		? GoalSetMutation.parse(row.mutation)
		: fromGoalEntryRow(row).mutation;
}

export function fromWeeklyRoutineRow(row: typeof weeklyRoutines.$inferSelect) {
	const routine = WeeklyRoutine.parse(row.routine);
	if (routine.id !== row.id || routine.revision !== row.revision)
		throw new Error("Inconsistent weekly routine");
	return routine;
}
export function fromWeeklyEntryRow(row: typeof weeklyEntries.$inferSelect) {
	const entry = WeeklyProgressEntry.parse({
		mutation: row.mutation,
		delta: row.delta,
	});
	if (
		entry.mutation.habit_id !== row.habit_id ||
		entry.mutation.mutation_id !== row.mutation_id ||
		entry.mutation.week_start !== row.week_start
	)
		throw new Error("Inconsistent weekly entry");
	return entry;
}
export function fromWeeklyReceiptRow(row: typeof weeklyEntries.$inferSelect) {
	const mutation = WeeklyMutation.parse(row.mutation);
	if (
		mutation.habit_id !== row.habit_id ||
		mutation.mutation_id !== row.mutation_id
	)
		throw new Error("Inconsistent weekly receipt");
	return { mutation, revision: row.revision };
}
export function toWeeklyRows(
	userId: string,
	input: {
		routine: WeeklyRoutine;
		mutation: WeeklyMutation;
		entry: WeeklyProgressEntry | null;
	}
) {
	const routine = WeeklyRoutine.parse(input.routine);
	const mutation = WeeklyMutation.parse(input.mutation);
	const entry = input.entry && WeeklyProgressEntry.parse(input.entry);
	if (
		mutation.habit_id !== routine.id ||
		(mutation.type === "weekly.create") !== (routine.revision === 1) ||
		(entry && JSON.stringify(entry.mutation) !== JSON.stringify(mutation))
	)
		throw new Error("Inconsistent weekly write");
	return {
		state: {
			user_id: userId,
			id: routine.id,
			revision: routine.revision,
			routine,
			write_token: crypto.randomUUID(),
		} satisfies typeof weeklyRoutines.$inferInsert,
		receipt: {
			user_id: userId,
			habit_id: routine.id,
			mutation_id: mutation.mutation_id,
			week_start: entry?.mutation.week_start ?? null,
			revision: routine.revision,
			mutation,
			delta: entry?.delta ?? null,
		} satisfies typeof weeklyEntries.$inferInsert,
	};
}
