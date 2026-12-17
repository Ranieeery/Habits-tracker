import { GoalHistory } from "@habits/contracts";
import { and, eq, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { goalStates } from "../db/schema.ts";

/** The same snapshot determines the guards on every mutation in the batch. */
export async function goalAccess(db: Db, userId: string, habitId?: string) {
	const rows = await db
		.select({
			id: goalStates.habit_id,
			history: goalStates.history,
			seq: goalStates.server_seq,
		})
		.from(goalStates)
		.where(
			and(
				eq(goalStates.user_id, userId),
				habitId === undefined ? undefined : eq(goalStates.habit_id, habitId)
			)
		);
	const histories = new Map<string, GoalHistory>();
	let seq = 0;
	for (const row of rows) {
		seq = Math.max(seq, row.seq);
		const history = GoalHistory.parse(row.history);
		if (history.some((v) => v.goal.type !== "binary"))
			histories.set(row.id, history);
	}
	return { histories, seq };
}

export function goalSnapshotMatches(
	userId: string,
	seq: number,
	habitId?: string
) {
	return sql`(SELECT coalesce(max(server_seq),0) FROM goal_states WHERE user_id = ${userId} ${habitId === undefined ? sql`` : sql`AND habit_id = ${habitId}`}) = ${seq}`;
}
