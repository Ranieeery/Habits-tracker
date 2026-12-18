import { expect, it } from "vitest";
import {
	WeeklyGoal,
	WeeklyGoalHistory,
	WeeklyGoalSetMutation,
	WeeklyProgressMutation,
	WeeklyProgressEntry,
	Mutation,
	GoalMutation,
} from "./index.ts";

const id = "0199c9a0-1111-7000-8000-000000000001";
const version = {
	id,
	effective_date: "2026-12-13",
	goal: { type: "days", target: 3 },
};
const base = { habit_id: id, mutation_id: id, created_at: 0 };
const week = {
	...base,
	goal_version_id: id,
	week_start: version.effective_date,
};
const dated = { ...week, date: "2026-12-15" };
const add = { ...dated, type: "weekly.add", amount: 100 };
const set = { ...base, type: "weekly.set", version, expected_version_id: null };

it("validates the four tracking modes with P2 precision and strict units", () => {
	for (const goal of [
		version.goal,
		{ type: "days", target: 7 },
		{ type: "sessions", target: 9 },
		{ type: "quantity", target: 300, step: 100, unit: "km" },
		{ type: "duration", target: 240, step: 30 },
	])
		expect(WeeklyGoal.parse(goal)).toEqual(goal);
	for (const goal of [
		{ type: "days", target: 8 },
		{ type: "days", target: 0 },
		{ type: "days", target: 2, step: 1 },
		{ type: "sessions", target: 1.5 },
		{ type: "sessions", target: Number.MAX_SAFE_INTEGER + 1 },
		{ type: "quantity", unit: " ", target: 10, step: 1 },
		{ type: "quantity", target: 30, step: 31, unit: "km" },
		{ type: "duration", target: 90, step: -1 },
		{ type: "binary" },
	])
		expect(WeeklyGoal.safeParse(goal).success).toBe(false);
});
it("keeps weekly history ordered and separate from live mutation protocols", () => {
	const next = {
		...version,
		id: "0199c9a0-1111-7000-8000-000000000002",
		effective_date: "2026-12-20",
	};
	expect(WeeklyGoalHistory.parse([version, next])).toHaveLength(2);
	for (const rows of [
		[next, version],
		[version, { ...next, id }],
		[version, { ...next, effective_date: version.effective_date }],
	])
		expect(WeeklyGoalHistory.safeParse(rows).success).toBe(false);
	expect(WeeklyGoalSetMutation.parse(set)).toEqual(set);
	for (const m of [set, add]) {
		expect(Mutation.safeParse(m).success).toBe(false);
		expect(GoalMutation.safeParse(m).success).toBe(false);
	}
});
it("checks signed deltas, metadata and target identity at the boundary", () => {
	const mark = {
		...dated,
		type: "weekly.mark",
		marked: false,
		expected_revision: 1,
	};
	const correct = {
		...dated,
		type: "weekly.correct",
		expected_revision: 1,
		total: 0,
		expected_total: 10,
	};
	const excuse = {
		...week,
		type: "weekly.excuse",
		excused: true,
		expected_revision: 0,
	};
	const reverse = {
		...dated,
		type: "weekly.reverse",
		entry_id: "0199c9a0-1111-7000-8000-000000000002",
	};
	for (const [mutation, delta] of [
		[add, 100],
		[mark, -1],
		[correct, -10],
		[excuse, 0],
		[reverse, 10],
	] as const) {
		expect(WeeklyProgressEntry.parse({ mutation, delta })).toEqual({
			mutation,
			delta,
		});
		expect(
			WeeklyProgressEntry.safeParse({ mutation, delta: delta === 0 ? 1 : 0 })
				.success
		).toBe(false);
	}
	for (const m of [
		{ ...add, amount: 0 },
		{ ...add, date: "2026-12-12" },
		{ ...mark, expected_revision: -1 },
		{ ...correct, total: -1 },
		{ ...excuse, date: dated.date },
		{ ...reverse, entry_id: id },
		{ ...add, user_id: id },
	])
		expect(WeeklyProgressMutation.safeParse(m).success).toBe(false);
});
