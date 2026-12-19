import { expect, it } from "vitest";
import type { WeeklyGoal, WeeklyProgressEntry } from "@habits/contracts";
import {
	weeklyNotificationCounts,
	weeklyAction,
	weeklyHistory,
	weeklyView,
} from "./weekly-view.ts";
import { createWeeklyRoutine } from "./weekly-routine.ts";

let n = 0;
const id = () => "00000000-0000-7000-8000-" + String(++n).padStart(12, "0");
const start = "2026-12-27",
	tue = "2026-12-29",
	sat = "2027-01-02",
	sun = "2027-01-03";
function create(goal: WeeklyGoal = { type: "duration", target: 60, step: 15 }) {
	return createWeeklyRoutine(
		{
			type: "weekly.create",
			name: "Treinar",
			habit_id: id(),
			mutation_id: id(),
			created_at: 1,
			start_date: start,
			version: { id: id(), effective_date: start, goal },
		},
		start,
		1
	)!;
}
function add(
	r: ReturnType<typeof create>,
	date: string,
	amount: number
): WeeklyProgressEntry {
	return {
		mutation: {
			type: "weekly.add",
			date,
			habit_id: r.id,
			week_start: start,
			goal_version_id: r.history[0]!.id,
			mutation_id: id(),
			created_at: 1,
			amount,
		},
		delta: amount,
	};
}

it("previews remaining amounts and a correction to one day of a closed week", () => {
	const r = create();
	const entries = [add(r, tue, 40), add(r, sat, 10), add(create(), sat, 80)];
	const extra = weeklyAction(r, entries, sat, sat, "remaining", id(), 1)!;
	expect(extra).toMatchObject({
		mutation: { amount: 10 },
		before: 10,
		after: 20,
		summary: { total: 60 },
	});
	entries.push({ mutation: extra.mutation, delta: 10 });
	expect(weeklyView(r, entries, sat, sun)?.status).toBe("Meta atingida");
	expect(weeklyView(r, entries, sun, sun)?.summary.total).toBe(0);
	const corrected = weeklyAction(
		r,
		entries,
		tue,
		sun,
		{ correct: 0 },
		id(),
		1
	)!;
	expect(corrected).toMatchObject({
		before: 40,
		after: 0,
		summary: { total: 20 },
		mutation: { expected_revision: 3, expected_total: 40 },
	});
	expect(corrected.warnings).toHaveLength(3);
	expect(weeklyAction(r, entries, tue, sun, "remaining", id(), 1)).toBeNull();
});

it("undo affects just the selected entry once and obeys the original date", () => {
	const r = create();
	const first = add(r, tue, 5),
		entries = [first, add(r, tue, 20)];
	const action = { reverse: first.mutation.mutation_id };
	expect(weeklyAction(r, entries, sat, sat, action, id(), 1)).toBeNull();
	const result = weeklyAction(r, entries, tue, sat, action, id(), 1)!;
	expect(result.after).toBe(20);
	entries.push({ mutation: result.mutation, delta: -5 });
	expect(weeklyAction(r, entries, tue, sat, action, id(), 1)).toBeNull();
});

it("distinguishes repeated sessions from day toggles", () => {
	const r = create({ type: "sessions", target: 4 });
	const proposal = weeklyAction(
		r,
		[add(r, tue, 1)],
		tue,
		tue,
		"quick",
		id(),
		1
	)!;
	expect(proposal.warnings[0]).toContain("1 sessão");
	expect(proposal.after).toBe(2);
	const days = create({ type: "days", target: 6 });
	expect(weeklyView(days, [], sat, sat)?.summary.infeasible).toBe(true);
	const mark = weeklyAction(days, [], sat, sat, "quick", id(), 1)!;
	const toggle = weeklyAction(
		days,
		[{ mutation: mark.mutation, delta: 1 }],
		sat,
		sat,
		"quick",
		id(),
		2
	);
	expect(toggle?.mutation).toMatchObject({
		type: "weekly.mark",
		marked: false,
	});
});

it("includes empty full weeks but excludes partial, excused and current weeks in the rate", () => {
	const r = create();
	const excuse = weeklyAction(r, [], sun, sun, "excuse", id(), 1)!;
	expect(excuse.warnings).toHaveLength(1);
	const entries = [add(r, tue, 60), { mutation: excuse.mutation, delta: 0 }];
	const history = weeklyHistory(r, entries, "2027-01-17");
	expect(history.rate).toEqual({ completed: 1, possible: 2, ratio: 0.5 });
	expect(history.lastMissed?.start).toBe("2027-01-10");
	expect(
		weeklyHistory({ ...r, start_date: tue }, entries, sun).rate.ratio
	).toBeNull();
	expect(weeklyView(r, entries, sun, sun)?.status).toBe("Semana dispensada");
});

it("uses historical units and steps and disallows future and locked registrations", () => {
	const r = create();
	r.quick_step_version_id = r.history[0]!.id;
	r.quick_step = 10;
	r.history.push({
		id: id(),
		goal: { type: "quantity", target: 1000, step: 250, unit: "km" },
		effective_date: sun,
	});
	expect(weeklyView(r, [], sat, sun)?.step).toBe(10);
	expect(weeklyView(r, [], sun, sun)?.step).toBe(250);
	expect(weeklyAction(r, [], sun, sat, "quick", id(), 1)).toBeNull();
	expect(
		weeklyAction(r, [], start, "2027-01-26", "quick", id(), 1)
	).not.toBeNull();
	expect(weeklyAction(r, [], start, "2027-01-27", "quick", id(), 1)).toBeNull();
});

it("excludes finished, paused, ended and archived routines and distinguishes urgency from progress", () => {
	const active = create(),
		done = create(),
		paused = create(),
		ended = create(),
		archived = create(),
		impossible = create({ type: "days", target: 2 });
	paused.lifecycle = {
		end_date: null,
		pauses: [{ start_date: tue, resume_date: sun }],
	};
	ended.lifecycle = { end_date: tue, pauses: [] };
	archived.archived_at = 1;
	const routines = [active, done, paused, ended, archived, impossible];
	const entries = [add(active, tue, 20), add(done, tue, 60)];
	expect(weeklyNotificationCounts(routines, entries, sat)).toEqual({
		inProgress: 2,
		urgent: 1,
	});
	expect(weeklyNotificationCounts([active, done], entries, sun)).toEqual({
		inProgress: 2,
		urgent: 0,
	});
});
