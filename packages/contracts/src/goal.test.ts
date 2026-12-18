import { describe, it, expect } from "vitest";
import { Mutation } from "./sync.ts";
import {
	Goal,
	GoalHistory,
	QuantitativeGoal,
	GoalSetMutation,
} from "./goal.ts";

const quantity = { type: "quantity", unit: " km ", target: 2500, step: 250 };
const duration = { type: "duration", target: 60, step: 15 };
describe("goal contracts", () => {
	it("keeps wire values integral, trims units and allows uneven increments", () => {
		expect(Goal.parse({ ...quantity, step: 1300 })).toMatchObject({
			unit: "km",
		});
		expect(QuantitativeGoal.parse(duration)).toEqual(duration);
		expect(Goal.parse({ type: "binary" })).toEqual({ type: "binary" });
		expect(QuantitativeGoal.safeParse({ type: "binary" }).success).toBe(false);
	});
	it.each([
		{ type: "binary", target: 1 },
		{ ...quantity, unit: "  " },
		{ ...quantity, unit: "x".repeat(41) },
		{ ...quantity, target: 0 },
		{ ...quantity, step: -1 },
		{ ...duration, unit: "seconds" },
		{ ...duration, step: 15.5 },
		{ ...duration, step: 61 },
		{ ...quantity, target: Number.MAX_SAFE_INTEGER + 1 },
		{ ...quantity, target: Infinity },
	])("rejects invalid goals %j", (value) => {
		expect(Goal.safeParse(value).success).toBe(false);
		expect(QuantitativeGoal.safeParse(value).success).toBe(false);
	});
	it("requires unique version ids and increasing effective dates", () => {
		const first = {
			id: "11111111-1111-4111-8111-111111111111",
			effective_date: "2026-12-14",
			goal: duration,
		};
		const second = {
			...first,
			id: "11111111-1111-4111-8111-111111111112",
			effective_date: "2026-12-17",
			goal: quantity,
		};
		const change = GoalSetMutation.parse({
			type: "goal.set",
			mutation_id: first.id,
			created_at: 0,
			habit_id: second.id,
			expected_version_id: null,
			version: first,
		});
		expect(Mutation.safeParse(change).success).toBe(false);
		expect(GoalHistory.parse([])).toEqual([]);
		expect(GoalHistory.parse([first, second])).toHaveLength(2);
		for (const history of [
			[second, first],
			[first, { ...second, id: first.id }],
			[first, { ...second, effective_date: first.effective_date }],
		]) {
			expect(GoalHistory.safeParse(history).success).toBe(false);
		}
	});
});
