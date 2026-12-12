import { RoutineLifecycle, type Habit } from "@habits/contracts";
import { describe, it, expect } from "vitest";
import {
	isValidLifecycle,
	pauseRoutine,
	resumeRoutine,
	routineStatus,
	setRoutineEnd,
} from "./lifecycle.ts";
import {
	applyHabitChanges,
	applyMutation,
	newHabit,
	syncState,
} from "./sync.ts";
import {
	nextOccurrence,
	occurrencesBetween,
	isHabitPossibleOn,
} from "./schedule.ts";
import { NO_RESCHEDULES } from "./reschedule-index.ts";
import { selectDigestContent } from "./digest.ts";
import { dayView } from "./views.ts";

const opts = { timeZone: "America/Sao_Paulo", reschedules: NO_RESCHEDULES };
const base = newHabit(
	{
		id: "h",
		name: "Ler",
		start_date: "2026-01-01",
		sort_key: "a0",
		schedule: { type: "interval", every: 1, anchor_date: "2026-01-01" },
	},
	1
);
const start = "2026-01-03";
const resume = "2026-01-07";
const now = Date.parse("2026-01-03T12:00:00Z");

describe("routine lifecycle", () => {
	it("keeps paused days out of the denominator and resumes on the chosen day", () => {
		const paused = { ...base, lifecycle: pauseRoutine(base, start, resume) };
		expect(routineStatus(paused, "2025-12-31")).toBe("scheduled");
		expect(routineStatus(paused, start)).toBe("paused");
		expect(routineStatus(paused, resume)).toBe("active");
		expect(dayView([paused], [], start, opts).possible_habits).toEqual([]);
		expect(nextOccurrence(paused, start, opts)).toBe(resume);
		expect(occurrencesBetween(paused, "2026-01-02", resume, opts)).toEqual([
			"2026-01-02",
			resume,
		]);
		expect(selectDigestContent([paused], [], start, opts).todayPending).toBe(0);
		expect(() => pauseRoutine(base, start, start)).toThrow();
		expect(() => pauseRoutine(paused, start, resume)).toThrow();
		expect(resumeRoutine(paused, start).pauses).toEqual([]);
		expect(resumeRoutine(paused, "2026-01-05").pauses).toEqual([
			{ start_date: start, resume_date: "2026-01-05" },
		]);
	});
	it("preserves completed pauses and gaps across multiple cycles", () => {
		const ended = { ...base, lifecycle: setRoutineEnd(base, start, start) };
		expect(routineStatus(ended, "2026-01-04")).toBe("ended");
		const extended = {
			...base,
			lifecycle: setRoutineEnd(ended, "2026-01-08", resume),
		};
		expect(occurrencesBetween(extended, start, "2026-01-10", opts)).toEqual([
			start,
			resume,
			"2026-01-08",
		]);
		const resumed = {
			...base,
			lifecycle: resumeRoutine(extended, "2026-01-11"),
		};
		expect(occurrencesBetween(resumed, start, "2026-01-11", opts)).toEqual([
			start,
			resume,
			"2026-01-08",
			"2026-01-11",
		]);
	});
	it("never reintroduces old reminders after a break, including overlapping vacation and end", () => {
		const monthly: Habit = {
			...base,
			schedule: { type: "monthly_days", days: [2] },
		};
		expect(selectDigestContent([monthly], [], start, opts).overdue).toEqual([
			"Ler",
		]);
		const paused = {
			...monthly,
			lifecycle: pauseRoutine(monthly, start, "2026-01-15"),
		};
		const ended = { ...paused, lifecycle: setRoutineEnd(paused, start, start) };
		expect(selectDigestContent([ended], [], resume, opts).overdue).toEqual([]);
		const resumed = { ...ended, lifecycle: resumeRoutine(ended, resume) };
		expect(resumed.lifecycle.pauses).toEqual([
			{ start_date: start, resume_date: resume },
		]);
		expect(selectDigestContent([resumed], [], resume, opts).overdue).toEqual(
			[]
		);
	});
	it("validates pause order and periods at the sync boundary", () => {
		const pause = { start_date: start, resume_date: resume };
		expect(
			RoutineLifecycle.safeParse({ end_date: null, pauses: [pause, pause] })
				.success
		).toBe(false);
		expect(
			isValidLifecycle({
				...base,
				lifecycle: { end_date: "2025-12-31", pauses: [] },
			})
		).toBe(false);
		const lifecycle = pauseRoutine(base, start, resume);
		const state = syncState([{ ...base, lifecycle }], []);
		const update = {
			type: "habit.update" as const,
			created_at: now,
			mutation_id: "m",
			habit_id: base.id,
		};
		const context = { now, newId: () => "unused" };
		expect(
			applyMutation(state, { ...update, changes: { name: "Novo" } }, context)
		).toMatchObject({ status: "applied" });
		expect(
			applyMutation(
				state,
				{
					...update,
					type: "lifecycle.update",
					changes: {
						expected_lifecycle: null,
						lifecycle: { end_date: start, pauses: [] },
					},
				},
				context
			)
		).toMatchObject({ status: "rejected", error: { code: "conflict" } });
		expect(state.habits.get(base.id)).toMatchObject({
			name: "Novo",
			lifecycle,
		});
	});
	it("reopens the same cancelled task without reinterpreting old archives", () => {
		for (const schedule of [
			{ type: "once", date: start },
			{ type: "deadline", due_date: start },
		] as const) {
			const task = { ...base, schedule };
			expect(
				isHabitPossibleOn({ ...task, archived_at: now }, start, opts)
			).toBe(true);
			const cancelled = applyHabitChanges(task, { archived: true }, now).habit;
			expect(isValidLifecycle(cancelled)).toBe(true);
			expect(isHabitPossibleOn(cancelled, start, opts)).toBe(false);
			const reopened = applyHabitChanges(
				cancelled,
				{ archived: false },
				now + 1
			).habit;
			expect(reopened.id).toBe(task.id);
			expect(isHabitPossibleOn(reopened, start, opts)).toBe(true);
		}
	});
});
