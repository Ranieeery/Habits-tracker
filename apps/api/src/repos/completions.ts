import type { CalendarDate, Completion } from "@habits/contracts";
import { addDays, applyCompletionSet } from "@habits/core";
import { and, asc, eq, gte, inArray, isNull, lte, or, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { fromCompletionRow, toCompletionRow } from "../db/records.ts";
import { completions, habitReschedules, habits } from "../db/schema.ts";

async function findCompletion(
	db: Db,
	userId: string,
	habitId: string,
	date: CalendarDate
): Promise<Completion | null> {
	const row = await db.query.completions.findFirst({
		where: and(
			eq(completions.user_id, userId),
			eq(completions.habit_id, habitId),
			eq(completions.date, date)
		),
	});
	return row ? fromCompletionRow(row) : null;
}

export interface SetCompletionInput {
	habitId: string;
	date: CalendarDate;
	completed: boolean;
	/** Id for a new row; an existing `(habit_id, date)` row keeps its own. */
	id: string;
}

/**
 * Marks the habit done or undone on the date (rules in `applyCompletionSet`,
 * shared with sync). Idempotent: setting the current state changes nothing.
 * Undoing writes a tombstone (`deleted_at`) instead of deleting, creating one
 * if no row exists, so the change can sync. The caller must have checked that
 * the habit belongs to the user. Returns null when the new id is already
 * taken by another record.
 */
export async function setCompletion(
	db: Db,
	userId: string,
	{ habitId, date, completed, id }: SetCompletionInput,
	now: number
): Promise<Completion | null> {
	const input = { id, habit_id: habitId, date, completed };
	let current = await findCompletion(db, userId, habitId, date);
	if (!current) {
		const { completion } = applyCompletionSet(null, input, now);
		const [inserted] = await db
			.insert(completions)
			.values(toCompletionRow(userId, completion))
			.onConflictDoNothing()
			.returning();
		if (inserted) return fromCompletionRow(inserted);
		// Either a concurrent request created the row, or `id` is taken.
		current = await findCompletion(db, userId, habitId, date);
		if (!current) return null;
	}

	const result = applyCompletionSet(current, input, now);
	if (!result.changed) return current;
	const [row] = await db
		.update(completions)
		.set(toCompletionRow(userId, result.completion))
		.where(and(eq(completions.user_id, userId), eq(completions.id, current.id)))
		.returning();
	return fromCompletionRow(row!);
}

/** First live completion for every live single-date or deadline task in one query. */
export async function listTaskFirsts(
	db: Db,
	userId: string
): Promise<{ habit_id: string; date: CalendarDate }[]> {
	return db
		.select({
			habit_id: completions.habit_id,
			date: sql<CalendarDate>`min(${completions.date})`,
		})
		.from(completions)
		.innerJoin(habits, eq(habits.id, completions.habit_id))
		.where(
			and(
				eq(completions.user_id, userId),
				eq(habits.user_id, userId),
				isNull(completions.deleted_at),
				isNull(habits.deleted_at),
				sql`json_extract(${habits.schedule}, '$.type') IN ('deadline', 'once') AND (json_extract(${habits.schedule}, '$.type') = 'deadline' OR ${completions.date} >= json_extract(${habits.schedule}, '$.date'))`
			)
		)
		.groupBy(completions.habit_id);
}

/** Habits of the user with a live postponement (2.16.0). */
const postponedHabitIds = (db: Db, userId: string) =>
	db
		.select({ id: habitReschedules.habit_id })
		.from(habitReschedules)
		.where(
			and(
				eq(habitReschedules.user_id, userId),
				isNull(habitReschedules.deleted_at)
			)
		);

/**
 * Every live completion of the habits with a live postponement (2.16.0): one
 * from the occurrence's nominal date on fulfills it, so the index needs them.
 */
export async function listRescheduleCompletions(
	db: Db,
	userId: string
): Promise<{ habit_id: string; date: CalendarDate; deleted_at: null }[]> {
	const rows = await db
		.select({ habit_id: completions.habit_id, date: completions.date })
		.from(completions)
		.where(
			and(
				eq(completions.user_id, userId),
				isNull(completions.deleted_at),
				inArray(completions.habit_id, postponedHabitIds(db, userId))
			)
		)
		.orderBy(asc(completions.date));
	return rows.map((row) => ({ ...row, deleted_at: null }));
}

/**
 * Live (not un-checked) completions of the user between two dates, plus every
 * live completion of the user's deadline tasks (2.13.0): they count through
 * their first completion, which may be outside the range. Still one
 * statement; users without deadline tasks read the same rows as before.
 * 2.16.0: also every live completion of the habits with a live postponement
 * (one between its nominal and effective dates fulfills the occurrence).
 */
export async function listLiveCompletions(
	db: Db,
	userId: string,
	from: CalendarDate,
	to: CalendarDate,
	recurringFrom?: CalendarDate
): Promise<Pick<Completion, "habit_id" | "date" | "deleted_at">[]> {
	// Weekly completions already fit the legacy range. Read older facts only
	// for active annual/monthly schedules and only since their rollout.
	const extra = (type: "yearly" | "monthly_days", days: number) =>
		recurringFrom
			? and(
					gte(completions.date, recurringFrom),
					gte(completions.date, addDays(to, -days - 1)),
					lte(completions.date, from),
					inArray(
						completions.habit_id,
						db
							.select({ id: habits.id })
							.from(habits)
							.where(
								and(
									eq(habits.user_id, userId),
									isNull(habits.deleted_at),
									isNull(habits.archived_at),
									sql`json_extract(${habits.schedule}, '$.type') = ${type}`
								)
							)
					)
				)
			: undefined;
	return db
		.select({
			habit_id: completions.habit_id,
			date: completions.date,
			deleted_at: completions.deleted_at,
		})
		.from(completions)
		.where(
			and(
				eq(completions.user_id, userId),
				isNull(completions.deleted_at),
				or(
					and(gte(completions.date, from), lte(completions.date, to)),
					extra("yearly", 366),
					extra("monthly_days", 31),
					inArray(
						completions.habit_id,
						db
							.select({ id: habits.id })
							.from(habits)
							.where(
								and(
									eq(habits.user_id, userId),
									sql`json_extract(${habits.schedule}, '$.type') = 'deadline'`
								)
							)
					),
					inArray(completions.habit_id, postponedHabitIds(db, userId))
				)
			)
		)
		.orderBy(asc(completions.date));
}
