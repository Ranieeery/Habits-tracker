import type { Habit, InsightFacts } from "@habits/contracts";
import { expect, it } from "vitest";
import { annualComparison, annualPeriods } from "./annual-comparison.ts";

const today = "2026-01-06";
const options = { today, timeZone: "America/Sao_Paulo", habitIds: [] };
const windows = {
	current: { from: "2026-01-01", to: "2026-01-05" },
	previous: { from: "2025-01-01", to: "2025-01-05" },
};

it("offers earlier account years and cuts both quarters on yesterday's calendar date", () => {
	const now = "2026-12-19";
	const periods = (reference?: number) =>
		annualPeriods("quarter", now, now, 2023, reference);
	expect(periods()).toMatchObject({
		years: [2025, 2024, 2023],
		referenceYear: 2025,
		message: null,
		windows: {
			current: { from: "2026-10-01", to: "2026-12-18" },
			previous: { from: "2025-10-01", to: "2025-12-18" },
		},
	});
	expect(periods(2023).windows?.previous.to).toBe("2023-12-18");
	expect(periods(2026).referenceYear).toBe(2025);
	expect(periods(2022).referenceYear).toBe(2025);
});

it("does not request future dates or manufacture a reference", () => {
	const first = annualPeriods("month", "2026-01-01", "2026-01-01", 2024);
	expect(first.windows).toBeNull();
	expect(annualPeriods("month", "2026-02-01", today, 2024).windows).toBeNull();
	expect(first.message).toContain("Ainda não há dias encerrados");
	const earliest = annualPeriods("year", "2024-06-01", today, 2024);
	expect(earliest).toMatchObject({
		years: [],
		windows: null,
		referenceYear: null,
	});
	expect(earliest.message).toBeTruthy();
});

it("preserves February 29 in closed months and clamps only a missing cutoff day", () => {
	const leap = annualPeriods("month", "2024-02-29", today, 2023).windows!;
	expect(leap.current.to).toBe("2024-02-29");
	expect(leap.previous.to).toBe("2023-02-28");
	const feb = annualPeriods("month", "2025-02-10", today, 2024).windows!;
	expect(feb.current.to).toBe("2025-02-28");
	expect(feb.previous.to).toBe("2024-02-29");
	const year = (day: string) => annualPeriods("year", day, day, 2023).windows!;
	expect(year("2024-03-01").current.to).toBe("2024-02-29");
	expect(year("2024-03-01").previous.to).toBe("2023-02-28");
	expect(year("2024-03-02").previous.to).toBe("2023-03-01");
	const f = facts(daily("a"));
	const result = annualComparison({ current: f, previous: f }, feb, options);
	expect(result.warnings.join(" ")).toMatch(/dias/i);
	const dailySide = result.sections.find((s) => s.id === "activity")!;
	expect(dailySide.current.summary).toContain("0/28");
	expect(dailySide.previous.summary).toContain("0/29");
});

const base = {
	created_at: 1,
	updated_at: 1,
	deleted_at: null,
	archived_at: null,
	description: "",
	sort_key: "a0",
	start_date: "2023-01-01",
};
function daily(id: string, name = "Ler"): Habit {
	return {
		...base,
		id,
		name,
		schedule: { type: "weekdays", days: [0, 1, 2, 3, 4, 5, 6] },
	};
}
function facts(...habits: Habit[]): InsightFacts {
	return {
		habits,
		completions: [],
		reschedules: [],
		goalStates: [],
		goalEntries: [],
		weeklyEntries: [],
		weeklyRoutines: [],
		merges: [],
	};
}

it("compares a daily multi-selection and exposes only the contributors on each side", () => {
	const f = facts(daily("a"), daily("b", "Correr"), daily("c", "Ignorado"));
	f.completions = ["a", "b", "c"].map((habit_id) => ({
		habit_id,
		date: windows.current.from,
		deleted_at: null,
	}));
	const result = annualComparison({ current: f, previous: f }, windows, {
		...options,
		habitIds: ["a", "b"],
	});
	expect(result.selection).toContain("Correr");
	expect(result.selection).not.toContain("Ignorado");
	const activity = result.sections.find((s) => s.id === "activity")!;
	expect(activity.current.summary).toContain("2/10");
	expect(activity.previous.summary).toContain("0/10");
	expect(activity.changes.join(" ")).toMatch(/\+20\s*p\.p\./);
	expect(activity.current.details.join(" ")).toContain("Ler");
	expect(activity.current.details.join(" ")).not.toContain("Ignorado");
	expect(result.sections.some((s) => s.id === "weekly")).toBe(false);
});

