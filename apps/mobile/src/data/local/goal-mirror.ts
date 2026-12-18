import {
	GoalHistory,
	GoalProgressEntry,
	GoalPullResponse,
} from "@habits/contracts";
import type { SqlDatabase, SqlExecutor } from "./sql.ts";

type GoalCursor = Pick<GoalPullResponse, "cursor" | "facts_seq" | "has_more">;
interface StoredGoals {
	history: GoalHistory;
	revision: number;
	entries: GoalProgressEntry[];
}
export interface GoalMirror {
	goalHabitIds(userId: string): Promise<string[]>;
	getGoalCursor(userId: string): Promise<GoalCursor | null>;
	readGoals(
		userId: string,
		habitId: string,
		origin?: string
	): Promise<StoredGoals | null>;
	/** False when the response belongs to a previous account or cursor. */
	applyGoalPullPage(
		userId: string,
		page: GoalPullResponse,
		expectedCursor: string | null
	): Promise<boolean>;
}

export async function clearGoalMirror(tx: SqlExecutor) {
	await tx.run("DELETE FROM goal_states");
	await tx.run("DELETE FROM goal_entries");
	await tx.run("DELETE FROM goal_sync");
}

export async function cursorIn(
	tx: SqlExecutor,
	userId: string
): Promise<GoalCursor | null> {
	const row = await tx.first<{
		cursor: string;
		facts_seq: number;
		has_more: number;
	}>("SELECT cursor, facts_seq, has_more FROM goal_sync WHERE user_id = ?", [
		userId,
	]);
	return row && { ...row, has_more: row.has_more === 1 };
}

export function createGoalMirror(
	db: () => Promise<SqlDatabase>,
	currentUserIdIn: (tx: SqlExecutor) => Promise<string>
): GoalMirror {
	return {
		async goalHabitIds(userId) {
			return (
				await (
					await db()
				).all<{ habit_id: string }>(
					"SELECT habit_id FROM goal_states WHERE user_id=?",
					[userId]
				)
			).map((r) => r.habit_id);
		},
		async getGoalCursor(userId) {
			return (await db()).transaction(async (tx) => {
				if (!userId || (await currentUserIdIn(tx)) !== userId) return null;
				return cursorIn(tx, userId);
			});
		},
		async readGoals(userId, habitId, origin) {
			return (await db()).transaction(async (tx) => {
				if (!userId || (await currentUserIdIn(tx)) !== userId) return null;
				const state = await tx.first<{ history: string; revision: number }>(
					"SELECT history, revision FROM goal_states WHERE user_id = ? AND habit_id = ?",
					[userId, habitId]
				);
				if (!state) return null;
				const rows = await tx.all<{ payload: string }>(
					"SELECT payload FROM goal_entries WHERE user_id = ? AND habit_id = ?" +
						(origin
							? " AND json_extract(payload,'$.mutation.origin_date')=?"
							: "") +
						" ORDER BY seq",
					origin ? [userId, habitId, origin] : [userId, habitId]
				);
				return {
					history: GoalHistory.parse(JSON.parse(state.history)),
					revision: state.revision,
					entries: rows.map((row) =>
						GoalProgressEntry.parse(JSON.parse(row.payload))
					),
				};
			});
		},
		async applyGoalPullPage(userId, input, expectedCursor) {
			return (await db()).transaction(async (tx) => {
				if (!userId || (await currentUserIdIn(tx)) !== userId) return false;
				return writeGoalPage(tx, userId, input, expectedCursor);
			});
		},
	};
}

export async function writeGoalPage(
	tx: SqlExecutor,
	userId: string,
	input: GoalPullResponse,
	expectedCursor: string | null
) {
	const current = await cursorIn(tx, userId);
	if ((current?.cursor ?? null) !== expectedCursor) return false;
	const page = GoalPullResponse.parse(input);
	if (page.reset) await clearGoalMirror(tx);
	else if (current && current.facts_seq > page.facts_seq) return false;
	for (const state of page.states) {
		await tx.run(
			`INSERT INTO goal_states(user_id,habit_id,revision,history) VALUES(?,?,?,?)
						 ON CONFLICT(user_id,habit_id) DO UPDATE SET revision=excluded.revision, history=excluded.history
						 WHERE excluded.revision > goal_states.revision`,
			[userId, state.habit_id, state.revision, JSON.stringify(state.history)]
		);
	}
	// The server's accepted ledger is immutable. A replay keeps its original position.
	for (const entry of page.entries) {
		await tx.run(
			`INSERT INTO goal_entries(user_id,habit_id,mutation_id,payload) VALUES(?,?,?,?)
						 ON CONFLICT(user_id,mutation_id) DO NOTHING`,
			[
				userId,
				entry.mutation.habit_id,
				entry.mutation.mutation_id,
				JSON.stringify(entry),
			]
		);
	}
	await tx.run(
		"INSERT OR REPLACE INTO goal_sync(user_id,cursor,facts_seq,has_more) VALUES(?,?,?,?)",
		[userId, page.cursor, page.facts_seq, page.has_more ? 1 : 0]
	);
	return true;
}
