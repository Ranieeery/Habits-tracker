import { describe, expect, it } from "vitest";
import {
	GoalProgressMutation,
	GoalProgressEntry,
	Mutation,
	SYNC_PROTOCOL_VERSION,
} from "./index.ts";
const base = {
	mutation_id: "00000000-0000-4000-8000-000000000001",
	habit_id: "00000000-0000-4000-8000-000000000002",
	goal_version_id: "00000000-0000-4000-8000-000000000003",
	origin_date: "2026-12-14",
	date: "2026-12-15",
	created_at: 1,
};
const add = { ...base, type: "progress.add", amount: 250 };
const correct = {
	...base,
	type: "progress.correct",
	expected_revision: 1,
	expected_total: 250,
	total: 0,
};
const reverse = {
	...base,
	type: "progress.reverse",
	entry_id: "00000000-0000-4000-8000-000000000004",
};

describe("staged progress contracts", () => {
	it.each([add, correct, reverse])(
		"keeps $type out of the active protocol",
		(m) => {
			expect(GoalProgressMutation.parse(m)).toEqual(m);
			expect(Mutation.safeParse(m).success).toBe(false);
			expect(SYNC_PROTOCOL_VERSION).toBe(1);
		}
	);
	it.each([
		{ ...add, amount: 0 },
		{ ...add, amount: -1 },
		{ ...add, amount: 1.1 },
		{ ...add, amount: 2 ** 53 },
		{ ...add, date: "2026-12-13" },
		{ ...add, goal_version_id: undefined },
		{ ...add, unit: "km" },
		{ ...correct, total: -1 },
		{ ...correct, expected_revision: undefined },
		{ ...reverse, entry_id: base.mutation_id },
	])("rejects invalid input %#", (m) => {
		expect(GoalProgressMutation.safeParse(m).success).toBe(false);
	});
	it("validates accepted adjustments", () => {
		expect(
			GoalProgressEntry.safeParse({ mutation: add, delta: 240 }).success
		).toBe(false);
		expect(
			GoalProgressEntry.safeParse({ mutation: correct, delta: -250 }).success
		).toBe(true);
		expect(
			GoalProgressEntry.safeParse({ mutation: correct, delta: 0 }).success
		).toBe(false);
	});
});
