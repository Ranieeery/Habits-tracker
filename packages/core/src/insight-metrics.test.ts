import type { Habit, InsightFacts, WeeklyGoal } from "@habits/contracts";
import { it, expect } from "vitest";
import { rescheduleIndex } from "./reschedule-index.ts";
import { annualComparison } from "./annual-comparison.ts";
import { weeklyReview } from "./weekly-review.ts";
import { summarizeMergedYear } from "./merged-history.ts";
import { insightMetrics } from "./insight-metrics.ts";
const sun = "2026-12-06",
	mon = "2026-12-07",
	tue = "2026-12-08",
	sat = "2026-12-12",
	next = "2026-12-13";
const span = { from: sun, to: sat, today: next, timeZone: "America/Sao_Paulo" };
const base = { created_at: 1, updated_at: 1, deleted_at: null };
function habit(id: string, extra: Partial<Habit> = {}): Habit {
	return {
		...base,
		id,
		name: id,
		description: "",
		sort_key: "",
		archived_at: null,
		start_date: sun,
		schedule: { type: "weekdays", days: [0, 1, 2, 3, 4, 5, 6] },
		...extra,
	};
}
function facts(...habits: Habit[]): InsightFacts {
	return {
		habits,
		completions: [],
		reschedules: [],
		merges: [],
		goalStates: [],
		goalEntries: [],
		weeklyRoutines: [],
		weeklyEntries: [],
	};
}
function done(habit_id: string, date: string) {
	return { habit_id, date, deleted_at: null };
}
function week(f: InsightFacts, goal: WeeklyGoal) {
	f.weeklyRoutines.push({
		...base,
		id: "w",
		name: "Study",
		description: "",
		sort_key: "",
		start_date: sun,
		lifecycle: { end_date: null, pauses: [] },
		archived_at: null,
		revision: 1,
		quick_step: null,
		history: [{ id: "v", effective_date: sun, goal }],
	});
}
function addWeek(f: InsightFacts, date: string, amount: number) {
	f.weeklyEntries.push({
		mutation: {
			type: "weekly.add",
			date,
			amount,
			habit_id: "w",
			goal_version_id: "v",
			week_start: sun,
			mutation_id: String(f.weeklyEntries.length),
			created_at: 1,
		},
		delta: amount,
	});
}
function pages(f: InsightFacts) {
	f.goalStates.push({
		habit_id: "p",
		revision: 1,
		history: [
			{
				id: "v",
				effective_date: sun,
				goal: { type: "quantity", unit: "páginas", target: 20000, step: 1000 },
			},
		],
	});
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
			type: "progress.add",
			date,
			amount,
			habit_id: "p",
			goal_version_id,
			origin_date,
			mutation_id: String(f.goalEntries.length),
			created_at: 1,
		},
		delta: amount,
	});
}
it("reconciles 4/5 planned, 5/6 on the map and a distinct 3/3 week", () => {
	const f = facts(
		...["a", "b", "c", "d", "e"].map((id) => habit(id)),
		habit("late", { schedule: { type: "once", date: sun } })
	);
	f.completions = ["a", "b", "c", "d", "late"].map((id) => done(id, mon));
	week(f, { type: "days", target: 3 });
	for (const date of [sun, mon, tue]) {
		const n = f.weeklyEntries.length;
		f.weeklyEntries.push({
			mutation: {
				type: "weekly.mark",
				date,
				marked: true,
				expected_revision: n,
				habit_id: "w",
				goal_version_id: "v",
				week_start: sun,
				mutation_id: String(n),
				created_at: 1,
			},
			delta: 1,
		});
	}
	const m = insightMetrics(f, { ...span, from: mon, to: mon });
	expect(m.activity).toMatchObject({ completed: 5, possible: 6 });
	expect(m.planned).toMatchObject({ completed: 4, possible: 5 });
	expect(m.recoveries).toMatchObject([{ dueDate: sun, date: mon }]);
	expect(m.weekly.ratio).toBeNull();
	expect(m.weeklyDaysWithProgress).toBe(1);
	const w = insightMetrics(f, { ...span, from: sat, habitIds: ["w"] });
	expect(w.weekly).toEqual({ completed: 1, possible: 1, ratio: 1 });
	expect(w.values).toMatchObject([{ mode: "days", total: 3, average: 3 }]);
	expect(w.weeklyDaysWithProgress).toBe(0);
	expect(w.weeklyTrackedDays).toBe(1);
	expect(w.activity.ratio).toBeNull();
	const open = insightMetrics(f, { ...span, today: tue });
	expect(open.weeks[0]?.summary.phase).toBe("open");
	expect(open.weekly.ratio).toBeNull();
	expect(open.days).toHaveLength(3);
	expect(open.planned.possible).toBe(11);
	expect(open.days.at(-1)?.planned.possible).toBe(5);
});
it("groups 0, 10, 30 pages and starts a new series when the unit changes", () => {
	const f = facts(habit("p"));
	pages(f);
	add(f, mon, 10000);
	add(f, tue, 30000);
	const wed = "2026-12-09";
	f.goalStates[0]!.history.push({
		id: "v2",
		effective_date: wed,
		goal: { type: "quantity", unit: "km", target: 5000, step: 500 },
	});
	add(f, wed, 2500, wed, "v2");
	f.completions = [done("p", tue)];
	const m = insightMetrics(f, { ...span, to: wed });
	expect(m.values).toEqual(
		expect.arrayContaining([
			expect.objectContaining({
				unit: "páginas",
				total: 40000,
				average: 40000 / 3,
				positive: 2,
				possible: 3,
				ratio: 1 / 3,
			}),
			expect.objectContaining({
				unit: "km",
				average: 2500,
				possible: 1,
				ratio: 0,
			}),
		])
	);
});
it("attributes a late total to the moved occurrence and keeps its original miss after archive", () => {
	const f = facts(
		habit("p", {
			schedule: { type: "monthly_days", days: [6] },
			archived_at: Date.parse(next + "T18:00Z"),
		})
	);
	pages(f);
	f.reschedules = [
		{
			...base,
			id: "move",
			habit_id: "p",
			original_date: sun,
			from_date: sun,
			to_date: mon,
			sequence: 1,
		},
	];
	add(f, mon, 5000, sun);
	add(f, tue, 15000, sun);
	f.completions = [done("p", tue)];
	const m = insightMetrics(f, { ...span, to: mon });
	expect(m.occurrences).toMatchObject([
		{
			date: mon,
			originDate: sun,
			recoveredOn: tue,
			includesLaterProgress: true,
		},
		{ status: "postponed", movedTo: mon },
	]);
	expect(m.values).toMatchObject([{ positive: 1, average: 20000, ratio: 0 }]);
	const later = insightMetrics(f, { ...span, from: tue });
	expect(later.recoveries).toMatchObject([
		{ originDate: sun, dueDate: mon, total: 20000 },
	]);
	expect(later.values).toEqual([]);
	expect(later.planned.ratio).toBeNull();
});
it("deduplicates before the effective date, then only counts the primary and never widens a missing filter", () => {
	const f = facts(habit("a"), habit("b"), habit("c"));
	f.merges = [
		{
			id: "m",
			primaryId: "a",
			sourceIds: ["b"],
			effectiveDate: mon,
			startDate: sun,
		},
	];
	f.completions = [done("b", sun), done("b", mon)];
	const m = insightMetrics(f, { ...span, to: mon, habitIds: ["a"] });
	expect(m.activity).toEqual({ possible: 2, completed: 1, ratio: 0.5 });
	expect(m.dailyIds).toEqual(["a"]);
	expect(insightMetrics(f, { ...span, habitIds: ["b"] })).toMatchObject({
		unavailableIds: ["b"],
		activity: { ratio: null },
		occurrences: [],
	});
});
it("separates pauses, excuses and missed days and counts only the first early payment", () => {
	const f = facts(
		habit("h", {
			exceptions: [
				{ date: sun, kind: "missed" },
				{ date: mon, kind: "excused" },
			],
			lifecycle: {
				end_date: null,
				pauses: [{ start_date: tue, resume_date: next }],
			},
		}),
		habit("pay", { schedule: { type: "deadline", due_date: sat } })
	);
	f.completions = [done("pay", sun), done("pay", tue)];
	const m = insightMetrics(f, span);
	expect(m.activity).toEqual({ completed: 1, possible: 2, ratio: 0.5 });
	expect(m.occurrences.map((o) => o.status)).toEqual(
		expect.arrayContaining(["missed", "excused", "paused", "done"])
	);
	expect(m.recoveries).toEqual([]);
});
it("includes a zero week but excludes partial or excused weeks and updates after a reversal", () => {
	const f = facts();
	week(f, { type: "duration", target: 240, step: 20 });
	addWeek(f, sun, 230);
	addWeek(f, mon, 20);
	const two = { ...span, to: "2026-12-19", today: "2026-12-20" };
	expect(insightMetrics(f, two).values).toMatchObject([
		{ total: 250, average: 125, positive: 1, ratio: 0.5 },
	]);
	f.weeklyEntries.push({
		mutation: {
			type: "weekly.reverse",
			date: mon,
			entry_id: "1",
			habit_id: "w",
			goal_version_id: "v",
			week_start: sun,
			mutation_id: "2",
			created_at: 1,
		},
		delta: -20,
	});
	expect(insightMetrics(f, two).values).toMatchObject([
		{ total: 230, average: 115, ratio: 0 },
	]);
	f.weeklyEntries.push({
		mutation: {
			type: "weekly.excuse",
			excused: true,
			expected_revision: 3,
			habit_id: "w",
			goal_version_id: "v",
			week_start: sun,
			mutation_id: "3",
			created_at: 1,
		},
		delta: 0,
	});
	f.weeklyRoutines[0]!.lifecycle.end_date = next;
	expect(insightMetrics(f, two)).toMatchObject({
		values: [],
		weekly: { ratio: null },
		weeklyDaysWithProgress: 1,
	});
});

