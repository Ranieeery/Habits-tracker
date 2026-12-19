import type { InsightFacts } from "@habits/contracts";
import { expect, it } from "vitest";
import { compareInsightPeriods } from "./insight-comparison.ts";
import { eachDay } from "./dates.ts";

const periods = {
	current: { from: "2026-01-01", to: "2026-01-05" },
	previous: { from: "2025-01-01", to: "2025-01-05" },
};
const options = { timeZone: "America/Sao_Paulo", today: "2026-01-06" };
function sample(year: number, count: number, id = "a"): InsightFacts {
	const start_date = year + "-01-01";
	return {
		habits: [
			{
				name: "Ler",
				id,
				start_date,
				created_at: 1,
				updated_at: 1,
				archived_at: null,
				deleted_at: null,
				description: "",
				sort_key: "",
				schedule: { type: "weekdays", days: [0, 1, 2, 3, 4, 5, 6] },
			},
		],
		completions: eachDay(start_date, year + "-01-05")
			.slice(0, count)
			.map((date) => ({ date, habit_id: id, deleted_at: null })),
		reschedules: [],
		goalStates: [],
		goalEntries: [],
		weeklyRoutines: [],
		weeklyEntries: [],
		merges: [],
	};
}
it("compares displayed percentages with a real zero and a missing reference", () => {
	const current = sample(2026, 4);
	const compare = (previous: InsightFacts) =>
		compareInsightPeriods({ current, previous }, periods, options);
	expect(compare(sample(2025, 3)).activity.points).toBe(20);
	expect(compare(sample(2025, 0)).planned.points).toBe(80);
	const result = compare(sample(2026, 0));
	expect(result.activity.points).toBeNull();
	expect(result.weeklyDays.change).toBeNull();
	expect(result.dailyComposition).toEqual({
		current: 1,
		previous: 0,
		changed: true,
	});
});
it("detects replaced IDs even with equal sample sizes and never expands a selection", () => {
	const facts = { current: sample(2026, 4), previous: sample(2025, 3, "b") };
	expect(
		compareInsightPeriods(facts, periods, options).dailyComposition.changed
	).toBe(true);
	const selected = compareInsightPeriods(facts, periods, {
		...options,
		habitIds: ["a"],
	});
	expect(selected.activity.previous.possible).toBe(0);
	expect(selected.unavailableIds.previous).toEqual(["a"]);
});
it("only subtracts totals and averages for the same habit, basis, mode and unit", () => {
	function quantity(year: number, unit: string, amount: number) {
		const f = sample(year, 0);
		const date = year + "-01-01";
		f.goalStates.push({
			habit_id: "a",
			revision: 1,
			history: [
				{
					id: "v",
					effective_date: date,
					goal: { type: "quantity", unit, target: 20000, step: 1000 },
				},
			],
		});
		f.goalEntries.push({
			delta: amount,
			mutation: {
				type: "progress.add",
				date,
				origin_date: date,
				habit_id: "a",
				created_at: 1,
				mutation_id: "x",
				goal_version_id: "v",
				amount,
			},
		});
		return f;
	}
	const compare = (unit: string) =>
		compareInsightPeriods(
			{
				current: quantity(2026, "km", 3000),
				previous: quantity(2025, unit, 1000),
			},
			periods,
			options
		).values;
	expect(compare("km")).toMatchObject([
		{ totalChange: 2000, averageChange: 400 },
	]);
	expect(compare("m")).toMatchObject([
		{ totalChange: null, previous: null },
		{ totalChange: null, current: null },
	]);
});
