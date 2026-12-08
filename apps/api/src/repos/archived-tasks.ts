import {
	type CalendarDate,
	type Habit,
	isSupportedSchedule,
} from "@habits/contracts";
import { addDays, localDateAt, OVERDUE_DAYS } from "@habits/core";
import { and, eq, isNull, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { fromHabitRow, toHabitRow } from "../db/records.ts";
import { archivedTaskReuses, habits } from "../db/schema.ts";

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
						AND json_extract(${habits.schedule}, '$.date') < ${today}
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

export async function reuseArchivedTask(
	db: Db,
	userId: string,
	habit: Habit,
	sourceId: string,
	sourceVersion: number,
	fingerprint: string,
	today: CalendarDate
) {
	const row = toHabitRow(userId, habit);
	const deadlineCutoff = addDays(today, -OVERDUE_DAYS);
	// D1 batches run in a transaction. The receipt can only be written if this
	// batch inserted a task, and the source is checked in that same insert.
	const d1 = db.$client;
	const [insert, , receipts, sources] = await d1.batch<{ fingerprint: string }>(
		[
			d1
				.prepare(
					`
			INSERT INTO habits
				(id, user_id, name, description, schedule, start_date, sort_key, created_at, updated_at)
			SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9
			FROM habits
			WHERE id = ?10 AND user_id = ?2 AND server_seq = ?11
				AND deleted_at IS NULL
				AND (
					archived_at IS NOT NULL
					OR (
						json_extract(schedule, '$.type') = 'once'
						AND json_extract(schedule, '$.date') < ?12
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
					deadlineCutoff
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
					"SELECT fingerprint FROM archived_task_reuses WHERE user_id = ? AND habit_id = ?"
				)
				.bind(userId, row.id),
			d1
				.prepare(
					"SELECT id FROM habits WHERE user_id = ? AND id = ? AND deleted_at IS NULL"
				)
				.bind(userId, sourceId),
		]
	);
	return {
		created: (insert?.meta.changes ?? 0) > 0,
		receipt: receipts?.results[0],
		sourceExists: Boolean(sources?.results.length),
	};
}
