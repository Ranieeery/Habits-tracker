import {
	DesktopOrganizationSchema,
	GoalHistory,
	GoalProgressEntry,
	WeeklyRoutine,
	WeeklyProgressEntry,
	UserSettings,
	type InsightFacts,
} from "@habits/contracts";
import {
	materialize,
	todayIn,
	isCalendarDate,
	insightBounds,
} from "@habits/core";
import { cursorIn as goalCursor } from "./goal-mirror.ts";
import { cursorIn as weeklyCursor } from "./weekly-mirror.ts";
import { readGoalOutboxIn } from "./goal-outbox.ts";
import { readWeeklyOutboxIn } from "./weekly-outbox.ts";
import { replayGoal } from "./goal-projection.ts";
import { projectWeekly } from "./weekly-projection.ts";
import type { SqlExecutor } from "./sql.ts";
import type { DateRange, Mirror, OutboxEntry } from "./store.ts";

export type InsightSnapshot =
	| { status: "incomplete" | "unsupported" }
	| {
			status: "ready";
			facts: InsightFacts;
			previousFacts?: InsightFacts;
			timeZone: string;
			pending: boolean;
			conflicts: boolean;
			factsSeq: number;
			organizationVersion: number;
	  };

// Include all facts for queued habits during replay. An edit outside the
// report may change an occurrence inside it. Trim the extra rows afterwards.
export const fullHistoryIds = `SELECT id FROM habits WHERE
 json_extract(schedule,'$.type') IN ('once','deadline') OR EXISTS
 (SELECT 1 FROM json_each(schedule_history) WHERE json_extract(value,'$.schedule.type') IN ('once','deadline'))
 UNION SELECT habit_id FROM reschedules WHERE deleted_at IS NULL
 UNION SELECT habit_id FROM outbox
 UNION SELECT json_extract(payload,'$.habit_id') FROM goal_outbox WHERE user_id=?`;

/** One exclusive SQLite read. The mirror is single-account; the caller
 * checks ownership in this transaction and again before returning results. */
