import type {
	Completion,
	GoalHistory,
	GoalSetMutation,
	GoalProgressEntry,
} from "@habits/contracts";
import { and, eq, gt, gte, isNotNull, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import {
	toCompletionRow,
	fromGoalStateRow,
	fromGoalMutationRow,
	fromGoalEntryRow,
	toGoalStateRow,
	toGoalEntryRow,
} from "../db/records.ts";
import {
	goalStates,
	goalEntries,
	habits,
	completions,
	syncState,
} from "../db/schema.ts";

export async function getGoalSeq(db: Db, userId: string) {
	const [row] = await db
		.select({ seq: syncState.seq })
		.from(syncState)
		.where(eq(syncState.user_id, userId));
	return row?.seq ?? 0;
}

export async function getGoalState(
	db: Db,
	userId: string,
	habitId: string
): Promise<{ history: GoalHistory; revision: number }> {
	const [row] = await db
		.select()
		.from(goalStates)
		.where(
			and(eq(goalStates.user_id, userId), eq(goalStates.habit_id, habitId))
		);
	if (!row) return { history: [], revision: 0 };
	const { history, revision } = fromGoalStateRow(row);
	return { history, revision };
}

/** A goal edit only needs to know which candidate origins are locked. */
export async function listTouchedGoalOrigins(
	db: Db,
	userId: string,
	habitId: string,
	today: string
): Promise<string[]> {
	const rows = await db
		.selectDistinct({ date: goalEntries.origin_date })
		.from(goalEntries)
		.where(
			and(
				eq(goalEntries.user_id, userId),
				eq(goalEntries.habit_id, habitId),
				isNotNull(goalEntries.delta),
				gte(goalEntries.origin_date, today)
			)
		)
		.orderBy(goalEntries.origin_date);
	return rows.map((row) => row.date);
}

export async function listGoalEntries(
	db: Db,
	userId: string,
	habitId: string,
	originDate: string
) {
	const rows = await db
		.select()
		.from(goalEntries)
		.where(
			and(
				eq(goalEntries.user_id, userId),
				eq(goalEntries.habit_id, habitId),
				isNotNull(goalEntries.delta),
				eq(goalEntries.origin_date, originDate)
			)
		)
		.orderBy(goalEntries.server_seq);
	return rows.map(fromGoalEntryRow);
}

export async function getGoalMutation(
	db: Db,
	userId: string,
	mutationId: string
) {
	const [row] = await db
		.select()
		.from(goalEntries)
		.where(
			and(
				eq(goalEntries.user_id, userId),
				eq(goalEntries.mutation_id, mutationId)
			)
		);
	return row ? fromGoalMutationRow(row) : null;
}

export interface GoalWrite {
	expectedSeq: number;
	revision: number;
	history: GoalHistory;
	change: GoalSetMutation | GoalProgressEntry;
	completions: Completion[];
}

/** The receipt wins only if the habit, schedule, moves and completions still
 * match the snapshot used by core. Each later statement is gated on this
 * attempt's fresh token, never on an id a retry might reuse. */
export async function writeGoal(db: Db, userId: string, input: GoalWrite) {
	const row = toGoalEntryRow(userId, input.change);
	const id = row.habit_id;
	const state = toGoalStateRow(userId, id, input.history, input.revision + 1);
	if (
		input.completions.length > 2 ||
		input.completions.some((c) => c.habit_id !== id)
	)
		return false;
	const accepted = sql`EXISTS(SELECT 1 FROM ${goalEntries} WHERE user_id=${userId} AND mutation_id=${row.mutation_id} AND write_token=${row.write_token})`;
	const projections = input.completions.map((c) => {
		const value = toCompletionRow(userId, c);
		return db.run(sql`
 INSERT INTO ${completions} (user_id,id,habit_id,date,completed_at,created_at,updated_at,deleted_at)
 SELECT ${userId},${value.id},${id},${value.date},${value.completed_at},${value.created_at},${value.updated_at},${value.deleted_at ?? null}
 WHERE ${accepted}
 ON CONFLICT(habit_id,date) DO UPDATE SET completed_at=excluded.completed_at,updated_at=excluded.updated_at,deleted_at=excluded.deleted_at
 WHERE completions.user_id=${userId}`);
	});
	// Drizzle's raw query wrapper does not prepare D1 batch statements.
	const queries = [
		db.all(sql`INSERT INTO ${goalEntries} (user_id,habit_id,mutation_id,origin_date,mutation,delta,write_token)
 SELECT ${userId},${id},${row.mutation_id},${row.origin_date},${JSON.stringify(row.mutation)},${row.delta},${row.write_token}
 WHERE EXISTS(SELECT 1 FROM ${habits} WHERE user_id=${userId} AND id=${id} AND deleted_at IS NULL)
 AND ${input.expectedSeq}=(SELECT seq FROM ${syncState} WHERE user_id=${userId})
 AND ${input.revision}=COALESCE((SELECT revision FROM ${goalStates} WHERE user_id=${userId} AND habit_id=${id}),0)
 ON CONFLICT(user_id,mutation_id) DO NOTHING RETURNING mutation_id`),
		db.run(sql`INSERT INTO ${goalStates} (user_id,habit_id,history,revision)
 SELECT ${userId},${id},${JSON.stringify(state.history)},${state.revision}
 WHERE ${accepted}
 ON CONFLICT(user_id,habit_id) DO UPDATE SET history=excluded.history,revision=excluded.revision`),
		...projections,
	];
	const [inserted] = await db.$client.batch(
		queries.map((query) => {
			const { sql: statement, params } = query.getQuery();
			return db.$client.prepare(statement).bind(...params);
		})
	);
	return inserted!.results.length === 1;
}

export async function readGoalChanges(
	db: Db,
	userId: string,
	after: number,
	limit: number
) {
	const [counters, states, entries] = await db.batch([
		db.select().from(syncState).where(eq(syncState.user_id, userId)),
		db
			.select()
			.from(goalStates)
			.where(
				and(eq(goalStates.user_id, userId), gt(goalStates.server_seq, after))
			)
			.orderBy(goalStates.server_seq)
			.limit(limit),
		db
			.select()
			.from(goalEntries)
			.where(
				and(
					eq(goalEntries.user_id, userId),
					gt(goalEntries.server_seq, after),
					isNotNull(goalEntries.delta)
				)
			)
			.orderBy(goalEntries.server_seq)
			.limit(limit),
	]);
	return {
		seq: counters[0]?.seq ?? 0,
		purged_seq: counters[0]?.purged_seq ?? 0,
		states: states.map(fromGoalStateRow),
		entries: entries.map((row) => ({
			entry: fromGoalEntryRow(row),
			server_seq: row.server_seq,
		})),
	};
}
