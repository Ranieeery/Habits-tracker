import type { Habit, WeeklyGoal, WeeklyProgressEntry } from "@habits/contracts";
import { expect, it } from "vitest";
import { dayItems, todayView } from "./overdue.ts";
import { NO_RESCHEDULES, rescheduleIndex } from "./reschedule-index.ts";
import { newHabit } from "./sync.ts";
import { createWeeklyRoutine } from "./weekly-routine.ts";
import { weeklyAction } from "./weekly-view.ts";
import { widgetSummary, widgetExpiry } from "./widget.ts";

it.each([
	["UTC", "2026-12-31T23:59:59.999Z", "2027-01-01T00:00:00Z"],
	["America/New_York", "2026-03-08T05:00:00Z", "2026-03-09T04:00:00Z"],
	["America/New_York", "2026-11-01T04:00:00Z", "2026-11-02T05:00:00Z"],
	["Asia/Kathmandu", "2026-01-01T12:00:00Z", "2026-01-01T18:15:00Z"],
])("expires on the next civil day in %s from %s", (zone, now, expected) => {
	expect(widgetExpiry(zone, Date.parse(now))).toBe(Date.parse(expected));
});

const yesterday = "2026-12-25",
	today = "2026-12-26",
	tomorrow = "2026-12-27";
const options = { timeZone: "America/Sao_Paulo", reschedules: NO_RESCHEDULES };
const task = (id: string, date = today) =>
	newHabit(
		{
			id,
			name: "Privado",
			start_date: yesterday,
			schedule: { type: "once", date },
			sort_key: "a0",
		},
		1
	);
const done = (habit_id: string, date = today) => ({
	habit_id,
	date,
	deleted_at: null,
});
const summarize = (day: ReturnType<typeof todayView>) =>
	widgetSummary(day, [], []);

it("counts open rows rather than the gap in today's rate, independently of recoveries", () => {
	const habits: Habit[] = [
		task("done"),
		task("open"),
		task("partial"),
		{
			...task("miss"),
			exceptions: [{ date: today, kind: "missed", reason: "Pessoal" }],
		},
		task("late", yesterday),
	];
	const day = todayView(habits, [done("done")], today, options);
	expect(dayItems(day).progress).toEqual({ possible: 4, completed: 1 });
	expect(summarize(day)).toEqual({
		state: "pending",
		daily: 2,
		overdue: 1,
		weekly: 0,
	});
	const resolved = todayView(
		habits,
		["done", "open", "partial", "late"].map((id) => done(id)),
		today,
		options
	);
	expect(summarize(resolved)).toEqual({
		state: "resolved",
		daily: 0,
		overdue: 0,
		weekly: 0,
	});
});

it("separates an empty day, a perfect day and an excused day", () => {
	const h = task("a");
	expect(summarize(todayView([], [], today, options)).state).toBe("empty");
	expect(summarize(todayView([h], [done("a")], today, options)).state).toBe(
		"complete"
	);
	expect(
		summarize(
			todayView(
				[{ ...h, exceptions: [{ date: today, kind: "excused" }] }],
				[],
				today,
				options
			)
		).state
	).toBe("resolved");
});

it("omits early deadlines, completions on another date and locked merged history", () => {
	const due: Habit = {
		...task("due"),
		schedule: { type: "deadline", due_date: today },
	};
	expect(summarize(todayView([due], [], yesterday, options)).daily).toBe(0);
	expect(summarize(todayView([due], [], today, options)).daily).toBe(1);
	expect(
		summarize(todayView([due], [done("due", yesterday)], today, options)).daily
	).toBe(0);
	const day = todayView([task("a"), task("b")], [], today, options);
	expect(
		summarize({
			...day,
			merged_history_ids: ["a"],
			deadline_done: [{ habit_id: "b", date: tomorrow }],
		}).daily
	).toBe(0);
});

it("only counts a postponed task at its effective date", () => {
	const h = task("a");
	const moved = {
		...options,
		reschedules: rescheduleIndex(
			[
				{
					id: "r",
					habit_id: h.id,
					original_date: today,
					from_date: today,
					to_date: tomorrow,
					sequence: 1,
					deleted_at: null,
				},
			],
			[]
		),
	};
	expect(summarize(todayView([h], [], today, moved)).daily).toBe(0);
	expect(summarize(todayView([h], [], tomorrow, moved))).toMatchObject({
		daily: 1,
		overdue: 0,
	});
});

let n = 0;
const id = () => "00000000-0000-7000-8000-" + String(++n).padStart(12, "0");
const routine = (goal: WeeklyGoal) =>
	createWeeklyRoutine(
		{
			type: "weekly.create",
			name: "Privado",
			habit_id: id(),
			mutation_id: id(),
			created_at: 1,
			start_date: yesterday,
			version: { id: id(), effective_date: "2026-12-20", goal },
		},
		yesterday,
		1
	)!;
const quick = (r: ReturnType<typeof routine>): WeeklyProgressEntry => ({
	mutation: weeklyAction(r, [], today, today, "quick", id(), 1)!.mutation,
	delta: 1,
});

it("allows more sessions but only one distinct day, excludes met and blocked goals and resets on Sunday", () => {
	const days = routine({ type: "days", target: 2 }),
		sessions = routine({ type: "sessions", target: 2 }),
		met = routine({ type: "sessions", target: 1 });
	const routines = [days, sessions, met];
	const entries = routines.map(quick);
	const day = todayView([], [], today, options);
	expect(widgetSummary(day, routines, entries)).toEqual({
		state: "empty",
		daily: 0,
		overdue: 0,
		weekly: 1,
	});
	expect(widgetSummary(day, routines, entries, [sessions.id]).weekly).toBe(0);
	expect(
		widgetSummary(todayView([], [], tomorrow, options), routines, entries)
			.weekly
	).toBe(3);
});

it("does not suggest a paused, archived, deleted or excused weekly goal", () => {
	const make = () => routine({ type: "duration", target: 60, step: 15 });
	const excused = make();
	const mutation = weeklyAction(
		excused,
		[],
		today,
		today,
		"excuse",
		id(),
		1
	)!.mutation;
	expect(
		widgetSummary(
			todayView([], [], today, options),
			[
				excused,
				{ ...make(), archived_at: 1 },
				{ ...make(), deleted_at: 1 },
				{
					...make(),
					lifecycle: {
						end_date: null,
						pauses: [{ start_date: today, resume_date: tomorrow }],
					},
				},
			],
			[{ mutation, delta: 0 }]
		).weekly
	).toBe(0);
});
