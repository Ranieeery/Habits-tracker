import type { GoalProgressEntry, QuantitativeGoal } from "@habits/contracts";
import { describe, it, expect } from "vitest";
import {
	goalPreview,
	goalInput,
	reverseEntry,
	signedValue,
} from "./goal-model.ts";
const goal: QuantitativeGoal = {
	type: "quantity",
	unit: "páginas",
	step: 1000,
	target: 20000,
};
const date = "2026-12-14",
	later = "2026-12-15";
function add(amount: number, day = date): GoalProgressEntry {
	return {
		mutation: {
			type: "progress.add",
			habit_id: "reading",
			goal_version_id: "v1",
			mutation_id: day,
			created_at: 1,
			date: day,
			origin_date: date,
			amount,
		},
		delta: amount,
	};
}
describe("Android progress entry", () => {
	it("accepts ungrouped decimals and whole minutes", () => {
		expect(goalInput(goal, "", "1,001")).toBe(1001);
		expect(goalInput(goal, "", "1.001")).toBeNull();
		const duration = { type: "duration", step: 15, target: 90 } as const;
		expect(goalInput(duration, "1", "30")).toBe(90);
		expect(goalInput(duration, "", "90")).toBe(90);
		expect(goalInput(duration, "1", "60")).toBeNull();
		expect(signedValue(-1250, goal)).toBe("−1,25 páginas");
	});
	it("keeps the excess and allows only a correction to zero", () => {
		const entries = [add(19000)];
		expect(goalPreview(goal, entries, date, 2000, false)?.after).toMatchObject({
			total: 21000,
			remaining: 0,
			completedOn: date,
		});
		expect(goalPreview(goal, entries, date, 0, false)).toBeNull();
		expect(goalPreview(goal, entries, date, 0, true)?.warning).toContain(
			"zerado"
		);
		expect(
			goalPreview(goal, [add(20000)], date, 19000, true)?.warning
		).toContain("concluída");
	});
	it("warns when a correction moves a recovery and retains later contributions", () => {
		const result = goalPreview(
			goal,
			[add(19000), add(2000, later)],
			date,
			20000,
			true
		);
		expect(result?.action).toEqual({
			type: "progress.correct",
			expected_revision: 2,
			expected_total: 19000,
			total: 20000,
		});
		expect(result?.after).toMatchObject({ total: 22000, completedOn: date });
		expect(result?.warning).toContain("15/12/2026 para 14/12/2026");
	});
	it("blocks a correction that would leave a later negative balance", () => {
		const entry = add(1000, later);
		const corrected: GoalProgressEntry = {
			mutation: {
				...entry.mutation,
				type: "progress.correct",
				expected_revision: 1,
				expected_total: 19000,
				total: 1000,
			},
			delta: -18000,
		};
		expect(
			goalPreview(goal, [add(19000), corrected], date, 1000, true)
		).toBeNull();
		expect(
			goalPreview(goal, [add(Number.MAX_SAFE_INTEGER)], date, 1, false)
		).toBeNull();
	});
	it("reverses precisely the chosen entry on its assigned day", () => {
		expect(reverseEntry(add(1000, later).mutation, "undo", 2)).toEqual({
			type: "progress.reverse",
			entry_id: later,
			mutation_id: "undo",
			created_at: 2,
			habit_id: "reading",
			goal_version_id: "v1",
			origin_date: date,
			date: later,
		});
	});
});
