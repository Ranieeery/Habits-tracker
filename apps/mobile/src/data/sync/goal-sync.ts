import type { GoalPullResponse } from "@habits/contracts";
import type { LocalStore } from "../local/store.ts";
import type { GoalCommit } from "../local/goal-outbox.ts";
import { classifyFailure, type SyncTransport } from "./transport.ts";

export async function negotiateGoals(
	store: LocalStore,
	transport: SyncTransport,
	user: string,
	limit: number
) {
	const cursor = await store.getGoalCursor(user);
	if (!transport.goals) return null;
	try {
		const first = await transport.goals.pull(cursor?.cursor ?? null, limit);
		return {
			first,
			cursor: cursor?.cursor ?? null,
			transport: transport.goals,
		};
	} catch (error) {
		const f = classifyFailure(error);
		// A pre-extension server can still sync binary changes. Never replace
		// an existing quantitative mirror with a legacy snapshot after rollback.
		if (
			f.kind === "rejected" &&
			f.status === 404 &&
			(!cursor || !(await store.goalHabitIds(user)).length)
		)
			return null;
		throw error;
	}
}
export type GoalSession = NonNullable<
	Awaited<ReturnType<typeof negotiateGoals>>
>;

export async function pushGoals(
	store: LocalStore,
	user: string,
	session: GoalSession
) {
	const entries = await store.readGoalOutbox(user);
	const blocked = new Set<string>();
	const general = await store.readOutbox();
	for (const { mutation: m, state } of general) {
		if (
			state !== "applied" &&
			(m.type === "habit.create" || m.type === "lifecycle.create")
		)
			blocked.add(m.id);
	}
	let changed = false;
	for (const { state, mutation } of entries) {
		if (state === "failed") blocked.add(mutation.habit_id);
		if (state !== "pending" || blocked.has(mutation.habit_id)) continue;
		if ((await store.getMeta("user_id")) !== user)
			throw new Error("Account changed");
		try {
			const receipt = await session.transport.push(mutation);
			if (receipt.mutation_id !== mutation.mutation_id)
				throw new Error("Unexpected goal receipt");
			await store.settleGoal(user, mutation.mutation_id, null);
		} catch (error) {
			const failure = classifyFailure(error);
			if (failure.kind !== "rejected") throw error;
			const details = failure.error.details;
			if (
				details &&
				typeof details === "object" &&
				"reason" in details &&
				details.reason === "retry"
			)
				throw error;
			// A missing endpoint is not proof a habit disappeared.
			if (failure.status === 404 && failure.error.message !== "Habit not found")
				throw error;
			await store.settleGoal(user, mutation.mutation_id, failure.error);
			blocked.add(mutation.habit_id);
		}
		changed = true;
	}
	return changed;
}

export async function collectGoals(
	store: LocalStore,
	user: string,
	session: GoalSession,
	reset: boolean,
	seq: number | undefined,
	limit: number
): Promise<GoalCommit | null> {
	const appliedIds = (await store.readGoalOutbox(user))
		.filter((e) => e.state === "applied")
		.map((e) => e.mutation.mutation_id);
	let cursor = reset ? null : session.cursor;
	const pages: GoalPullResponse[] = [];
	const seen = new Set<string>();
	let restarted = false;
	for (;;) {
		const page =
			!appliedIds.length &&
			pages.length === 0 &&
			cursor === session.cursor &&
			session.first.facts_seq === seq
				? session.first
				: await session.transport.pull(cursor, limit);
		if (page.reset) {
			if (restarted) throw new Error("Repeated goal reset");
			restarted = true;
			pages.length = 0;
			seen.clear();
		}
		pages.push(page);
		if (!page.has_more) {
			if (seq === undefined || page.facts_seq !== seq) return null;
			break;
		}
		if (seen.has(page.cursor) || cursor === page.cursor)
			throw new Error("Goal cursor stalled");
		seen.add(page.cursor);
		cursor = page.cursor;
	}
	return { expectedCursor: session.cursor, pages, appliedIds };
}