it("keeps an explicit recovery when the recurring policy is unavailable", () => {
	const f = facts(habit("p", { schedule: { type: "weekdays", days: [0] } }));
	pages(f);
	add(f, mon, 20000, sun);
	f.completions = [done("p", mon)];
	const m = insightMetrics(f, { ...span, today: mon });
	expect(m.planned).toMatchObject({ possible: 1, completed: 0 });
	expect(m.days.at(-1)).toMatchObject({
		date: mon,
		recovered: 1,
		planned: { possible: 0 },
	});
	expect(m.occurrences).toMatchObject([
		{ status: "recovered", originDate: sun, date: mon },
		{ actionable: false, recoveredOn: mon },
	]);
});
it("does not mark today's recovered obligation actionable or create an extra pending row", () => {
	const f = facts(habit("p", { schedule: { type: "once", date: sun } }));
	f.completions = [done("p", mon)];
	const m = insightMetrics(f, { ...span, today: mon });
	expect(m.occurrences).toMatchObject([
		{ status: "recovered", actionable: false },
		{ actionable: false, recoveredOn: mon },
	]);
});

it("reconciles the map, annual comparison and review after undoing a task merge or reusing the task", () => {
	const task = (id: string) =>
		habit(id, { name: "Relatório", schedule: { type: "once", date: sun } });
	const f = facts(task("primary"), task("source"));
	f.completions = [done("primary", sun), done("source", sun)];
	f.merges = [
		{
			id: "m",
			primaryId: "primary",
			sourceIds: ["source"],
			effectiveDate: mon,
			startDate: sun,
		},
	];
	const check = (expected: number) => {
		const current = { from: sun, to: sat };
		const map = summarizeMergedYear(
			f.habits,
			f.completions,
			{
				year: 2026,
				today: sat,
				timeZone: span.timeZone,
				reschedules: rescheduleIndex(f.reschedules, f.completions),
			},
			f.merges
		);
		expect(map.find((day) => day.date === sun)).toMatchObject({
			completed: expected,
			possible: expected,
		});
		const annual = annualComparison(
			{ current: f, previous: facts() },
			{ current, previous: { from: "2025-12-06", to: "2025-12-12" } },
			{ ...span, habitIds: [] }
		);
		expect(annual.sections[0]?.current.summary).toBe(
			expected + "/" + expected + " · 100%"
		);
		expect(weeklyReview(f, span).days[0]?.score).toBe(
			expected + "/" + expected
		);
	};
	check(1);
	f.merges = [];
	check(2);
	f.habits.push(task("new"));
	f.completions.push(done("new", sun));
	check(3);
});
it("keeps a recovery across New Year out of both planned numerators and removes its link on undo", () => {
	const due = "2026-12-31",
		date = "2027-01-01";
	const f = facts(habit("task", { schedule: { type: "once", date: due } }));
	f.completions = [done("task", date)];
	const read = (day: string) =>
		insightMetrics(f, {
			from: day,
			to: day,
			today: "2027-01-02",
			timeZone: span.timeZone,
		});
	expect(read(due).occurrences[0]).toMatchObject({
		done: false,
		recoveredOn: date,
	});
	expect(read(date).recoveries).toMatchObject([{ dueDate: due }]);
	expect(read(date).planned.possible).toBe(0);
	f.completions = [];
	expect(read(due).occurrences[0]?.recoveredOn).toBeNull();
	expect(read(date).recoveries).toEqual([]);
});