it("warns on replaced IDs at equal sample size and never matches by name", () => {
	const f = facts(
		{ ...daily("new"), start_date: windows.current.from },
		{
			...daily("old"),
			start_date: windows.previous.from,
			lifecycle: { end_date: windows.previous.to, pauses: [] },
		}
	);
	const report = (habitIds: string[]) =>
		annualComparison({ current: f, previous: f }, windows, {
			...options,
			habitIds,
		}).sections.find((s) => s.id === "activity")!;
	const aggregate = report([]);
	expect(aggregate.warning).toBeTruthy();
	expect(aggregate.current.details.join(" ")).toContain("01/01/2026");
	expect(aggregate.current.details.join(" ")).toContain("01/01/2025");
	const selected = report(["new"]);
	expect(selected.previous.summary).toBe("Sem dados");
	expect(selected.changes).toEqual([]);
	expect(selected.current.summary).toContain("0/5");
});

it("uses the full week ending in January but counts only January progress days", () => {
	const f = facts(daily("a"));
	f.weeklyRoutines.push({
		...base,
		id: "w",
		name: "Treinar",
		revision: 1,
		quick_step: null,
		lifecycle: { end_date: null, pauses: [] },
		history: [
			{
				id: "v",
				effective_date: base.start_date,
				goal: { type: "sessions", target: 2 },
			},
		],
	});
	for (const date of ["2025-12-29", "2026-01-01"]) {
		f.weeklyEntries.push({
			delta: 1,
			mutation: {
				type: "weekly.add",
				habit_id: "w",
				goal_version_id: "v",
				week_start: "2025-12-28",
				created_at: 1,
				mutation_id: date,
				date,
				amount: 1,
			},
		});
	}
	const periods = annualPeriods("month", today, "2026-01-04", 2025).windows!;
	const result = annualComparison({ current: f, previous: f }, periods, {
		...options,
		habitIds: ["w"],
	});
	expect(result.warnings.join(" ")).toMatch(/sábado/i);
	expect(result.sections.some((s) => s.id === "activity")).toBe(false);
	const weekly = result.sections.find((s) => s.id === "weekly")!;
	expect(weekly.current.summary).toContain("1/1");
	expect(weekly.previous.summary).toBe("Sem dados");
	expect(
		result.sections.find((s) => s.id === "weeklyDays")!.current.summary
	).toMatch(/^1\b/);
	const beforeSaturday = annualPeriods(
		"month",
		"2026-01-02",
		"2026-01-02",
		2025
	).windows!;
	const early = annualComparison({ current: f, previous: f }, beforeSaturday, {
		...options,
		habitIds: ["w"],
	});
	expect(
		early.sections.find((s) => s.id === "weeklyDays")!.current.details
	).toEqual(["01/01/2026"]);
	expect(early.sections.find((s) => s.id === "weekly")!.current.summary).toBe(
		"Sem dados"
	);
	const unfiltered = annualComparison(
		{ current: f, previous: f },
		periods,
		options
	);
	expect(unfiltered.sections.map((s) => s.id)).toEqual(
		expect.arrayContaining(["activity", "weekly"])
	);
});

it("formats compatible quantity differences in domain units and suppresses incompatible differences", () => {
	const compare = (unit: string) => {
		const f = facts(daily("a"));
		const version = (id: string, effective_date: string, unit: string) => ({
			id,
			effective_date,
			goal: { type: "quantity" as const, unit, target: 20000, step: 1000 },
		});
		f.goalStates.push({
			habit_id: "a",
			revision: 2,
			history: [
				version("old", windows.previous.from, unit),
				version("new", windows.current.from, "km"),
			],
		});
		for (const [goal_version_id, date, amount] of [
			["old", windows.previous.from, 1000],
			["new", windows.current.from, 3500],
		] as const) {
			f.goalEntries.push({
				delta: amount,
				mutation: {
					type: "progress.add",
					date,
					origin_date: date,
					habit_id: "a",
					created_at: 1,
					mutation_id: date,
					goal_version_id,
					amount,
				},
			});
		}
		return annualComparison({ current: f, previous: f }, windows, {
			...options,
			habitIds: ["a"],
		}).sections.filter((s) => s.id.startsWith("value"));
	};
	const same = compare("km");
	expect(same).toHaveLength(1);
	expect(same[0]!.changes.join(" ")).toContain("+2,5 km");
	const split = compare("m");
	expect(split).toHaveLength(2);
	expect(split.every((s) => s.changes.length === 0)).toBe(true);
});

it("does not expand unavailable IDs to all habits", () => {
	const f = facts(daily("a"));
	const result = annualComparison({ current: f, previous: f }, windows, {
		...options,
		habitIds: ["missing", "a"],
	});
	expect(result.sections).toEqual([]);
	expect(result.warnings.join(" ")).toContain("indisponível");
});
