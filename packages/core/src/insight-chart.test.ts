import type { InsightFacts, WeeklyGoal } from "@habits/contracts";
import { expect, it } from "vitest";
import {
	filterInsightRows,
	insightDetail,
	type InsightDetailPeriod,
} from "./insight-detail.ts";
import { newHabit } from "./sync.ts";

const sun = "2026-12-06",
	mon = "2026-12-07",
	tue = "2026-12-08",
	sat = "2026-12-12";
const habitId = "h";
const routine = newHabit(
	{
		id: habitId,
		name: "Ler",
		start_date: sun,
		sort_key: "a0",
		schedule: { type: "weekdays", days: [0, 1, 2, 3, 4, 5, 6] },
	},
	1
);
const version = { habit_id: habitId, goal_version_id: "v", created_at: 1 };
const week = { ...version, week_start: sun };
const quantity = (target = 20000, unit = "páginas") =>
	({ type: "quantity", target, unit, step: 1000 }) as const;

function fixture(weekly?: WeeklyGoal): InsightFacts {
	return {
		habits: weekly ? [] : [routine],
		completions: [],
		reschedules: [],
		merges: [],
		goalStates: [],
		goalEntries: [],
		weeklyEntries: [],
		weeklyRoutines: weekly
			? [
					{
						id: habitId,
						name: "Estudo",
						description: "",
						sort_key: "a0",
						created_at: 1,
						updated_at: 1,
						deleted_at: null,
						archived_at: null,
						start_date: sun,
						lifecycle: { end_date: null, pauses: [] },
						revision: 1,
						quick_step: null,
						history: [{ id: "v", effective_date: sun, goal: weekly }],
					},
				]
			: [],
	};
}
function pages() {
	const f = fixture();
	f.goalStates.push({
		habit_id: habitId,
		revision: 1,
		history: [{ id: "v", effective_date: sun, goal: quantity() }],
	});
	return f;
}
function add(
	f: InsightFacts,
	date: string,
	amount: number,
	origin_date = date,
	goal_version_id = "v"
) {
	f.goalEntries.push({
		mutation: {
			...version,
			type: "progress.add",
			amount,
			date,
			origin_date,
			goal_version_id,
			mutation_id: String(f.goalEntries.length),
		},
		delta: amount,
	});
}
function report(
	current: InsightFacts,
	period: InsightDetailPeriod = { from: sun, to: tue },
	today = "2026-12-13"
) {
	return insightDetail(
		{ current, previous: null },
		{ habitId, today, timeZone: "America/Sao_Paulo", period }
	)!;
}
it("keeps zero balances and overachievement in volume without transferring extra credit", () => {
	const f = pages();
	add(f, mon, 10000);
	add(f, tue, 30000);
	f.completions.push({ habit_id: habitId, date: tue, deleted_at: null });
	const chart = report(f).chart!;
	expect(chart.compliance.summary).toContain("1/3");
	expect(chart.values).toHaveLength(1);
	const series = chart.values[0]!;
	expect(series.summary).toContain("40 páginas");
	const notes = series.notes.join(" ");
	expect(notes).toContain("13,3 páginas por ocorrência");
	expect(notes).toContain("Cobertura 2/3");
	expect(notes).toContain("Cumprimento 1/3");
	expect(series.points.map((p) => p.ratio)).toEqual([0, 1 / 3, 1]);
	expect(series.points[1]!.notes.join(" ")).toContain("20 páginas");
});

it("keeps historic targets together and separates incompatible units", () => {
	const f = pages();
	f.goalStates[0]!.history.push(
		{ id: "v2", effective_date: mon, goal: quantity(15000) },
		{ id: "v3", effective_date: tue, goal: quantity(5000, "km") }
	);
	add(f, sun, 10000);
	add(f, mon, 5000, mon, "v2");
	add(f, tue, 2000, tue, "v3");
	const { values } = report(f).chart!;
	expect(values).toHaveLength(2);
	const first = values.find((s) => s.summary.includes("15 páginas"))!;
	expect(first.points.find((p) => p.from === sun)!.notes.join(" ")).toContain(
		"20 páginas"
	);
	expect(first.points.find((p) => p.from === mon)!.notes.join(" ")).toContain(
		"15 páginas"
	);
	expect(values.some((s) => s.summary.includes("2 km"))).toBe(true);
});

it("distinguishes an empty block from a miss and filters by the selected block and status together", () => {
	const f = fixture();
	f.completions.push({ habit_id: habitId, date: mon, deleted_at: null });
	const model = report(f, 4);
	const { compliance, values } = model.chart!;
	expect(values).toEqual([]);
	expect(compliance.points).toHaveLength(4);
	expect(compliance.points[0]!.ratio).toBeNull();
	const last = compliance.points.at(-1)!;
	expect(last).toMatchObject({ from: sun, to: sat, ratio: 1 / 7 });
	expect(
		filterInsightRows(model.rows, "done", last).map((row) => row.date)
	).toEqual([mon]);
	expect(filterInsightRows(model.rows, "all", compliance.points[0]!)).toEqual(
		[]
	);
	expect(filterInsightRows(model.rows, "all", null)).toEqual(model.rows);
	const missing = report(f).chart!.compliance.points[0]!;
	expect(missing.ratio).toBe(0);
});

