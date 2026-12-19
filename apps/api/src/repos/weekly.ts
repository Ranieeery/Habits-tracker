import { and, eq, gt, gte, lte, inArray, isNotNull, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import {
	fromWeeklyEntryRow,
	fromWeeklyReceiptRow,
	fromWeeklyRoutineRow,
	toWeeklyRows,
} from "../db/records.ts";
import {
	syncState,
	weeklyRoutines as routines,
	weeklyEntries as entries,
} from "../db/schema.ts";

export async function getWeeklyRoutine(db: Db, userId: string, id: string) {
	const [row] = await db
		.select()
		.from(routines)
		.where(and(eq(routines.user_id, userId), eq(routines.id, id)));
	return row ? fromWeeklyRoutineRow(row) : null;
}

export async function getWeeklyReceipt(
	db: Db,
	userId: string,
	mutationId: string
) {
	const [row] = await db
		.select()
		.from(entries)
		.where(
			and(eq(entries.user_id, userId), eq(entries.mutation_id, mutationId))
		);
	return row ? fromWeeklyReceiptRow(row) : null;
}

function forWeek(userId: string, id: string, start: string) {
	return and(
		eq(entries.user_id, userId),
		eq(entries.habit_id, id),
		eq(entries.week_start, start)
	);
}

function overlaps(range: { from: string; end: string }) {
	return sql`json_extract(${routines.routine}, '$.deleted_at') IS NULL AND json_extract(${routines.routine}, '$.start_date') <= ${range.end} AND coalesce(json_extract(${routines.routine}, '$.lifecycle.end_date'),'9999-12-31') >= ${range.from}`;
}

/** One snapshot shared by both notifications. Never fetch one ledger per goal. */
export async function weeklyNotificationData(
	db: Db,
	userId: string,
	start: string,
	today: string
) {
	const active = and(
		eq(routines.user_id, userId),
		overlaps({ from: today, end: today }),
		sql`json_extract(${routines.routine}, '$.archived_at') IS NULL`
	);
	// Supply habit_id to weekly_entries_week_idx without expanding IDs into D1 parameters.
	const ids = db.select({ id: routines.id }).from(routines).where(active);
	const [states, ledger] = await db.batch([
		db.select().from(routines).where(active),
		db
			.select()
			.from(entries)
			.where(
				and(
					eq(entries.user_id, userId),
					inArray(entries.habit_id, ids),
					eq(entries.week_start, start)
				)
			)
			.orderBy(entries.habit_id, entries.server_seq),
	]);
	return {
		routines: states.map(fromWeeklyRoutineRow),
		entries: ledger.map(fromWeeklyEntryRow),
	};
}

export async function weeklyTouched(
	db: Db,
	userId: string,
	id: string,
	start: string
) {
	const rows = await db
		.select({ id: entries.mutation_id })
		.from(entries)
		.where(forWeek(userId, id, start))
		.limit(1);
	return rows.length > 0;
}

export async function listWeeklyEntries(
	db: Db,
	userId: string,
	id: string,
	start: string
) {
	const rows = await db
		.select()
		.from(entries)
		.where(forWeek(userId, id, start))
		.orderBy(entries.server_seq);
	return rows.map(fromWeeklyEntryRow);
}

/** CAS on the whole routine, including metadata and every week. The first
 * statement checks the receipt too. Only its fresh random token can enable
 * the second statement. D1 rolls both back if writing the receipt fails. */
export async function writeWeekly(
	db: Db,
	userId: string,
	input: Parameters<typeof toWeeklyRows>[1]
) {
	const { state, receipt } = toWeeklyRows(userId, input);
	const unseen = sql`NOT EXISTS (SELECT 1 FROM ${entries} WHERE user_id=${userId} AND mutation_id=${receipt.mutation_id})`;
	const snapshot = JSON.stringify(state.routine);
	const cas =
		state.revision === 1
			? sql`
 INSERT INTO ${routines}(user_id,id,revision,routine,write_token)
 SELECT ${userId},${state.id},1,${snapshot},${state.write_token} WHERE ${unseen}
 ON CONFLICT(user_id,id) DO NOTHING`
			: sql`
 UPDATE ${routines} SET revision=${state.revision},routine=${snapshot},write_token=${state.write_token}
 WHERE user_id=${userId} AND id=${state.id} AND revision=${state.revision - 1} AND ${unseen}`;
	const save = sql`
 INSERT INTO ${entries}(user_id,habit_id,mutation_id,week_start,revision,mutation,delta)
 SELECT ${userId},${state.id},${receipt.mutation_id},${receipt.week_start},${receipt.revision},${JSON.stringify(receipt.mutation)},${receipt.delta}
 WHERE EXISTS(SELECT 1 FROM ${routines} WHERE user_id=${userId} AND id=${state.id} AND write_token=${state.write_token})
 RETURNING mutation_id`;
	const [, result] = await db.$client.batch(
		[cas, save].map((query) => {
			const { sql: statement, params } = db.run(query).getQuery();
			return db.$client.prepare(statement).bind(...params);
		})
	);
	return result!.results.length === 1;
}

/** Each ordered stream is bounded independently. The caller merges by
 * server_seq and advances only to the final delivered row. */
export async function readWeeklyChanges(
	db: Db,
	userId: string,
	after: number,
	limit: number,
	range?: { from: string; to: string; end: string; habit_id?: string }
) {
	const [counters, states, changes] = await db.batch([
		db.select().from(syncState).where(eq(syncState.user_id, userId)),
		db
			.select()
			.from(routines)
			.where(
				and(
					eq(routines.user_id, userId),
					gt(routines.server_seq, after),
					range?.habit_id ? eq(routines.id, range.habit_id) : undefined,
					range ? overlaps(range) : undefined
				)
			)
			.orderBy(routines.server_seq)
			.limit(limit),
		db
			.select()
			.from(entries)
			.where(
				and(
					eq(entries.user_id, userId),
					gt(entries.server_seq, after),
					isNotNull(entries.delta),
					range?.habit_id ? eq(entries.habit_id, range.habit_id) : undefined,
					range ? gte(entries.week_start, range.from) : undefined,
					range ? lte(entries.week_start, range.to) : undefined
				)
			)
			.orderBy(entries.server_seq)
			.limit(limit),
	]);
	return {
		seq: counters[0]?.seq ?? 0,
		purged_seq: counters[0]?.purged_seq ?? 0,
		routines: states.map((row) => ({
			routine: fromWeeklyRoutineRow(row),
			server_seq: row.server_seq,
		})),
		entries: changes.map((row) => ({
			entry: fromWeeklyEntryRow(row),
			server_seq: row.server_seq,
		})),
	};
}
