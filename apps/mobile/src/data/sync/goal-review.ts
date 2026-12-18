import type { GoalMutation, QuantitativeGoal } from "@habits/contracts";
import { goalVersionAt } from "@habits/core";
import type { LocalStore } from "../local/store.ts";
import type { GoalOutboxEntry } from "../local/goal-outbox.ts";

export interface GoalReview extends GoalOutboxEntry {
	user: string;
	cursor: string | null;
	habitName: string;
	goal: QuantitativeGoal | null;
	confirmed: number | null;
	revision: number;
	canConfirm: boolean;
	reason: string;
	blocked: boolean;
}

export async function goalReviews(store: LocalStore): Promise<GoalReview[]> {
	const user = await store.getMeta("user_id");
	if (!user) return [];
	const rows = await store.readGoalOutbox(user);
	if (!rows.length) return [];
	const cursor = (await store.getGoalCursor(user))?.cursor ?? null;
	const names = new Map(
		(await store.readMirror("habits")).habits.map((h) => [h.id, h.name])
	);
	const blockedIds = new Set<string>();
	const views: GoalReview[] = [];
	const cached = new Map<
		string,
		Awaited<ReturnType<LocalStore["readGoals"]>>
	>();
	for (const row of rows) {
		const m = row.mutation;
		const id = m.habit_id;
		if (!cached.has(id)) cached.set(id, await store.readGoals(user, id));
		const snapshot = cached.get(id);
		const blocked = blockedIds.has(id);
		if (row.state === "failed") blockedIds.add(id);
		let goal: QuantitativeGoal | null = row.originalGoal;
		let confirmed: number | null = null;
		let revision = 0;
		if (m.type !== "goal.set" && snapshot) {
			const version = goalVersionAt(snapshot.history, m.origin_date);
			if (version?.id === m.goal_version_id && version.goal.type !== "binary") {
				goal = version.goal;
				const entries = snapshot.entries.filter(
					(e) => e.mutation.origin_date === m.origin_date
				);
				revision = entries.length;
				confirmed = Number(
					entries.reduce(
						(n, e) => (e.mutation.date <= m.date ? n + BigInt(e.delta) : n),
						0n
					)
				);
			}
		}
		const details = row.error?.details;
		const reason =
			details && typeof details === "object" && "reason" in details
				? String(details.reason)
				: (row.error?.code ?? "");
		const canConfirm =
			!!cursor &&
			!blocked &&
			confirmed !== null &&
			m.type === "progress.correct" &&
			row.state === "failed" &&
			reason === "stale_total";
		views.push({
			...row,
			user,
			cursor,
			habitName: names.get(id) ?? row.originalName ?? "Rotina indisponível",
			goal,
			confirmed,
			revision,
			reason,
			canConfirm,
			blocked,
		});
	}
	if ((await store.getMeta("user_id")) !== user) return [];
	return views;
}

export async function resolveGoalReview(
	store: LocalStore,
	view: GoalReview,
	confirm: boolean,
	newId: () => string,
	now: number
) {
	const m = view.mutation;
	if (!confirm) return store.resolveGoal(view.user, m.mutation_id);
	if (
		!view.canConfirm ||
		m.type !== "progress.correct" ||
		!view.cursor ||
		view.confirmed === null
	)
		throw new Error("Invalid goal resolution");
	const replacement: GoalMutation = {
		...m,
		mutation_id: newId(),
		created_at: now,
		expected_total: view.confirmed,
		expected_revision: view.revision,
	};
	await store.resolveGoal(view.user, m.mutation_id, replacement, view.cursor);
}
