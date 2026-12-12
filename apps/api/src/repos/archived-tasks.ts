import {
	type CalendarDate,
	type DesktopTaskMerge,
	type Habit,
	isSupportedSchedule,
	type Schedule,
} from "@habits/contracts";
import { addDays, localDateAt, OVERDUE_DAYS } from "@habits/core";
import { and, eq, isNull, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { fromHabitRow, toHabitRow } from "../db/records.ts";
import { archivedTaskReuses, completions, habits } from "../db/schema.ts";
import { readDesktopOrganization } from "./desktop-organization.ts";

// Check the same effective category when listing and when inserting. Another
// session can reclassify the source without changing its sync sequence.
const IS_TASK_SQL = `(COALESCE(
	(SELECT json_extract(classifications, '$."' || habits.id || '"') = 'task'
	 FROM desktop_organization WHERE user_id = habits.user_id),
	json_extract(schedule, '$.type') IN ('once', 'deadline')
) OR EXISTS (
	SELECT 1 FROM desktop_organization AS organization,
		json_each(organization.merges) AS merge
	WHERE organization.user_id = habits.user_id
		AND json_extract(merge.value, '$.primaryId') = habits.id
)) AND NOT EXISTS (
	SELECT 1 FROM desktop_organization AS organization,
		json_each(organization.merges) AS merge,
		json_each(merge.value, '$.sourceIds') AS source,
		habits AS primary_habit
	WHERE organization.user_id = habits.user_id AND source.value = habits.id
		AND primary_habit.id = json_extract(merge.value, '$.primaryId')
		AND primary_habit.user_id = habits.user_id AND primary_habit.deleted_at IS NULL
)`;

function reusableTaskDate(habit: Habit, timeZone: string): CalendarDate {
	if (isSupportedSchedule(habit.schedule)) {
		if (habit.schedule.type === "once") return habit.schedule.date;
		if (habit.schedule.type === "deadline") return habit.schedule.due_date;
	}
	return habit.archived_at !== null
		? localDateAt(habit.archived_at, timeZone)
		: habit.start_date;
}

export async function listArchivedTasks(
	db: Db,
	userId: string,
	today: CalendarDate,
	timeZone: string
) {
	const deadlineCutoff = addDays(today, -OVERDUE_DAYS);
	const rows = await db
		.select()
		.from(habits)
		.where(
			and(
				eq(habits.user_id, userId),
				isNull(habits.deleted_at),
				sql`(
					${habits.archived_at} IS NOT NULL
					OR (
						json_extract(${habits.schedule}, '$.type') = 'once'
						AND (
							json_extract(${habits.schedule}, '$.date') < ${today}
							OR (
								json_extract(${habits.schedule}, '$.date') = ${today}
								AND EXISTS (
									SELECT 1 FROM completions AS c
									WHERE c.user_id = ${habits.user_id}
										AND c.habit_id = ${habits.id}
										AND c.deleted_at IS NULL
										AND c.date = ${today}
								)
							)
						)
					)
					OR (
						json_extract(${habits.schedule}, '$.type') = 'deadline'
						AND (
							json_extract(${habits.schedule}, '$.due_date') < ${deadlineCutoff}
							OR EXISTS (
								SELECT 1 FROM completions AS c
								WHERE c.user_id = ${habits.user_id}
									AND c.habit_id = ${habits.id}
									AND c.deleted_at IS NULL
									AND c.date <= ${today}
							)
						)
					)
				)`,
				sql.raw(IS_TASK_SQL)
			)
		);
	return rows
		.map((row) => ({
			habit: fromHabitRow(row),
			version: row.server_seq,
		}))
		.sort(
			(a, b) =>
				reusableTaskDate(b.habit, timeZone).localeCompare(
					reusableTaskDate(a.habit, timeZone)
				) ||
				(b.habit.archived_at ?? b.habit.updated_at) -
					(a.habit.archived_at ?? a.habit.updated_at) ||
				a.habit.id.localeCompare(b.habit.id)
		);
}

export function archivedTaskReuse(db: Db, userId: string, id: string) {
	return db.query.archivedTaskReuses.findFirst({
		where: and(
			eq(archivedTaskReuses.user_id, userId),
			eq(archivedTaskReuses.habit_id, id)
		),
	});
}

export type TaskReuseMergePlan =
	| {
			kind: "ready";
			orgVersion: number;
			nextMerges: DesktopTaskMerge[];
			startDateForNewHabit: CalendarDate;
	  }
	| { kind: "not_found" }
	| { kind: "conflict" }
	| { kind: "completed_today"; minDate: CalendarDate };

/**
 * Plans the task-merge update for reusing `sourceId` under `newHabitId` so the
 * source (and any prior chain merged under it) remains unified with the new
 * scheduled occurrence.
 */
export async function planTaskReuseMerge(
	db: Db,
	userId: string,
	sourceId: string,
	newHabitId: string,
	schedule: Schedule,
	today: CalendarDate
): Promise<TaskReuseMergePlan> {
	const organization = await readDesktopOrganization(db, userId);
	if (organization.merges.some((merge) => merge.sourceIds.includes(sourceId))) {
		return { kind: "conflict" };
	}
	const existingMerge = organization.merges.find(
		(merge) => merge.primaryId === sourceId
	);
	const absorbedIds = [
		...new Set([...(existingMerge?.sourceIds ?? []), sourceId]),
	];
	const serialized = JSON.stringify(absorbedIds);
	const [habitRows, completionRows] = await db.batch([
		db
			.select()
			.from(habits)
			.where(
				and(
					eq(habits.user_id, userId),
					isNull(habits.deleted_at),
					sql`${habits.id} IN (SELECT value FROM json_each(${serialized}))`
				)
			),
		db
			.select({
				habit_id: completions.habit_id,
				date: completions.date,
			})
			.from(completions)
			.where(
				and(
					eq(completions.user_id, userId),
					isNull(completions.deleted_at),
					sql`${completions.habit_id} IN (SELECT value FROM json_each(${serialized}))`
				)
			)
			.orderBy(completions.date),
	]);
	const absorbedHabits = habitRows.map(fromHabitRow);
	const sourceHabit = absorbedHabits.find((habit) => habit.id === sourceId);
	if (!sourceHabit) return { kind: "not_found" };

	if (existingMerge) {
		const existingSourceSet = new Set(existingMerge.sourceIds);
		const unsafeRecurring = absorbedHabits.some(
			(habit) =>
				existingSourceSet.has(habit.id) &&
				habit.archived_at === null &&
				(!isSupportedSchedule(habit.schedule) ||
					(habit.schedule.type !== "once" &&
						habit.schedule.type !== "deadline"))
		);
		if (unsafeRecurring) return { kind: "conflict" };
	}

	const deadlines = new Set(
		absorbedHabits
			.filter((habit) => habit.schedule.type === "deadline")
			.map((habit) => habit.id)
	);
	const seenDeadlines = new Set<string>();
	const counted = completionRows.filter((row) => {
		if (!deadlines.has(row.habit_id)) return true;
		if (seenDeadlines.has(row.habit_id)) return false;
		seenDeadlines.add(row.habit_id);
		return true;
	});
	const earliestCompletionDate = counted[0]?.date;
	const latestCompletionDate = counted.at(-1)?.date;

	let effectiveDate = today;
	let startDateForNewHabit = schedule.type === "once" ? schedule.date : today;
	if (latestCompletionDate !== undefined && latestCompletionDate >= today) {
		const minNextDate = addDays(latestCompletionDate, 1);
		if (
			(schedule.type === "once" && schedule.date < minNextDate) ||
			(schedule.type === "deadline" && schedule.due_date < minNextDate)
		) {
			return { kind: "completed_today", minDate: minNextDate };
		}
		effectiveDate = minNextDate;
		startDateForNewHabit =
			schedule.type === "once" ? schedule.date : minNextDate;
	}

	const candidateStarts = [
		existingMerge?.startDate,
		startDateForNewHabit,
		earliestCompletionDate,
		...absorbedHabits.map((habit) => habit.start_date),
	].filter((date): date is CalendarDate => date !== undefined);
	const mergeStartDate = candidateStarts.reduce((earliest, date) =>
		date < earliest ? date : earliest
	);

	const liveAbsorbedIds = absorbedIds.filter((id) =>
		absorbedHabits.some((habit) => habit.id === id)
	);
	const nextMerge: DesktopTaskMerge = {
		id: existingMerge?.id ?? newHabitId,
		primaryId: newHabitId,
		sourceIds: liveAbsorbedIds,
		effectiveDate,
		startDate: mergeStartDate,
	};
	const nextMerges = existingMerge
		? organization.merges.map((merge) =>
				merge.id === existingMerge.id ? nextMerge : merge
			)
		: [...organization.merges, nextMerge];
	return {
		kind: "ready",
		orgVersion: organization.version,
		nextMerges,
		startDateForNewHabit,
	};
}

export async function reuseArchivedTask(
	db: Db,
	userId: string,
	habit: Habit,
	sourceId: string,
	sourceVersion: number,
	fingerprint: string,
	today: CalendarDate,
	orgVersion: number,
	nextMerges: DesktopTaskMerge[]
) {
	const row = toHabitRow(userId, habit);
	const deadlineCutoff = addDays(today, -OVERDUE_DAYS);
	// D1 batches run in a transaction. The receipt and organization merge are
	// written only if this batch inserted a task, and source/version checks are
	// re-evaluated in the same transaction.
	const d1 = db.$client;
	const [insert, , , receipts, sources] = await d1.batch<{
		fingerprint: string;
	}>([
		d1
			.prepare(
				`
			INSERT INTO habits
				(id, user_id, name, description, schedule, start_date, sort_key, created_at, updated_at)
			SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9
			FROM habits
			WHERE id = ?10 AND user_id = ?2 AND server_seq = ?11
				AND deleted_at IS NULL
				AND COALESCE((SELECT version FROM desktop_organization WHERE user_id = ?2), 0) = ?14
				AND (
					archived_at IS NOT NULL
					OR (
						json_extract(schedule, '$.type') = 'once'
						AND (
							json_extract(schedule, '$.date') < ?12
							OR (
								json_extract(schedule, '$.date') = ?12
								AND EXISTS (
									SELECT 1 FROM completions AS c
									WHERE c.user_id = ?2
										AND c.habit_id = habits.id
										AND c.deleted_at IS NULL
										AND c.date = ?12
								)
							)
						)
					)
					OR (
						json_extract(schedule, '$.type') = 'deadline'
						AND (
							json_extract(schedule, '$.due_date') < ?13
							OR EXISTS (
								SELECT 1 FROM completions AS c
								WHERE c.user_id = ?2
									AND c.habit_id = habits.id
									AND c.deleted_at IS NULL
									AND c.date <= ?12
							)
						)
					)
				)
				AND ${IS_TASK_SQL}
				AND NOT EXISTS (
					SELECT 1 FROM archived_task_reuses WHERE user_id = ?2 AND habit_id = ?1
				)
			ON CONFLICT(id) DO NOTHING
		`
			)
			.bind(
				row.id,
				userId,
				row.name,
				row.description ?? "",
				JSON.stringify(row.schedule),
				row.start_date,
				row.sort_key ?? "",
				row.created_at,
				row.updated_at,
				sourceId,
				sourceVersion,
				today,
				deadlineCutoff,
				orgVersion
			),
		d1
			.prepare(
				`
			INSERT INTO archived_task_reuses (user_id, habit_id, source_id, fingerprint, created_at)
			SELECT ?, ?, ?, ?, ?
			WHERE changes() = 1
		`
			)
			.bind(userId, row.id, sourceId, fingerprint, row.created_at),
		d1
			.prepare(
				`
			INSERT INTO desktop_organization (user_id, version, classifications, groups, merges)
			SELECT ?1, ?2, '{}', '[]', ?3
			WHERE changes() = 1
				AND COALESCE((SELECT version FROM desktop_organization WHERE user_id = ?1), 0) = ?4
			ON CONFLICT(user_id) DO UPDATE SET
				version = excluded.version,
				merges = excluded.merges
		`
			)
			.bind(userId, orgVersion + 1, JSON.stringify(nextMerges), orgVersion),
		d1
			.prepare(
				"SELECT fingerprint FROM archived_task_reuses WHERE user_id = ? AND habit_id = ?"
			)
			.bind(userId, row.id),
		d1
			.prepare(
				"SELECT id FROM habits WHERE user_id = ? AND id = ? AND deleted_at IS NULL"
			)
			.bind(userId, sourceId),
	]);
	return {
		created: (insert?.meta.changes ?? 0) > 0,
		receipt: receipts?.results[0],
		sourceExists: Boolean(sources?.results.length),
	};
}
