import type { Habit, InsightFacts } from "@habits/contracts";
import { describe, expect, it } from "vitest";
import { addDays, diffInDays } from "./dates.ts";
import {
	filterInsightRows,
	insightDetail,
	insightDetailFilters,
	insightDetailWindows,
	insightWeeklyRows,
	type InsightDetailPeriod,
} from "./insight-detail.ts";
import { scheduleEdit } from "./schedule-history.ts";
import { applyHabitChanges, newHabit } from "./sync.ts";

const sun = "2026-12-06";
const mon = "2026-12-07";
const tue = "2026-12-08";
const sat = "2026-12-12";
const today = "2026-12-13";
const timeZone = "America/Sao_Paulo";
const habitId = "reader";
const week = { from: sun, to: sat };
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

function facts(...habits: Habit[]): InsightFacts {
	return {
		habits,
		completions: [],
		reschedules: [],
		merges: [],
		goalStates: [],
		goalEntries: [],
		weeklyEntries: [],
		weeklyRoutines: [],
	};
}
function done(date: string) {
	return { habit_id: habitId, date, deleted_at: null };
}
function detail(
	current: InsightFacts,
	period: InsightDetailPeriod = week,
	previous: InsightFacts | null = null
) {
	return insightDetail(
		{ current, previous },
		{ habitId, today, timeZone, period }
	)!;
}