it("credits recovered volume only to the due date and keeps the on-time result unchanged", () => {
	const f = pages();
	f.habits[0] = { ...routine, schedule: { type: "weekdays", days: [0] } };
	add(f, sun, 5000);
	add(f, mon, 15000, sun);
	f.completions.push({ habit_id: habitId, date: mon, deleted_at: null });
	const due = report(f, { from: sun, to: sun }).chart!;
	expect(due.compliance.summary).toContain("0/1");
	expect(due.values[0]!.summary).toContain("20 páginas");
	expect(due.values[0]!.notes.join(" ")).toContain("depois do período");
	const recovery = report(f, { from: mon, to: tue }).chart!;
	expect(recovery.values).toEqual([]);
	expect(recovery.compliance.points.every((p) => p.ratio === null)).toBe(true);
});

it("reads full weeks by their closing Saturday and recomputes once after reversal and correction", () => {
	const f = fixture({ type: "duration", step: 20, target: 240 });
	for (const [date, amount] of [
		[sun, 230],
		[mon, 20],
	] as const) {
		f.weeklyEntries.push({
			mutation: {
				...week,
				type: "weekly.add",
				date,
				amount,
				mutation_id: date,
			},
			delta: amount,
		});
	}
	const onlySaturday = { from: sat, to: sat };
	const initial = report(f, onlySaturday);
	const { compliance, values } = initial.chart!;
	expect(compliance.points).toHaveLength(1);
	expect(compliance.points[0]).toMatchObject({ from: sun, to: sat, ratio: 1 });
	expect(filterInsightRows(initial.rows, "done", onlySaturday)).toHaveLength(1);
	expect(
		filterInsightRows(initial.rows, "all", { from: sun, to: tue })
	).toHaveLength(0);
	expect(values[0]!.summary).toMatch(/250 min|4 h 10 min/);
	f.weeklyEntries.push({
		mutation: {
			...week,
			type: "weekly.reverse",
			mutation_id: "undo",
			date: mon,
			entry_id: mon,
		},
		delta: -20,
	});
	const reversed = report(f, onlySaturday).chart!;
	expect(reversed.compliance.points[0]!.ratio).toBe(0);
	expect(reversed.values[0]!.summary).toMatch(/230 min|3 h 50 min/);
	f.weeklyEntries.push({
		mutation: {
			...week,
			type: "weekly.correct",
			date: tue,
			mutation_id: "fix",
			expected_revision: 3,
			expected_total: 0,
			total: 10,
		},
		delta: 10,
	});
	const fixed = report(f, onlySaturday).chart!;
	expect(fixed.compliance.summary).toContain("1/1");
	expect(fixed.values[0]!.summary).toMatch(/240 min|4 h/);
});
it("keeps an in-progress week outside both frequency and averages", () => {
	const f = fixture({ type: "sessions", target: 2 });
	for (const mutation_id of ["a", "b"])
		f.weeklyEntries.push({
			mutation: {
				...week,
				type: "weekly.add",
				date: sun,
				mutation_id,
				amount: 1,
			},
			delta: 1,
		});
	const model = report(f, { from: sun, to: "2026-12-15" }, "2026-12-15");
	expect(model.chart!.compliance.summary).toContain("1/1");
	expect(model.chart!.values[0]!.summary).toContain("2 sessões");
	expect(model.pending).toHaveLength(1);
});
it("keeps the timeline as the only view for a binary one-off task", () => {
	const f = fixture();
	f.habits[0] = { ...routine, schedule: { type: "once", date: mon } };
	expect(report(f).chart).toBeNull();
});
it("uses real calendar boundaries and clips the current month before today", () => {
	const f = fixture();
	const chart = (kind: "month" | "quarter" | "year") =>
		report(f, { kind, from: mon, to: "2027-01-05" }, "2027-01-05").chart!;
	const quarter = chart("quarter");
	expect(quarter.compliance.points[0]).toMatchObject({ from: mon, to: sat });
	expect(quarter.compliance.points.at(-1)).toMatchObject({
		from: "2027-01-03",
		to: "2027-01-04",
	});
	const year = chart("year");
	expect(year.compliance.points.map((p) => [p.from, p.to])).toEqual([
		[mon, "2026-12-31"],
		["2027-01-01", "2027-01-04"],
	]);
	expect(chart("month").compliance.points).toHaveLength(29);
});
