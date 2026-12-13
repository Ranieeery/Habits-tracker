import { todayIn } from "./window.ts";
import { dayItems, pendingTodayCount } from "./overdue.ts";
import { selectDigestContent } from "./digest.ts";
import { previewDayView } from "./preview.ts";
import type { Habit, Schedule } from "@habits/contracts";
import { it, expect, describe } from "vitest";
import {
	scheduleAt,
	scheduleEdit,
	scheduleEditConflict,
	firstForSchedule,
} from "./schedule-history.ts";
import { scheduleImpact, scheduleImpactText } from "./schedule-impact.ts";
import {
	applyHabitChanges,
	newHabit,
	applyMutation,
	syncState,
} from "./sync.ts";
import { isHabitPossibleOn } from "./schedule.ts";
import { summarizeYear, dayView } from "./views.ts";
import { todayView } from "./overdue.ts";
import { habitStreaks } from "./streaks.ts";
import { insightPeriods, weeklyTrend, yearHighlights } from "./insights.ts";
import { pauseRoutine, resumeRoutine, setRoutineEnd } from "./lifecycle.ts";
import { NO_RESCHEDULES, rescheduleIndex } from "./reschedule-index.ts";
const opts = { timeZone: "America/Sao_Paulo", reschedules: NO_RESCHEDULES };
const daily: Schedule = {
	type: "interval",
	every: 1,
	anchor_date: "2025-12-27",
};
const monday: Schedule = { type: "weekdays", days: [1] };
const base = newHabit(
	{
		id: "h",
		name: "Ler",
		schedule: daily,
		start_date: "2025-12-27",
		sort_key: "a0",
	},
	1
);
const today = "2026-01-08";
const yesterday = "2026-01-07";
const done = (date: string) => ({ habit_id: "h", date, deleted_at: null });
const change = (
	habit: Habit,
	schedule: Schedule,
	from = today,
	retroactive = false
) =>
	applyHabitChanges(
		habit,
		{ schedule, schedule_edit: scheduleEdit(habit, from, retroactive) },
		2,
		from
	).habit;
describe("effective schedules", () => {
	it("retains heatmap, streaks and insights through pauses, end and resumption", () => {
		const first = {
			...base,
			lifecycle: pauseRoutine(base, "2025-12-30", "2026-01-03"),
		};
		const next = change(first, monday);
		const closed = {
			...next,
			lifecycle: setRoutineEnd(next, "2026-01-11", today),
		};
		const resumed = {
			...closed,
			lifecycle: resumeRoutine(closed, "2026-01-17"),
		};
		const completed = ["2025-12-28", "2026-01-04", "2026-01-05", "2026-01-07"];
		const snapshot = (habit: Habit) => {
			const rows = [2025, 2026].flatMap((year) =>
				summarizeYear([habit], completed.map(done), {
					...opts,
					year,
					today: yesterday,
				})
			);
			return {
				rows,
				trend: weeklyTrend(rows, yesterday),
				insights: insightPeriods(rows, today, 4),
				highlights: yearHighlights(rows, yesterday, 2026),
				streaks: habitStreaks(habit, completed, yesterday, opts),
			};
		};
		expect(snapshot(resumed)).toEqual(snapshot(first));
		expect(isHabitPossibleOn(resumed, "2026-01-12", opts)).toBe(false);
		expect(isHabitPossibleOn(resumed, "2026-01-19", opts)).toBe(true);
		expect(isHabitPossibleOn(resumed, today, opts)).toBe(false);
		expect(isHabitPossibleOn(resumed, yesterday, opts)).toBe(true);
	});
	it("coalesces same-day changes and preserves an older offline effective date", () => {
		const one = change(base, monday);
		const two = change(one, { type: "weekdays", days: [3] });
		expect(two.schedule_history).toEqual([{ before: today, schedule: daily }]);
		const changes = {
			schedule: daily,
			schedule_edit: scheduleEdit(two, "2026-01-12"),
		};
		const state = syncState([two], []);
		const ctx = { now: 3, today: "2026-01-14", newId: () => "id" };
		const mutation = {
			type: "schedule.update" as const,
			changes,
			mutation_id: "a",
			created_at: 1,
			habit_id: "h",
		};
		expect(applyMutation(state, mutation, ctx).status).toBe("applied");
		const result = state.habits.get("h")!;
		expect(scheduleAt(result, yesterday)).toEqual(daily);
		expect(scheduleAt(result, "2026-01-11")).toEqual(two.schedule);
		expect(scheduleAt(result, "2026-01-12")).toEqual(daily);
		expect(applyMutation(state, mutation, ctx).status).toBe("rejected");
		expect(scheduleEditConflict(two, changes, today)).toBe(true);
		expect(change(two, daily, today, true).schedule_history).toEqual([]);
	});
	it("previews only elapsed dates, respects pauses, and retains completed dates after a correction", () => {
		const h = {
			...base,
			lifecycle: pauseRoutine(base, "2026-01-01", "2026-01-03"),
		};
		const impact = scheduleImpact(h, monday, today, opts);
		expect(impact).toMatchObject({
			before: 10,
			after: 2,
			added: 0,
			removed: 8,
		});
		expect(scheduleImpactText(impact)).toContain("27/12/2025");
		const corrected = change(h, monday, today, true);
		expect(
			dayView([corrected], [done(yesterday)], yesterday, opts)
				.completed_habit_ids
		).toEqual(["h"]);
		expect(dayView([corrected], [], yesterday, opts).possible_habits).toEqual(
			[]
		);
	});
	it("keeps historical postponements when switching to a different pattern", () => {
		const h = {
			...base,
			schedule: { type: "monthly_days" as const, days: [1] },
		};
		const options = {
			...opts,
			reschedules: rescheduleIndex(
				[
					{
						id: "r",
						habit_id: "h",
						original_date: "2026-01-01",
						from_date: "2026-01-01",
						to_date: "2026-01-04",
						sequence: 1,
						deleted_at: null,
					},
				],
				[]
			),
		};
		const next = change(h, monday);
		expect(isHabitPossibleOn(next, "2026-01-01", options)).toBe(false);
		expect(isHabitPossibleOn(next, "2026-01-04", options)).toBe(true);
		expect(todayView([next], [], today, options).overdue).toEqual([]);
	});
	it("does not use old routine checks to settle a deadline or lose a previous deadline's first completion", () => {
		const deadline = change(base, { type: "deadline", due_date: "2026-01-11" });
		const prior = done("2026-01-06");
		expect(todayView([deadline], [prior], today, opts).deadline).toHaveLength(
			1
		);
		const first = "2026-01-09";
		const later = change(deadline, monday, "2026-01-12");
		const checks = [prior, done(first)];
		expect(
			firstForSchedule(
				later,
				first,
				checks.map((c) => c.date)
			)
		).toBe(first);
		expect(dayView([later], checks, first, opts).completed_habit_ids).toEqual([
			"h",
		]);
		expect(
			dayView([later], checks, "2026-01-11", opts).possible_habits
		).toEqual([]);
		expect(
			dayView([later], checks, prior.date, opts).completed_habit_ids
		).toEqual(["h"]);
		expect(
			summarizeYear([later], checks, {
				...opts,
				year: 2026,
				today: "2026-01-11",
			})
		).toEqual(
			summarizeYear([deadline], checks, {
				...opts,
				year: 2026,
				today: "2026-01-11",
			})
		);
	});
});

