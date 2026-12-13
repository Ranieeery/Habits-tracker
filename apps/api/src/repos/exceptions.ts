import type { CalendarDate, ExceptionChange, Habit } from "@habits/contracts";
import { changeException, rescheduleIndex, writeWindow } from "@habits/core";
import { and, eq, isNull, notExists } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { fromHabitRow } from "../db/records.ts";
import { habits, completions } from "../db/schema.ts";
import { checkHabitMergeWriteConflict } from "./desktop-organization.ts";
import { changedHabitFields } from "./habits.ts";
import { loadSyncRecords } from "./sync.ts";

/** Read the live dates, moves and habit together, then reject stale writes. */
export async function setException(
	db: Db,
	userId: string,
	habitId: string,
	change: ExceptionChange,
	{
		today,
		timeZone,
		now,
	}: { today: CalendarDate; timeZone: string; now: number }
): Promise<Habit | "conflict" | null> {
	const records = await loadSyncRecords(
		db,
		userId,
		[habitId],
		writeWindow(today),
		[habitId]
	);
	const current = records.habits[0];
	if (!current || current.deleted_at !== null) return null;
	if (await checkHabitMergeWriteConflict(db, userId, current, change.date))
		return "conflict";
	const live = records.completions.filter((row) => row.deleted_at === null);
	const updated = changeException(
		current,
		change,
		today,
		{ timeZone, reschedules: rescheduleIndex(records.reschedules, live) },
		live.map((row) => row.date),
		now
	);
	if (!updated) return "conflict";
	const [row] = await db
		.update(habits)
		.set(changedHabitFields(userId, updated, { exceptions: true }))
		.where(
			and(
				eq(habits.user_id, userId),
				eq(habits.id, habitId),
				eq(habits.server_seq, records.habitVersions.get(habitId)!),
				change.exception
					? notExists(
							db
								.select({ id: completions.id })
								.from(completions)
								.where(
									and(
										eq(completions.user_id, userId),
										eq(completions.habit_id, habitId),
										eq(completions.date, change.date),
										isNull(completions.deleted_at)
									)
								)
						)
					: undefined
			)
		)
		.returning();
	return row ? fromHabitRow(row) : "conflict";
}
