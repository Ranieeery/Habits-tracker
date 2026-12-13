import { expect, it } from "vitest";
import type { Habit, OccurrenceException } from "@habits/contracts";
import { changeException, exceptionAt, exceptionDate } from "./exception.ts";
import { applyMutation, newHabit, syncState } from "./sync.ts";
import { dayItems, pendingTodayCount, todayView } from "./overdue.ts";
import { summarizeYear } from "./views.ts";
import { selectDigestContent } from "./digest.ts";
import { NO_RESCHEDULES, rescheduleIndex } from "./reschedule-index.ts";
import { managementLists } from "./management.ts";
import { checkReschedule, checkRescheduleUndo } from "./reschedule.ts";
const opts = { timeZone: "America/Sao_Paulo", reschedules: NO_RESCHEDULES };
const date = "2026-01-01",
	tomorrow = "2026-01-02";
const habit = newHabit(
	{
		id: "h",
		name: "Ler",
		start_date: date,
		schedule: { type: "once", date },
		sort_key: "a0",
	},
	1
);
const missed: OccurrenceException = {
	date,
	kind: "missed",
	reason: "Consulta",
};
const excused: OccurrenceException = { date, kind: "excused" };
const record = (exception: OccurrenceException) => ({
	date: exception.date,
	exception,
	expected: null,
});
const undo = (expected: OccurrenceException) => ({
	date: expected.date,
	exception: null,
	expected,
});
const decide = (h: Habit, decision: OccurrenceException) =>
	changeException(h, record(decision), date, opts, [], 2)!;
const year = (h: Habit) =>
	summarizeYear([h], [], { ...opts, today: tomorrow, year: 2026 });
for (const decision of [missed, excused]) {
	it(
		decision.kind +
			" resolves the day without a completion and undo restores counts",
		() => {
			const next = decide(habit, decision);
			const view = dayItems(todayView([next], [], date, opts));
			expect(view.items).toEqual([]);
			expect(view.exceptions).toEqual([next]);
			expect(view.progress).toEqual({
				possible: decision === missed ? 1 : 0,
				completed: 0,
			});
			expect(year(next)).toEqual(decision === missed ? year(habit) : []);
			expect(todayView([next], [], tomorrow, opts).overdue).toEqual([]);
			expect(pendingTodayCount([next], [], date, opts)).toBe(0);
			expect(selectDigestContent([next], [], date, opts).todayPending).toBe(0);
			const restored = changeException(
				next,
				undo(decision),
				tomorrow,
				opts,
				[],
				3
			)!;
			expect(year(restored)).toEqual(year(habit));
			const row = dayItems(todayView([restored], [], tomorrow, opts)).items[0]!;
			expect(exceptionDate(row, tomorrow)).toBe(date);
		}
	);
	it(decision.kind + " closes the due task and puts it in History", () => {
		const deadline = decide(
			{ ...habit, schedule: { type: "deadline", due_date: date } },
			decision
		);
		expect(todayView([deadline], [], date, opts).deadline).toEqual([]);
		expect(
			managementLists({
				habits: [deadline],
				firsts: {},
				today: date,
				options: opts,
			}).history[0]?.status
		).toBe(decision.kind);
	});
}
it("rejects stale undos, checked dates, tomorrow, out-of-window dates, pauses and unscheduled dates", () => {
	const h = decide(habit, missed);
	expect(
		changeException(h, undo({ ...missed, reason: "Outra" }), date, opts, [], 2)
	).toBeNull();
	expect(
		changeException(habit, record(missed), date, opts, [date], 2)
	).toBeNull();
	for (const today of ["2025-12-31", "2026-02-01"])
		expect(
			changeException(habit, record(excused), today, opts, [], 2)
		).toBeNull();
	expect(
		changeException(
			habit,
			record({ ...missed, date: tomorrow }),
			tomorrow,
			opts,
			[],
			2
		)
	).toBeNull();
	expect(
		changeException(
			{
				...habit,
				lifecycle: {
					end_date: null,
					pauses: [{ start_date: date, resume_date: tomorrow }],
				},
			},
			record(excused),
			date,
			opts,
			[],
			2
		)
	).toBeNull();
});
it("replays decisions independently and rejects a conflicting completion", () => {
	const h: Habit = {
		...habit,
		schedule: { type: "interval", anchor_date: date, every: 1 },
	};
	const state = syncState([h], [], []);
	const ctx = { today: tomorrow, now: 3, newId: () => "c" };
	const mutation = {
		type: "exception.set" as const,
		mutation_id: "m",
		created_at: 2,
		habit_id: "h",
		change: record(missed),
	};
	expect(applyMutation(state, mutation, ctx).status).toBe("applied");
	expect(
		applyMutation(
			state,
			{ ...mutation, change: record({ ...excused, date: tomorrow }) },
			ctx
		).status
	).toBe("applied");
	expect(
		applyMutation(
			state,
			{ ...mutation, type: "completion.set", date, id: "c", completed: true },
			ctx
		).status
	).toBe("rejected");
	expect(
		applyMutation(state, { ...mutation, change: undo(missed) }, ctx).status
	).toBe("applied");
	expect(exceptionAt(state.habits.get("h")!, tomorrow)).toEqual({
		...excused,
		date: tomorrow,
	});
});
it("uses the moved date and requires undoing its decision before moving again", () => {
	const row = {
		id: "r",
		habit_id: "h",
		original_date: date,
		from_date: date,
		to_date: tomorrow,
		sequence: 1,
		deleted_at: null,
	};
	const options = { ...opts, reschedules: rescheduleIndex([row], []) };
	expect(
		changeException(habit, record(missed), tomorrow, options, [], 2)
	).toBeNull();
	const h = changeException(
		habit,
		record({ ...excused, date: tomorrow }),
		tomorrow,
		options,
		[],
		2
	)!;
	expect(
		checkRescheduleUndo({ habit: h, rows: [row], row, today: date })
	).not.toBeNull();
	expect(
		checkReschedule({
			habit: h,
			rows: [row],
			completedDates: [],
			today: tomorrow,
			request: {
				original_date: date,
				from_date: tomorrow,
				to_date: "2026-01-03",
				sequence: 2,
			},
		})
	).not.toBeNull();
});
