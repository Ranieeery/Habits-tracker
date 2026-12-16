import { describe, expect, it } from "vitest";
import { buildYearGrid, type GridCell } from "./grid.ts";
import {
	filteredHeatmapRoutine,
	heatmapPeriod,
	heatmapState,
	heatmapSummary,
} from "./heatmap.ts";
import { newHabit } from "./sync.ts";
import { PREVIEW_DAYS } from "./preview.ts";

const range = { first: 2024, last: 2026 };
const today = "2026-12-29";
const routine = newHabit(
	{
		id: "h",
		name: "Ler",
		sort_key: "a0",
		start_date: "2024-01-01",
		schedule: { type: "weekdays", days: [0, 1, 2, 3, 4, 5, 6] },
	},
	1
);
const pause = { start_date: "2026-12-01", resume_date: "2026-12-05" };
const lifecycle = { pauses: [pause], end_date: null };
const interval = heatmapPeriod("month", today, today, range);
const base = { interval, year: 2026, today, previewDays: PREVIEW_DAYS };
describe("heatmap navigation", () => {
	it("uses calendar boundaries, including leap days and year rollover", () => {
		expect(heatmapPeriod("month", "2024-02-28", today, range)).toEqual({
			year: 2024,
			start: "2024-02-01",
			end: "2024-02-29",
			previous: "2024-01-31",
			next: "2024-03-01",
			label: "Fevereiro 2024",
		});
		expect(heatmapPeriod("quarter", "2025-12-01", today, range)).toMatchObject({
			label: "4º tri. 2025",
			start: "2025-10-01",
			end: "2025-12-31",
			previous: "2025-09-30",
			next: "2026-01-01",
		});
	});
	it.each(["year", "quarter", "month"] as const)(
		"limits %s to the available years and current date",
		(period) => {
			expect(heatmapPeriod(period, "2020-01-01", today, range)).toMatchObject({
				start: "2024-01-01",
				previous: null,
			});
			expect(heatmapPeriod(period, "2027-05-20", today, range)).toMatchObject({
				end: "2026-12-31",
				next: null,
			});
		}
	);
	it("keeps seven-day preview at a quarter boundary without counting it", () => {
		const day = "2026-03-31";
		const grid = buildYearGrid({
			...base,
			today: day,
			interval: heatmapPeriod("quarter", day, day, range),
			summary: [{ date: "2026-04-01", possible: 1, completed: 1 }],
		});
		const cells = grid.weeks.flatMap((w) => w.days);
		expect(cells.filter((c) => c.preview)).toHaveLength(7);
		expect(cells.filter((c) => c.shown).at(-1)?.date).toBe("2026-04-07");
		expect(
			grid.weeks[grid.today_week_index!]!.days.some((c) => c.date === day)
		).toBe(true);
		expect(heatmapSummary(grid)).toMatchObject({
			possible: 0,
			completed: 0,
			percent: null,
		});
	});
	it("excludes week padding, counts occurrences rather than averaging days and leaves 80% at level 5", () => {
		const grid = buildYearGrid({
			...base,
			summary: [
				{ date: "2026-11-30", completed: 3, possible: 3 },
				{ date: "2026-12-01", completed: 0, possible: 5 },
				{ date: "2026-12-02", completed: 4, possible: 5 },
				{ date: "2026-12-03", completed: 1, possible: 1 },
				{ date: "2026-12-30", completed: 1, possible: 2 },
			],
		});
		const cells = grid.weeks.flatMap((w) => w.days).filter((c) => c.shown);
		expect(cells.map(heatmapState).slice(0, 4)).toEqual([
			"zero",
			"partial",
			"perfect",
			"empty",
		]);
		expect(cells.slice(1, 3).map((c) => c.level)).toEqual([5, 5]);
		expect(cells.at(-1)?.date).toBe("2027-01-05");
		expect(heatmapState(cells.at(-1)!)).toBe("future");
		expect(heatmapSummary(grid)).toEqual({
			completed: 5,
			possible: 11,
			percent: 45,
			text: "5 de 11 · 45%",
		});
	});
});
describe("pause markers", () => {
	it("requires a single routine after applying classification overrides", () => {
		const account = { merges: [], classifications: {} };
		const items = [routine];
		expect(filteredHeatmapRoutine([], items, account)).toBeUndefined();
		expect(filteredHeatmapRoutine(["h", "b"], items, account)).toBeUndefined();
		expect(filteredHeatmapRoutine(["h"], items, undefined)).toBeUndefined();
		expect(
			filteredHeatmapRoutine(["h"], items, {
				...account,
				classifications: { h: "task" },
			})
		).toBeUndefined();
		expect(filteredHeatmapRoutine(["h"], items, account)).toBe(routine);
	});
	const states = (cells: GridCell[]) =>
		cells
			.filter((c) => c.shown)
			.slice(0, 5)
			.map(heatmapState);
	it("requires an explicit pause and keeps recorded activity visible", () => {
		const grid = buildYearGrid({
			...base,
			filteredHabit: { ...routine, lifecycle },
			summary: [{ date: "2026-12-02", completed: 1, possible: 1 }],
		});
		expect(states(grid.weeks[0]!.days)).toEqual([
			"paused",
			"perfect",
			"paused",
			"paused",
			"empty",
		]);
		expect(states(buildYearGrid(base).weeks[0]!.days)).toEqual(
			Array(5).fill("empty")
		);
	});
	it("uses the historical version, respects its end and excludes the next version", () => {
		const grid = buildYearGrid({
			...base,
			filteredHabit: {
				...routine,
				schedule_history: [
					{
						before: "2026-12-04",
						schedule: routine.schedule,
						lifecycle: { ...lifecycle, end_date: "2026-12-02" },
					},
				],
			},
		});
		expect(states(grid.weeks[0]!.days)).toEqual([
			"paused",
			"paused",
			"empty",
			"empty",
			"empty",
		]);
	});
});
