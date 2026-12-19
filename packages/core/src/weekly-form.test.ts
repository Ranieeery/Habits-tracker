import { expect, it } from "vitest";
import type { WeeklyGoal, WeeklyRoutine } from "@habits/contracts";
import {
	weeklyDraft,
	weeklyInput,
	weeklyValue,
	weeklyEditGoal,
	weeklyMutations,
	parseWeeklyDraft,
	weeklyLifecycle,
	weeklyPartialStarts,
} from "./weekly-form.ts";
import { createWeeklyRoutine } from "./weekly-routine.ts";
import { routineStatus } from "./lifecycle.ts";

const sunday = "2026-12-27",
	today = "2026-12-30",
	next = "2027-01-03";
let n = 0;
const id = () => "00000000-0000-7000-8000-" + String(++n).padStart(12, "0");
const goal = { type: "duration", target: 90, step: 15 } as const;
const input = { habit_id: id(), name: "Estudar", start_date: today, goal };
const routine = createWeeklyRoutine(
	{
		...input,
		type: "weekly.create",
		mutation_id: id(),
		created_at: 1,
		version: { id: id(), goal, effective_date: sunday },
	},
	today,
	1
)!;

it("round trips all modes without losing decimal precision or units", () => {
	const goals: WeeklyGoal[] = [
		goal,
		{ type: "days", target: 3 },
		{ type: "sessions", target: 10 },
		{ type: "quantity", unit: "km", target: 10234, step: 5 },
	];
	for (const g of goals) expect(parseWeeklyDraft(weeklyDraft(g))).toEqual(g);
	expect(weeklyInput(goal, "90")).toBe(weeklyInput(goal, "30", "1"));
	expect(weeklyInput({ type: "quantity" }, "2,035")).toBe(2035);
	expect(weeklyValue(90, goal)).toBe("1 h 30 min");
	expect(weeklyValue(60, goal)).toBe("1 h");
	expect(weeklyValue(1, { type: "sessions", target: 5 })).toBe("1 sessão");
	expect(weeklyValue(3, { type: "days", target: 3 })).toBe("3 dias");
});

it("rejects invalid targets, steps and units without mixing inactive drafts", () => {
	const draft = weeklyDraft();
	for (const target of ["0", "8", "1,5", ""])
		expect(parseWeeklyDraft({ ...draft, target })).toBeNull();
	expect(parseWeeklyDraft({ ...draft, step: "invalid", unit: "" })).toEqual({
		type: "days",
		target: 3,
	});
	expect(
		parseWeeklyDraft({ ...draft, type: "quantity", unit: " " })
	).toBeNull();
	expect(
		parseWeeklyDraft({
			...draft,
			type: "quantity",
			unit: "km",
			target: "1,0204",
		})
	).toBeNull();
	expect(
		parseWeeklyDraft({ ...draft, type: "duration", target: "10", step: "15" })
	).toBeNull();
	expect(weeklyInput(goal, "60", "1")).toBeNull();
	expect(weeklyInput({ type: "sessions" }, "2.5")).toBeNull();
});

it("creates partial or deferred weeks with the correct effective Sunday", () => {
	for (const start_date of [today, next]) {
		expect(
			weeklyMutations({ ...input, start_date }, null, today, id, 1)
		).toMatchObject([
			{
				type: "weekly.create",
				start_date,
				version: { goal, effective_date: start_date === today ? sunday : next },
			},
		]);
	}
	expect(
		weeklyMutations({ ...input, start_date: "" }, null, today, id, 1)
	).toBeNull();
	expect(
		weeklyMutations({ ...input, name: " " }, null, today, id, 1)
	).toBeNull();
});

it("applies metadata immediately and changes the rule on the next Sunday", () => {
	expect(weeklyMutations(input, routine, today, id, 2)).toEqual([]);
	const changed = { ...input, name: "Ler", goal: { ...goal, target: 120 } };
	expect(weeklyMutations(changed, routine, today, id, 2)).toMatchObject([
		{ type: "weekly.update", changes: { name: "Ler" }, expected_revision: 1 },
		{
			type: "weekly.set",
			expected_version_id: routine.history[0]!.id,
			version: { effective_date: next, goal: changed.goal },
		},
	]);
	expect(
		weeklyMutations(
			{ ...changed, lifecycle: { end_date: today, pauses: [] } },
			routine,
			today,
			id,
			2
		)
	).toBeNull();
	expect(
		weeklyMutations({ ...input, start_date: next }, routine, today, id, 2)
	).toBeNull();
});

it("binds immediate increments to the current version and edits scheduled rules in place", () => {
	const changed = { ...input, goal: { ...goal, step: 10 } };
	expect(weeklyMutations(changed, routine, today, id, 2)).toMatchObject([
		{ type: "weekly.update", changes: { quick_step: 10 } },
	]);
	const overridden = {
		...routine,
		quick_step: 10,
		quick_step_version_id: routine.history[0]!.id,
	};
	expect(weeklyEditGoal(overridden)).toEqual(changed.goal);
	const future = {
		id: id(),
		effective_date: next,
		goal: { ...goal, target: 120 },
	};
	const scheduled: WeeklyRoutine = {
		...overridden,
		history: [...routine.history, future],
	};
	expect(weeklyEditGoal(scheduled)).toEqual(future.goal);
	expect(weeklyMutations(input, scheduled, today, id, 2)).toMatchObject([
		{
			type: "weekly.set",
			expected_version_id: future.id,
			version: { effective_date: next },
		},
	]);
});

it("preserves paused and ended dates on resumption", () => {
	expect(weeklyLifecycle(routine, today, "resume")).toBeNull();
	expect(weeklyLifecycle(routine, today, today)).toBeNull();
	const paused = {
		...routine,
		lifecycle: weeklyLifecycle(routine, today, next)!,
	};
	expect(routineStatus(paused, today)).toBe("paused");
	expect(weeklyLifecycle(paused, "2027-01-01", "resume")?.pauses).toEqual([
		{ start_date: today, resume_date: "2027-01-01" },
	]);
	const ended = {
		...routine,
		lifecycle: weeklyLifecycle(routine, today, "end")!,
	};
	expect(routineStatus(ended, next)).toBe("ended");
	expect(weeklyLifecycle(ended, next, "resume")).toEqual({
		end_date: null,
		pauses: [{ start_date: "2026-12-31", resume_date: next }],
	});
});

it("identifies both partial weeks of a pause that crosses Sunday", () => {
	const original = { ...routine, start_date: sunday };
	const life = weeklyLifecycle(original, today, "2027-01-05")!;
	expect(weeklyPartialStarts(original, life, today, "2027-01-05")).toEqual([
		sunday,
		next,
	]);
	expect(
		weeklyPartialStarts(
			original,
			weeklyLifecycle(original, today, next)!,
			today,
			next
		)
	).toEqual([sunday]);
});
