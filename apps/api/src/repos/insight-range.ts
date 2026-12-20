import {
	and,
	between,
	eq,
	gt,
	inArray,
	isNotNull,
	isNull,
	or,
	sql,
} from "drizzle-orm";
import type { Db } from "../db/client.ts";
import {
	completions,
	desktopOrganization,
	goalEntries,
	goalStates,
	habits,
	habitReschedules,
	syncState,
	weeklyEntries,
	weeklyRoutines,
} from "../db/schema.ts";
import {
	fromCompletionRow,
	fromGoalEntryRow,
	fromGoalStateRow,
	fromHabitRow,
	fromRescheduleRow,
	fromWeeklyEntryRow,
	fromWeeklyRoutineRow,
} from "../db/records.ts";
import type { InsightFacts } from "@habits/contracts";

/** All seven streams share server_seq. Read a bounded prefix of each in
 * one D1 snapshot, then take the lowest limit sequence numbers globally.
 * The next page starts strictly after the last emitted sequence. */
export async function readInsightPage(
	db: Db,
	userId: string,
	bounds: {
		from: string;
		to: string;
		firstWeek: string;
		lastWeek: string;
	} | null,
	after: number,
	limit: number
) {
	const active = and(eq(habits.user_id, userId), isNull(habits.deleted_at));
	const activeIds = db.select({ id: habits.id }).from(habits).where(active);
	const activeWeekly = and(
		eq(weeklyRoutines.user_id, userId),
		sql`json_extract(${weeklyRoutines.routine}, '$.deleted_at') IS NULL`
	);
	const weeklyIds = db
		.select({ id: weeklyRoutines.id })
		.from(weeklyRoutines)
		.where(activeWeekly);
	// A first completion or an earlier mark between the nominal and moved
	// date can change whether an occurrence is due even outside the margin.
	const tasks = db
		.select({ id: habits.id })
		.from(habits)
		.where(
			and(
				active,
				sql`(json_extract(${habits.schedule}, '$.type') IN ('once','deadline') OR EXISTS (
SELECT 1 FROM json_each(${habits.schedule_history}) AS period
WHERE json_extract(period.value, '$.schedule.type') IN ('once','deadline')
))`
			)
		);
	const moved = and(
		eq(habitReschedules.user_id, userId),
		isNull(habitReschedules.deleted_at),
		inArray(habitReschedules.habit_id, activeIds)
	);
	const movedIds = db
		.select({ id: habitReschedules.habit_id })
		.from(habitReschedules)
		.where(moved);
	const [seq, org, h, c, r, g, e, w, l] = await db.batch([
		db
			.select({ seq: syncState.seq })
			.from(syncState)
			.where(eq(syncState.user_id, userId)),
		db
			.select({
				version: desktopOrganization.version,
				merges: desktopOrganization.merges,
			})
			.from(desktopOrganization)
			.where(eq(desktopOrganization.user_id, userId)),
		db
			.select()
			.from(habits)
			.where(and(active, gt(habits.server_seq, after)))
			.orderBy(habits.server_seq)
			.limit(limit + 1),
		db
			.select()
			.from(completions)
			.where(
				and(
					eq(completions.user_id, userId),
					gt(completions.server_seq, after),
					isNull(completions.deleted_at),
					inArray(completions.habit_id, activeIds),
					bounds
						? or(
								between(completions.date, bounds.from, bounds.to),
								inArray(completions.habit_id, tasks),
								inArray(completions.habit_id, movedIds)
							)
						: undefined
				)
			)
			.orderBy(completions.server_seq)
			.limit(limit + 1),
		db
			.select()
			.from(habitReschedules)
			.where(and(moved, gt(habitReschedules.server_seq, after)))
			.orderBy(habitReschedules.server_seq)
			.limit(limit + 1),
		db
			.select()
			.from(goalStates)
			.where(
				and(
					eq(goalStates.user_id, userId),
					gt(goalStates.server_seq, after),
					inArray(goalStates.habit_id, activeIds)
				)
			)
			.orderBy(goalStates.server_seq)
			.limit(limit + 1),
		db
			.select()
			.from(goalEntries)
			.where(
				and(
					eq(goalEntries.user_id, userId),
					gt(goalEntries.server_seq, after),
					inArray(goalEntries.habit_id, activeIds),
					isNotNull(goalEntries.delta),
					bounds
						? or(
								between(goalEntries.origin_date, bounds.from, bounds.to),
								inArray(goalEntries.habit_id, tasks),
								inArray(goalEntries.habit_id, movedIds)
							)
						: undefined
				)
			)
			.orderBy(goalEntries.server_seq)
			.limit(limit + 1),
		db
			.select()
			.from(weeklyRoutines)
			.where(and(activeWeekly, gt(weeklyRoutines.server_seq, after)))
			.orderBy(weeklyRoutines.server_seq)
			.limit(limit + 1),
		db
			.select()
			.from(weeklyEntries)
			.where(
				and(
					eq(weeklyEntries.user_id, userId),
					gt(weeklyEntries.server_seq, after),
					isNotNull(weeklyEntries.delta),
					inArray(weeklyEntries.habit_id, weeklyIds),
					bounds
						? between(
								weeklyEntries.week_start,
								bounds.firstWeek,
								bounds.lastWeek
							)
						: undefined
				)
			)
			.orderBy(weeklyEntries.server_seq)
			.limit(limit + 1),
	]);
	const keys = [...h, ...c, ...r, ...g, ...e, ...w, ...l]
		.map((row) => row.server_seq)
		.sort((a, b) => a - b);
	const next = keys.length > limit ? keys[limit - 1] : undefined;
	const take = ({ server_seq }: { server_seq: number }) =>
		next === undefined || server_seq <= next;
	const facts: InsightFacts = {
		habits: h.filter(take).map(fromHabitRow),
		completions: c
			.filter(take)
			.map(({ habit_id, date }) => ({ habit_id, date, deleted_at: null })),
		reschedules: r.filter(take).map(fromRescheduleRow),
		goalStates: g.filter(take).map((row) => {
			const { habit_id, revision, history } = fromGoalStateRow(row);
			return { habit_id, revision, history };
		}),
		goalEntries: e.filter(take).map(fromGoalEntryRow),
		weeklyRoutines: w.filter(take).map(fromWeeklyRoutineRow),
		weeklyEntries: l.filter(take).map(fromWeeklyEntryRow),
		merges: after === 0 ? (org[0]?.merges ?? []) : [],
	};
	return {
		facts,
		// Exports have no calendar bounds and preserve completion identities and instants.
		fullCompletions: bounds ? [] : c.filter(take).map(fromCompletionRow),
		facts_seq: seq[0]?.seq ?? 0,
		organization_version: org[0]?.version ?? 0,
		next,
	};
}
