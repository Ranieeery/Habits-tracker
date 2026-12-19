import { it, expect } from "vitest";
import type { WeeklyRoutine, WeeklyProgressEntry } from "@habits/contracts";
import { buildYearGrid } from "./grid.ts";
import {
	weeklyMap,
	weeklyMapGrid,
	weeklyMapCaption,
	toggleMapHabit,
} from "./weekly-map.ts";
import { heatmapState, heatmapSummary } from "./heatmap.ts";
const start = "2026-12-13",
	today = "2026-12-20";
const routine: WeeklyRoutine = {
	id: "r",
	name: "Treino",
	description: "",
	sort_key: "",
	start_date: start,
	created_at: 1,
	updated_at: 1,
	archived_at: null,
	deleted_at: null,
	lifecycle: { end_date: null, pauses: [] },
	quick_step: null,
	revision: 3,
	history: [
		{
			id: "a",
			effective_date: start,
			goal: { type: "duration", target: 120, step: 15 },
		},
		{ id: "b", effective_date: today, goal: { type: "sessions", target: 3 } },
	],
};
const entries: WeeklyProgressEntry[] = [start, today].map((date, i) => ({
	mutation: {
		type: "weekly.add",
		date,
		week_start: date,
		amount: i ? 1 : 60,
		mutation_id: String(i),
		created_at: 1,
		habit_id: "r",
		goal_version_id: i ? "b" : "a",
	},
	delta: i ? 1 : 60,
}));
const grid = buildYearGrid({
	year: 2026,
	today,
	summary: [{ date: start, possible: 5, completed: 4 }],
});
const data = { routines: [routine], entries };
it("preserves daily intensity and labels each date using its historical unit", () => {
	const all = weeklyMapGrid(grid, weeklyMap(data, []));
	expect(heatmapSummary(all)).toEqual(heatmapSummary(grid));
	const days = all.weeks.flatMap((w) => w.days);
	expect(days.find((d) => d.date === start)).toMatchObject({
		weekly: "Treino · 1 h",
		completed: 4,
		possible: 5,
	});
	expect(days.find((d) => d.date === today)).toMatchObject({
		weekly: "Treino · 1 sessão",
		completed: 0,
		possible: 0,
	});
});
it("ignores reversed and future entries and never marks a weekly day perfect", () => {
	const reverse: WeeklyProgressEntry = {
		mutation: {
			type: "weekly.reverse",
			entry_id: "0",
			date: start,
			week_start: start,
			habit_id: "r",
			goal_version_id: "a",
			created_at: 2,
			mutation_id: "2",
		},
		delta: -60,
	};
	const map = weeklyMap({ ...data, entries: [...entries, reverse] }, ["r"]);
	const days = weeklyMapGrid(grid, map).weeks.flatMap((w) => w.days);
	expect(days.find((d) => d.date === start)).toMatchObject({
		level: 0,
		weekly: "Sem registro",
	});
	const day = days.find((d) => d.date === today)!;
	expect(day.level).toBeGreaterThan(0);
	expect(heatmapState(day)).not.toBe("perfect");
	expect(weeklyMapCaption(map, start, today, today)).toBe(
		"Dias com registro · Treino · 1"
	);
	expect(weeklyMapCaption(map, start, today, start)).toBe(
		"Dias com registro · Treino · 0"
	);
	expect(toggleMapHabit(["other"], routine, [routine])).toEqual(["r"]);
	expect(toggleMapHabit(["r"], routine, [routine])).toEqual([]);
});