it("keeps earlier pauses and a closed gap when a routine becomes a task", () => {
	const routine = {
		...base,
		lifecycle: {
			end_date: "2026-01-05",
			pauses: [{ start_date: "2026-01-01", resume_date: "2026-01-04" }],
		},
	};
	const next = applyHabitChanges(
		routine,
		{
			schedule: { type: "once", date: "2026-01-10" },
			schedule_edit: scheduleEdit(routine, today),
			lifecycle: { end_date: null, pauses: [] },
		},
		3,
		today
	).habit;
	expect(
		summarizeYear([next], [], { ...opts, year: 2026, today: yesterday })
	).toEqual(
		summarizeYear([routine], [], { ...opts, year: 2026, today: yesterday })
	);
	expect(isHabitPossibleOn(next, "2026-01-10", opts)).toBe(true);
});

it("keeps preview, reminder, map and insights aligned at the inclusive end across New Year", () => {
	const instant = Date.parse("2026-01-01T02:30:00Z");
	const last = todayIn("America/Sao_Paulo", instant);
	const after = todayIn("Asia/Tokyo", instant);
	expect([last, after]).toEqual(["2025-12-31", "2026-01-01"]);
	const bounded = {
		...base,
		lifecycle: {
			end_date: last,
			pauses: [{ start_date: "2025-12-29", resume_date: last }],
		},
	};
	for (const [timeZone, date, possible] of [
		["America/Sao_Paulo", last, 1],
		["Asia/Tokyo", after, 0],
		["America/Sao_Paulo", "2025-12-30", 0],
	] as const) {
		const options = { ...opts, timeZone };
		const h = [bounded];
		expect(previewDayView(h, {}, date, options).possible_habits).toHaveLength(
			possible
		);
		expect(dayItems(todayView(h, [], date, options)).progress.possible).toBe(
			possible
		);
		expect(pendingTodayCount(h, [], date, options)).toBe(possible);
		expect(selectDigestContent(h, [], date, options).todayPending).toBe(
			possible
		);
	}
	const checks = [done("2025-12-30"), done(last)];
	const before = summarizeYear([bounded], checks, {
		...opts,
		year: 2025,
		today: after,
	});
	expect(before.slice(-2)).toEqual([
		{ date: "2025-12-30", completed: 1, possible: 1 },
		{ date: last, completed: 1, possible: 1 },
	]);
	expect(
		summarizeYear([bounded], checks, { ...opts, year: 2026, today: after })
	).toEqual([]);
	const resumed = {
		...bounded,
		lifecycle: resumeRoutine(bounded, "2026-01-03"),
	};
	expect(
		insightPeriods(
			summarizeYear([resumed], checks, { ...opts, year: 2025, today: after }),
			after,
			4
		)
	).toEqual(insightPeriods(before, after, 4));
	expect(pendingTodayCount([resumed], checks, "2026-01-02", opts)).toBe(0);
	expect(pendingTodayCount([resumed], checks, "2026-01-03", opts)).toBe(1);
});
