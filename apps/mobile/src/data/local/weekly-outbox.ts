import {
	WeeklyMutation,
	WeeklyGoal,
	ApiErrorBody,
	WeeklyRoutine,
	type WeeklyPullResponse,
} from "@habits/contracts";
import type { SqlDatabase, SqlExecutor } from "./sql.ts";
import { cursorIn, writeWeeklyPage } from "./weekly-mirror.ts";

export interface WeeklyOutboxEntry {
	seq: number;
	revision: number | null;
	mutation: WeeklyMutation;
	originalGoal: WeeklyGoal | null;
	originalName: string | null;
	state: "pending" | "applied" | "failed";
	error: ApiErrorBody | null;
}
export function createWeeklyOutbox(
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
		async readWeeklyRoutine(
			user: string,
			id: string
		): Promise<WeeklyRoutine | null> {
			return (await db()).transaction(async (tx) => {
				if (!user || (await owner(tx)) !== user) return null;
				const cursor = await cursorIn(tx, user);
				if (!cursor || cursor.has_more) return null;
				const row = await tx.first<{ payload: string }>(
					"SELECT payload FROM weekly_routines WHERE user_id=? AND habit_id=? AND deleted_at IS NULL",
					[user, id]
				);
				return row ? WeeklyRoutine.parse(JSON.parse(row.payload)) : null;
			});
		},
		setWeeklyUnavailable(user: string) {
			return change(user, (tx) =>
				tx.run("DELETE FROM meta WHERE key='weekly_version'")
			);
		},
		commitWeeklyPull(
			user: string,
			expectedCursor: string | null,
			pages: WeeklyPullResponse[]
		) {
			return change(user, async (tx) => {
				if (!pages.length || pages.at(-1)?.has_more)
					throw new Error("Incomplete weekly snapshot");
				let cursor = expectedCursor;
				for (const page of pages) {
					if (!(await writeWeeklyPage(tx, user, page, cursor)))
						throw new Error("Stale weekly page");
					cursor = page.cursor;
				}
				await tx.run(
					"INSERT OR REPLACE INTO meta(key,value) VALUES('weekly_version','1')"
				);
				// Some accepted operations (metadata or a repeated same-day mark) have no
				// ledger entry. Each receipt identifies the routine revision that includes it.
				await tx.run(
					`DELETE FROM weekly_outbox WHERE user_id=? AND state='applied' AND EXISTS(
SELECT 1 FROM weekly_routines r WHERE r.user_id=weekly_outbox.user_id AND r.habit_id=weekly_outbox.habit_id AND r.revision>=weekly_outbox.revision)`,
					[user]
				);
			});
		},
		async readWeeklyOutbox(user: string) {
			return readWeeklyOutboxIn(await db(), user);
		},
		enqueueWeekly(
			user: string,
			input: WeeklyMutation,
			goal?: WeeklyGoal,
			name?: string,
			expectedCursor?: string
		) {
			const m = WeeklyMutation.parse(input);
			return change(user, async (tx) => {
				const cursor = await requireSnapshot(tx, user);
				if (expectedCursor !== undefined && cursor !== expectedCursor)
					throw new Error("Stale weekly snapshot");
				await tx.run(
					"INSERT INTO weekly_outbox(user_id,mutation_id,habit_id,payload,original_goal,habit_name) VALUES(?,?,?,?,?,?)",
					[
						user,
						m.mutation_id,
						m.habit_id,
						JSON.stringify(m),
						goal ? JSON.stringify(WeeklyGoal.parse(goal)) : null,
						name ?? null,
					]
				);
			});
		},
		settleWeekly(
			user: string,
			id: string,
			error: ApiErrorBody | null,
			revision?: number
		) {
			if (
				!error &&
				(!Number.isSafeInteger(revision) || !revision || revision < 1)
			)
				throw new Error("Missing receipt revision");
			return change(user, (tx) =>
				tx.run(
					"UPDATE weekly_outbox SET state=?,revision=?,error=? WHERE user_id=? AND mutation_id=? AND state='pending'",
					[
						error ? "failed" : "applied",
						error ? null : revision!,
						error ? JSON.stringify(ApiErrorBody.parse(error)) : null,
						user,
						id,
					]
				)
			);
		},
		resolveWeekly(
			user: string,
			id: string,
			replacement?: WeeklyMutation,
			expectedCursor?: string
		) {
			return change(user, async (tx) => {
				const old = await tx.first<{ payload: string }>(
					"SELECT payload FROM weekly_outbox WHERE user_id=? AND mutation_id=? AND state='failed'",
					[user, id]
				);
				if (!old) throw new Error("Already resolved");
				if (!replacement)
					return tx.run(
						"DELETE FROM weekly_outbox WHERE user_id=? AND mutation_id=?",
						[user, id]
					);
				const cursor = await requireSnapshot(tx, user);
				const previous = WeeklyMutation.parse(JSON.parse(old.payload));
				const next = WeeklyMutation.parse(replacement);
				if (
					!expectedCursor ||
					cursor !== expectedCursor ||
					next.mutation_id === id ||
					!sameIntent(previous, next)
				)
					throw new Error("Stale correction");
				// Preserve position relative to later offline writes.
				await tx.run(
					"UPDATE weekly_outbox SET state='pending',error=NULL,mutation_id=?,payload=? WHERE user_id=? AND mutation_id=?",
					[next.mutation_id, JSON.stringify(next), user, id]
				);
			});
		},
	};
}

async function requireSnapshot(tx: SqlExecutor, user: string) {
	const cursor = await cursorIn(tx, user);
	if (
		!cursor ||
		cursor.has_more ||
		!(await tx.first(
			"SELECT 1 FROM meta WHERE key='weekly_version' AND value='1'"
		))
	)
		throw new Error("Weekly API unavailable");
	return cursor.cursor;
}
function sameIntent(a: WeeklyMutation, b: WeeklyMutation) {
	if (
		!("week_start" in a && "week_start" in b) ||
		a.week_start !== b.week_start ||
		a.habit_id !== b.habit_id ||
		a.goal_version_id !== b.goal_version_id
	)
		return false;
	switch (a.type) {
		case "weekly.mark":
			return b.type === a.type && a.date === b.date && a.marked === b.marked;
		case "weekly.excuse":
			return b.type === a.type && a.excused === b.excused;
		case "weekly.correct":
			return b.type === a.type && a.date === b.date && a.total === b.total;
		default:
			return false;
	}
}

export async function readWeeklyOutboxIn(
	tx: SqlExecutor,
	user: string
): Promise<WeeklyOutboxEntry[]> {
	const rows = await tx.all<{
		seq: number;
		revision: number | null;
		payload: string;
		original_goal: string | null;
		habit_name: string | null;
		state: WeeklyOutboxEntry["state"];
		error: string | null;
	}>(
		"SELECT seq,revision,payload,state,error,original_goal,habit_name FROM weekly_outbox WHERE user_id=? ORDER BY seq",
		[user]
	);
	return rows.map((row) => ({
		seq: row.seq,
		revision: row.revision,
		originalGoal: row.original_goal
			? WeeklyGoal.parse(JSON.parse(row.original_goal))
			: null,
		originalName: row.habit_name,
		mutation: WeeklyMutation.parse(JSON.parse(row.payload)),
		state: row.state,
		error: row.error ? ApiErrorBody.parse(JSON.parse(row.error)) : null,
	}));
}