describe("individual insight detail", () => {
	it.each([4, 12] as const)(
		"loads %i weeks through yesterday plus today's open obligations",
		(weeks) => {
			const { current, previous } = insightDetailWindows(weeks, today);
			expect(current).toEqual({ from: addDays(today, -weeks * 7), to: today });
			expect(previous?.to).toBe(addDays(current.from, -1));
			expect(diffInDays(previous!.from, previous!.to) + 1).toBe(weeks * 7);
		}
	);

	it("keeps only the selected item and compares displayed rates without scoring today", () => {
		const h = { ...routine, start_date: "2026-01-01" };
		const f = facts(h, { ...h, id: "another" });
		f.completions = [sun, mon, tue, "2026-12-09"].map(done);
		const older = facts(h);
		older.completions = ["2026-12-01", "2026-12-02", "2026-12-03"].map(done);
		const result = detail(f, { from: sun, to: "2026-12-10" }, older);
		expect(result.current).toContain("80%");
		expect(result.previous).toContain("60%");
		expect(result.change).toContain("+20");
		expect(result.rows.map((r) => r.filter)).toEqual([
			"missed",
			"done",
			"done",
			"done",
			"done",
		]);
		expect(result.pending).toEqual([]);
		const rolling = detail(f, 4);
		expect(rolling.pending).toMatchObject([{ date: today, weekly: false }]);
		expect(rolling.rows).toHaveLength(28);
		expect(rolling.rows[0]?.date).toBe(sat);
		expect(rolling.rows.at(-1)?.date).toBe("2026-11-15");
	});

	it("distinguishes zero from unavailable history and never substitutes another habit", () => {
		const f = facts(routine);
		const result = detail(f);
		expect(result.current).toContain("0%");
		expect(result.change).toBeNull();
		expect(result.previous).not.toContain("0%");
		expect(detail(facts({ ...routine, id: "someone-else" }))).toBeNull();
		expect(detail(facts({ ...routine, deleted_at: 1 }))).toBeNull();
	});

	it("keeps the archived schedule when a manual task label overrides the kind", () => {
		const current = facts({
			...routine,
			archived_at: Date.parse("2026-12-13T14:00:00Z"),
		});
		current.completions = [done(mon)];
		const options = { habitId, today, timeZone, period: week };
		const labeled = insightDetail(
			{ current, previous: null },
			{ ...options, classification: "task" }
		);
		const original = detail(current);
		expect(labeled?.kind).toBe("task");
		expect(labeled?.rows).toEqual(original.rows);
		expect(labeled?.current).toBe(original.current);
		expect(original.rows).toHaveLength(7);
	});

	it("explains exclusions and preserves the full filter vocabulary", () => {
		expect(insightDetailFilters.map((f) => f.id)).toEqual([
			"all",
			"done",
			"missed",
			"recovered",
			"excluded",
		]);
		const f = facts({
			...routine,
			exceptions: [
				{ date: sun, kind: "missed" },
				{ date: mon, kind: "excused" },
			],
			lifecycle: {
				end_date: null,
				pauses: [{ start_date: tue, resume_date: today }],
			},
		});
		const { rows } = detail(f);
		expect(rows.filter((r) => r.filter === "missed")).toMatchObject([
			{ date: sun },
		]);
		expect(rows.filter((r) => r.filter === "excluded")).toHaveLength(6);
		expect(rows.find((r) => r.date === mon)?.result).toMatch(/dispens/i);
		expect(rows.find((r) => r.date === tue)?.result).toMatch(/paus/i);
	});

	it("traces a postponed occurrence and its recovery across report boundaries", () => {
		const f = facts({
			...routine,
			schedule: { type: "monthly_days", days: [6] },
		});
		f.reschedules = [
			{
				id: "move",
				habit_id: habitId,
				sequence: 1,
				created_at: 1,
				updated_at: 1,
				deleted_at: null,
				original_date: sun,
				from_date: sun,
				to_date: mon,
			},
		];
		f.completions = [done(tue)];
		const due = detail(f, { from: mon, to: mon }).rows;
		expect(due).toMatchObject([{ date: mon, filter: "missed" }]);
		expect(due[0]!.notes.join(" ")).toContain("06/12");
		expect(due[0]!.notes.join(" ")).toContain("08/12");
		const recovered = detail(f, { from: tue, to: tue }).rows;
		expect(recovered).toMatchObject([{ date: tue, filter: "recovered" }]);
		expect(recovered[0]!.notes.join(" ")).toContain("07/12");
	});

	it("prioritizes a deadline timeline with a single early fulfillment", () => {
		const f = facts({
			...routine,
			schedule: { type: "deadline", due_date: sat },
		});
		f.completions = [done(mon), done(tue)];
		const result = detail(f);
		expect(result.kind).toBe("task");
		const timeline = result.timeline.join(" ");
		for (const date of ["06/12", "07/12", "12/12"])
			expect(timeline).toContain(date);
		expect(result.rows).toMatchObject([{ date: mon, filter: "done" }]);
	});

	it("uses the historical target and schedule in each row instead of today's rule", () => {
		const h = applyHabitChanges(
			routine,
			{
				schedule: { type: "weekdays", days: [2] },
				schedule_edit: scheduleEdit(routine, tue, false),
			},
			2,
			tue
		).habit;
		const f = facts(h);
		const goal = {
			type: "quantity",
			unit: "páginas",
			target: 20000,
			step: 1000,
		} as const;
		f.goalStates = [
			{
				habit_id: habitId,
				revision: 3,
				history: [
					{ id: "v1", effective_date: sun, goal },
					{ id: "v2", effective_date: tue, goal: { ...goal, target: 30000 } },
				],
			},
		];
		f.goalEntries = [
			{
				delta: 10500,
				mutation: {
					type: "progress.add",
					habit_id: habitId,
					origin_date: mon,
					date: mon,
					amount: 10500,
					goal_version_id: "v1",
					created_at: 1,
					mutation_id: "entry",
				},
			},
		];
		const result = detail(f);
		expect(result.rows.map((r) => r.date)).toEqual([tue, mon, sun]);
		expect(result.changes.join(" ")).toContain("08/12");
		const text = result.rows.map((r) => [r.result, ...r.notes].join(" "));
		expect(text[0]).toMatch(/30 páginas/);
		expect(text[1]).toMatch(/20 páginas/);
		expect(text[1]).toContain("10,5");
	});

	it("filters a recovery separately from the missed obligation and restores the original order", () => {
		const f = facts({ ...routine, schedule: { type: "once", date: sun } });
		f.completions = [done(mon)];
		const { rows } = detail(f);
		expect(filterInsightRows(rows, "done")).toEqual([]);
		expect(filterInsightRows(rows, "recovered")).toMatchObject([{ date: mon }]);
		expect(filterInsightRows(rows, "missed")).toMatchObject([{ date: sun }]);
		expect(filterInsightRows(rows, "all").map((r) => r.date)).toEqual([
			mon,
			sun,
		]);
	});

	function training() {
		const f = facts();
		f.weeklyRoutines = [
			{
				id: habitId,
				name: "Treino",
				description: "",
				sort_key: "a0",
				start_date: sun,
				archived_at: null,
				deleted_at: null,
				created_at: 1,
				updated_at: 1,
				lifecycle: { end_date: null, pauses: [] },
				quick_step: null,
				revision: 3,
				history: [
					{
						id: "version",
						effective_date: sun,
						goal: { type: "sessions", target: 2 },
					},
				],
			},
		];
		f.weeklyEntries = [mon, tue].map((date) => ({
			delta: 1,
			mutation: {
				type: "weekly.add" as const,
				date,
				amount: 1,
				habit_id: habitId,
				week_start: sun,
				goal_version_id: "version",
				created_at: 1,
				mutation_id: date,
			},
		}));
		return f;
	}

	it("uses Saturday to select a full week and keeps the current week outside the score", () => {
		const f = training();
		const result = detail(f, { from: sat, to: today });
		expect(result.kind).toBe("weekly");
		expect(result.current).toContain("100%");
		expect(result.rows).toMatchObject([
			{ date: sun, end: sat, filter: "done", weekly: true },
		]);
		expect(result.pending).toMatchObject([{ date: today, weekly: true }]);
		f.weeklyRoutines[0]!.lifecycle.pauses = [
			{ start_date: "2026-12-09", resume_date: sat },
		];
		const partial = detail(f);
		expect(partial.rows).toMatchObject([{ filter: "excluded" }]);
		expect(partial.current).not.toContain("100%");
	});

	it("keeps a paused open week out of pending items despite a remaining session", () => {
		const current = training();
		current.weeklyEntries.pop();
		current.weeklyRoutines[0]!.lifecycle.pauses = [
			{ start_date: tue, resume_date: sat },
		];
		const result = insightDetail(
			{ current, previous: null },
			{ period: 4, today: tue, timeZone, habitId }
		)!;
		expect(result.pending).toEqual([]);
		expect(result.rows).toMatchObject([{ date: sun, filter: "excluded" }]);
		expect(result.rows[0]!.notes.join(" ")).toContain("1 sessão");
	});

	it("shows a goal already met this week outside the score and no longer pending", () => {
		const current = training();
		const result = insightDetail(
			{ current, previous: null },
			{ period: 4, today: tue, timeZone, habitId }
		)!;
		expect(result.pending).toHaveLength(0);
		const excluded = filterInsightRows(result.rows, "excluded");
		expect(excluded).toMatchObject([{ date: sun, end: sat, weekly: true }]);
		expect(excluded[0]!.notes.join(" ")).toMatch(/fora da taxa/i);
		expect(result.current).toBe("Sem dados");
	});

	it.each([4, 12] as const)(
		"moves the closing Saturday between %i-week summaries and distinguishes 0 from no sample",
		(weeks) => {
			const { weeklyRoutines, weeklyEntries } = training();
			const rows = (anchor: string) =>
				insightWeeklyRows(weeklyRoutines, weeklyEntries, anchor, weeks);
			expect(rows(today)).toMatchObject([
				{
					habit: { id: habitId },
					current: { completed: 1, possible: 1, ratio: 1 },
					previous: { completed: 0, possible: 0, ratio: null },
				},
			]);
			expect(rows(addDays(today, weeks * 7))).toMatchObject([
				{
					current: { completed: 0, possible: weeks, ratio: 0 },
					previous: { completed: 1, possible: 1, ratio: 1 },
				},
			]);
		}
	);
});
