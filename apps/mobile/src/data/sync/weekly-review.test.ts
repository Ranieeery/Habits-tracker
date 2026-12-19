import { it, expect } from "vitest";
import type {
	WeeklyPullResponse,
	WeeklyProgressMutation,
	WeeklyGoal,
} from "@habits/contracts";
import { createLocalStore } from "../local/store.ts";
import { openNodeDatabase } from "../local/testing/node-sql.ts";
import { createFakeServer } from "../local/testing/fake-server.ts";
import {
	weeklyReviews,
	resolveWeeklyReview,
	weeklyAction,
	weeklyStatus,
	weeklyValue,
} from "./weekly-review.ts";

const id = () => crypto.randomUUID();
const sunday = "2026-12-13",
	date = "2026-12-19",
	now = Date.parse("2026-12-20T15:00:00Z");
const user = "alice";
const base = {
	habit_id: id(),
	week_start: sunday,
	goal_version_id: id(),
	created_at: now - 86400000,
};
const correction = {
	...base,
	type: "weekly.correct",
	mutation_id: id(),
	date,
	expected_total: 0,
	total: 15,
	expected_revision: 0,
} as const;
async function setup(
	m: WeeklyProgressMutation = correction,
	reason = "stale_total",
	goal: WeeklyGoal = { type: "duration", target: 60, step: 15 }
) {
	const db = openNodeDatabase();
	const store = createLocalStore(async () => db);
	await store.ensureUser(user);
	await store.setSettings(createFakeServer(now).settings);
	const page: WeeklyPullResponse = {
		protocol: 1,
		weekly_version: 1,
		has_more: false,
		cursor: "a",
		facts_seq: 2,
		routines: [
			{
				id: base.habit_id,
				name: "Ler",
				description: "",
				sort_key: "",
				start_date: sunday,
				lifecycle: { end_date: null, pauses: [] },
				archived_at: null,
				deleted_at: null,
				created_at: 1,
				updated_at: 1,
				quick_step: null,
				revision: 3,
				history: [{ id: base.goal_version_id, effective_date: sunday, goal }],
			},
		],
		entries:
			goal.type === "days"
				? []
				: [sunday, date].map((day) => ({
						mutation: {
							...base,
							type: "weekly.add",
							mutation_id: id(),
							date: day,
							amount: 30,
						},
						delta: 30,
					})),
	};
	await store.commitWeeklyPull(user, null, [page]);
	await store.enqueueWeekly(user, m, goal, "Ler");
	await store.settleWeekly(user, m.mutation_id, {
		code: "conflict",
		message: "Rejected",
		details: { reason },
	});
	const [view] = await weeklyReviews(store, now);
	return { store, page, view: view! };
}

it("reviews the original Saturday subtotal and not the entire closed week", async () => {
	const { store, view } = await setup();
	expect(view.confirmed).toBe(30);
	expect(weeklyAction(view)).toContain("15 min");
	expect(weeklyStatus(view)).toContain("saldo mudou");
	expect(view.warning).toContain("semana encerrada");
	await resolveWeeklyReview(store, view, true, id, now);
	const [row] = await store.readWeeklyOutbox(user);
	expect(row?.mutation).toMatchObject({
		...correction,
		expected_revision: 2,
		expected_total: 30,
		created_at: now,
		mutation_id: expect.not.stringMatching(correction.mutation_id),
	});
	expect(row?.state).toBe("pending");
});
it("refuses obsolete confirmation after a pull or account switch", async () => {
	const { store, page, view } = await setup();
	await store.commitWeeklyPull(user, "a", [
		{ ...page, cursor: "b", facts_seq: 3, entries: [] },
	]);
	await expect(
		resolveWeeklyReview(store, view, true, id, now)
	).rejects.toThrow();
	expect((await store.readWeeklyOutbox(user))[0]?.state).toBe("failed");
	await store.ensureUser("bob");
	await expect(
		resolveWeeklyReview(store, view, false, id, now)
	).rejects.toThrow();
	expect(await weeklyReviews(store, now)).toEqual([]);
});
it("keeps unavailable operations for review without changing dates or dependent writes", async () => {
	const { store, view } = await setup(correction, "excused");
	expect(view.correction).toBeNull();
	expect(weeklyStatus(view)).toContain("dispensada");
	await store.enqueueWeekly(user, {
		...base,
		date,
		mutation_id: id(),
		type: "weekly.add",
		amount: 15,
	});
	const rows = await weeklyReviews(store, now);
	expect(rows[1]?.blocked).toBe(true);
	await resolveWeeklyReview(store, view, false, id, now);
	expect((await weeklyReviews(store, now))[0]?.blocked).toBe(false);
});
it("rechecks the edit window and API availability before replacing a rejection", async () => {
	const { store, view } = await setup();
	await expect(
		resolveWeeklyReview(store, view, true, id, now + 31 * 86400000)
	).rejects.toThrow();
	await store.setWeeklyUnavailable(user);
	expect((await weeklyReviews(store, now))[0]?.correction).toBeNull();
});
it("allows a reviewed day mark but never excuses a closed week", async () => {
	const { view } = await setup(
		{
			...base,
			type: "weekly.mark",
			date,
			mutation_id: id(),
			marked: true,
			expected_revision: 0,
		},
		"stale_day",
		{ type: "days", target: 3 }
	);
	expect(view.correction?.type).toBe("weekly.mark");
	expect(weeklyAction(view)).toBe("Marcar dia");
	const closed = await setup(
		{
			...base,
			type: "weekly.excuse",
			excused: true,
			expected_revision: 0,
			mutation_id: id(),
		},
		"stale_week"
	);
	expect(closed.view.correction).toBeNull();
	expect(closed.view.confirmed).toBe(60);
	expect(weeklyValue(2, { type: "sessions", target: 3 })).toBe("2 sessões");
});