export async function readInsightSnapshot(
	tx: SqlExecutor,
	user: string,
	range: DateRange,
	now: number,
	newId: () => string,
	readMirror: (
		tx: SqlExecutor,
		range: DateRange,
		options: { insightsUser: string }
	) => Promise<Mirror>,
	readOutbox: (tx: SqlExecutor) => Promise<OutboxEntry[]>
): Promise<InsightSnapshot> {
	const meta = new Map(
		(
			await tx.all<{ key: string; value: string }>(
				"SELECT key,value FROM meta WHERE key IN ('initial_sync_done','cursor','weekly_version','settings','recurring_overdue_from','org_synced')"
			)
		).map(({ key, value }) => [key, value])
	);
	const settings = meta.get("settings");
	if (!settings || meta.get("initial_sync_done") !== "1" || !meta.get("cursor"))
		return { status: "incomplete" };
	const timeZone = UserSettings.parse(JSON.parse(settings)).timezone;
	const today = todayIn(timeZone, now);
	const rollout = meta.get("recurring_overdue_from");
	const recurringOverdueFrom =
		rollout && isCalendarDate(rollout) ? rollout : undefined;
	const bounds = insightBounds(range, today, recurringOverdueFrom);
	if (!bounds) throw new RangeError("Invalid insight range");

	const goal = await goalCursor(tx, user);
	const weekly = await weeklyCursor(tx, user);
	if (goal?.has_more || weekly?.has_more) return { status: "incomplete" };
	if (
		!goal ||
		meta.get("weekly_version") !== "1" ||
		meta.get("org_synced") !== "1"
	)
		return { status: "unsupported" };
	const org = await tx.first<{
		version: number;
		merges: string;
		classifications: string;
		snapshot_seq: number;
	}>(
		"SELECT version,merges,classifications,snapshot_seq FROM desktop_organization WHERE user_id=?",
		[user]
	);
	// A weekly push can advance the account sequence after the daily pull.
	// Wait for the next matching snapshot instead of comparing mixed versions.
	if (
		!org ||
		!weekly ||
		weekly.facts_seq !== goal.facts_seq ||
		org.snapshot_seq !== goal.facts_seq
	)
		return { status: "incomplete" };
	const { merges } = DesktopOrganizationSchema.parse({
		version: org.version,
		merges: JSON.parse(org.merges),
		classifications: JSON.parse(org.classifications),
	});
	const dailyQueue = await readOutbox(tx);
	const goals = await readGoalOutboxIn(tx, user);
	const weeklies = await readWeeklyOutboxIn(tx, user);
	const state = materialize(
		await readMirror(tx, bounds, { insightsUser: user }),
		dailyQueue.filter((e) => e.state !== "failed").map((e) => e.mutation),
		{
			now,
			newId,
			timeZone,
			legacyScheduleDate: today,
			...(recurringOverdueFrom && { recurringOverdueFrom }),
		}
	);
	const habits = [...state.habits.values()].filter(
		(h) => h.deleted_at === null
	);
	const ids = new Set(habits.map((h) => h.id));
	const reschedules = [...state.reschedules.values()].filter(
		(m) => ids.has(m.habit_id) && m.deleted_at === null
	);
	const whole = new Set(reschedules.map((m) => m.habit_id));
	for (const h of habits) {
		if (
			[h.schedule, ...(h.schedule_history ?? []).map((r) => r.schedule)].some(
				(s) => s.type === "once" || s.type === "deadline"
			)
		)
			whole.add(h.id);
	}
	const include = (id: string, day: string) =>
		ids.has(id) && (whole.has(id) || (day >= bounds.from && day <= bounds.to));

	const byHabit = new Map<
		string,
		InsightFacts["goalStates"][number] & { entries: GoalProgressEntry[] }
	>();
	for (const row of await tx.all<{
		habit_id: string;
		revision: number;
		history: string;
	}>("SELECT habit_id,revision,history FROM goal_states WHERE user_id=?", [
		user,
	])) {
		if (ids.has(row.habit_id))
			byHabit.set(row.habit_id, {
				...row,
				history: GoalHistory.parse(JSON.parse(row.history)),
				entries: [],
			});
	}
	const rows = await tx.all<{ payload: string }>(
		`SELECT payload FROM goal_entries WHERE user_id=? AND
 (json_extract(payload,'$.mutation.origin_date') BETWEEN ? AND ? OR habit_id IN (${fullHistoryIds})) ORDER BY seq`,
		[user, bounds.from, bounds.to, user]
	);
	for (const row of rows) {
		const entry = GoalProgressEntry.parse(JSON.parse(row.payload));
		byHabit.get(entry.mutation.habit_id)?.entries.push(entry);
	}
	const blocked = new Set<string>();
	for (const item of goals) {
		const m = item.mutation,
			id = m.habit_id;
		if (blocked.has(id)) continue;
		const view = byHabit.get(id) ?? {
			habit_id: id,
			history: [],
			entries: [],
			revision: 0,
		};
		const previous = view.history,
			count = view.entries.length;
		if (
			item.state === "failed" ||
			!replayGoal(
				state,
				view,
				m,
				timeZone,
				recurringOverdueFrom ?? null,
				m.created_at
			)
		) {
			blocked.add(id);
			continue;
		}
		if (previous !== view.history || count !== view.entries.length)
			view.revision++;
		byHabit.set(id, view);
	}
	const routines = await tx.all<{ payload: string }>(
		"SELECT payload FROM weekly_routines WHERE user_id=? AND deleted_at IS NULL",
		[user]
	);
	const weeklyRows = await tx.all<{ payload: string }>(
		`SELECT payload FROM weekly_entries WHERE user_id=? AND
 (week_start BETWEEN ? AND ? OR habit_id IN (SELECT habit_id FROM weekly_outbox WHERE user_id=?)) ORDER BY seq`,
		[user, bounds.firstWeek, bounds.lastWeek, user]
	);
	const projected = projectWeekly(
		{
			routines: routines.map((r) => WeeklyRoutine.parse(JSON.parse(r.payload))),
			entries: weeklyRows.map((r) =>
				WeeklyProgressEntry.parse(JSON.parse(r.payload))
			),
		},
		weeklies,
		timeZone,
		now
	);
	const weeklyRoutines = projected.routines.filter(
		(r) => r.deleted_at === null
	);
	const weeklyIds = new Set(weeklyRoutines.map((r) => r.id));
	const allQueues = [...dailyQueue, ...goals, ...weeklies];
	const facts: InsightFacts = {
		habits,
		reschedules,
		merges,
		...(recurringOverdueFrom && { recurringOverdueFrom }),
		completions: [...state.completions.values()]
			.filter((c) => c.deleted_at === null && include(c.habit_id, c.date))
			.map(({ habit_id, date }) => ({ habit_id, date, deleted_at: null })),
		goalStates: [...byHabit.values()].map(
			({ habit_id, history, revision }) => ({ habit_id, history, revision })
		),
		goalEntries: [...byHabit.values()].flatMap((v) =>
			v.entries.filter((e) => include(v.habit_id, e.mutation.origin_date))
		),
		weeklyRoutines,
		weeklyEntries: projected.entries.filter(
			({ mutation: m }) =>
				weeklyIds.has(m.habit_id) &&
				m.week_start >= bounds.firstWeek &&
				m.week_start <= bounds.lastWeek
		),
	};
	return {
		status: "ready",
		facts,
		timeZone,
		pending: allQueues.some((e) => e.state !== "failed"),
		conflicts: !!(
			blocked.size ||
			projected.blocked.length ||
			allQueues.some((e) => e.state === "failed")
		),
		factsSeq: goal.facts_seq,
		organizationVersion: org.version,
	};
}
