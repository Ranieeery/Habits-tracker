import {
	GoalMutation,
	QuantitativeGoal,
	ApiErrorBody,
	type GoalPullResponse,
} from "@habits/contracts";
import type { SqlDatabase, SqlExecutor } from "./sql.ts";
import { cursorIn, writeGoalPage } from "./goal-mirror.ts";

export interface GoalOutboxEntry {
	seq: number;
	mutation: GoalMutation;
	originalGoal: QuantitativeGoal | null;
	originalName: string | null;
	state: "pending" | "applied" | "failed";
	error: ApiErrorBody | null;
}
export interface GoalCommit {
	expectedCursor: string | null;
	pages: GoalPullResponse[];
	appliedIds: string[];
}
export async function commitGoals(
	tx: SqlExecutor,
	userId: string,
	batch: GoalCommit,
	seq: number | undefined,
	reset: boolean
) {
	let cursor = (await cursorIn(tx, userId))?.cursor ?? null;
	if (cursor !== batch.expectedCursor) throw new Error("Goal cursor changed");
	const last = batch.pages.at(-1);
	if (!last || last.has_more || last.facts_seq !== seq)
		throw new Error("Incomplete goal snapshot");
	for (const page of batch.pages) {
		if (
			!(await writeGoalPage(
				tx,
				userId,
				reset ? { ...page, reset: true } : page,
				cursor
			))
		)
			throw new Error("Stale goal page");
		cursor = page.cursor;
		reset = false;
	}
	for (const id of batch.appliedIds) {
		// An acknowledgement alone cannot retire optimistic progress.
		const acknowledged = await tx.first<{ payload: string }>(
			"SELECT payload FROM goal_outbox WHERE user_id=? AND mutation_id=? AND state='applied'",
			[userId, id]
		);
		if (!acknowledged) throw new Error("Missing acknowledgement");
		const m = GoalMutation.parse(JSON.parse(acknowledged.payload));
		const reflected =
			m.type === "goal.set"
				? await tx.first(
						"SELECT 1 FROM goal_states WHERE user_id=? AND habit_id=?",
						[userId, m.habit_id]
					)
				: await tx.first(
						"SELECT 1 FROM goal_entries WHERE user_id=? AND mutation_id=?",
						[userId, id]
					);
		if (!reflected) throw new Error("Goal operation not yet reflected");
		await tx.run(
			"DELETE FROM goal_outbox WHERE user_id=? AND mutation_id=? AND state='applied'",
			[userId, id]
		);
	}
}

export function createGoalOutbox(
	db: () => Promise<SqlDatabase>,
	owner: (tx: SqlExecutor) => Promise<string>
) {
	async function change(
		user: string,
		task: (tx: SqlExecutor) => Promise<void>
	) {
		return (await db()).transaction(async (tx) => {
			if (!user || (await owner(tx)) !== user)
				throw new Error("Account changed");
			await task(tx);
		});
	}
	return {
		async readGoalOutbox(user: string) {
			return readGoalOutboxIn(await db(), user);
		},
		enqueueGoal(
			user: string,
			input: GoalMutation,
			goal?: QuantitativeGoal,
			name?: string
		) {
			const m = GoalMutation.parse(input);
			return change(user, async (tx) => {
				await tx.run(
					"INSERT INTO goal_outbox(user_id,mutation_id,payload,original_goal,habit_name) VALUES(?,?,?,?,?)",
					[
						user,
						m.mutation_id,
						JSON.stringify(m),
						goal ? JSON.stringify(goal) : null,
						name ?? null,
					]
				);
			});
		},
		settleGoal(user: string, id: string, error: ApiErrorBody | null) {
			return change(user, (tx) =>
				tx.run(
					"UPDATE goal_outbox SET state=?,error=? WHERE user_id=? AND mutation_id=? AND state='pending'",
					[
						error ? "failed" : "applied",
						error ? JSON.stringify(error) : null,
						user,
						id,
					]
				)
			);
		},
		resolveGoal(
			user: string,
			id: string,
			replacement?: GoalMutation,
			expectedCursor?: string
		) {
			return change(user, async (tx) => {
				const old = await tx.first<{ payload: string }>(
					"SELECT payload FROM goal_outbox WHERE user_id=? AND mutation_id=? AND state='failed'",
					[user, id]
				);
				if (!old) throw new Error("Already resolved");
				if (!replacement)
					return tx.run(
						"DELETE FROM goal_outbox WHERE user_id=? AND mutation_id=?",
						[user, id]
					);
				const previous = GoalMutation.parse(JSON.parse(old.payload));
				const next = GoalMutation.parse(replacement);
				if (
					!expectedCursor ||
					(await cursorIn(tx, user))?.cursor !== expectedCursor ||
					previous.type !== "progress.correct" ||
					next.type !== previous.type ||
					next.mutation_id === id ||
					next.habit_id !== previous.habit_id ||
					next.origin_date !== previous.origin_date ||
					next.date !== previous.date ||
					next.goal_version_id !== previous.goal_version_id ||
					next.total !== previous.total
				)
					throw new Error("Stale correction");
				// Preserve position relative to later offline writes.
				await tx.run(
					"UPDATE goal_outbox SET state='pending',error=NULL,mutation_id=?,payload=? WHERE user_id=? AND mutation_id=?",
					[next.mutation_id, JSON.stringify(next), user, id]
				);
			});
		},
	};
}

export async function readGoalOutboxIn(
	tx: SqlExecutor,
	user: string
): Promise<GoalOutboxEntry[]> {
	const rows = await tx.all<{
		seq: number;
		payload: string;
		original_goal: string | null;
		habit_name: string | null;
		state: GoalOutboxEntry["state"];
		error: string | null;
	}>(
		"SELECT seq,payload,state,error,original_goal,habit_name FROM goal_outbox WHERE user_id=? ORDER BY seq",
		[user]
	);
	return rows.map((row) => ({
		seq: row.seq,
		originalGoal: row.original_goal
			? QuantitativeGoal.parse(JSON.parse(row.original_goal))
			: null,
		originalName: row.habit_name,
		mutation: GoalMutation.parse(JSON.parse(row.payload)),
		state: row.state,
		error: row.error ? ApiErrorBody.parse(JSON.parse(row.error)) : null,
	}));
}
