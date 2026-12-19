import { expect, it } from "vitest";
import type {
	WeeklyGoal,
	WeeklyProgressEntry,
	WeeklyProgressMutation,
} from "@habits/contracts";
import {
	applyWeeklyProgress,
	weeklyProgress,
	type WeeklyProgressContext,
} from "./weekly-progress.ts";
import { addDays } from "./dates.ts";

const sunday = "2026-12-27",
	tuesday = "2026-12-29",
	saturday = "2027-01-02";
const week = {
	habit_id: "h",
	goal_version_id: "v",
	week_start: sunday,
	created_at: 1,
};
const add = (mutation_id: string, amount: number, date = tuesday) =>
	({ ...week, type: "weekly.add", mutation_id, amount, date }) as const;
const mark = (
	mutation_id: string,
	marked: boolean,
	expected_revision: number,
	date = tuesday
) =>
	({
		...week,
		type: "weekly.mark",
		mutation_id,
		marked,
		expected_revision,
		date,
	}) as const;
const reverse = (entry_id: string, date = tuesday) =>
	({
		...week,
		type: "weekly.reverse",
		entry_id,
		mutation_id: "undo-" + entry_id,
		date,
	}) as const;
const excuse = (excused: boolean, expected_revision: number) =>
	({
		...week,
		type: "weekly.excuse",
		excused,
		expected_revision,
		mutation_id: "exc-" + expected_revision,
	}) as const;
const correct = (
	total: number,
	expected_total: number,
	expected_revision: number
) =>
	({
		...week,
		type: "weekly.correct",
		date: tuesday,
		total,
		expected_total,
		expected_revision,
		mutation_id: "edit-" + expected_revision,
	}) as const;
function setup(goal: WeeklyGoal = { type: "duration", step: 15, target: 240 }) {
	const context: WeeklyProgressContext = {
		habit: { id: "h", start_date: sunday, archived_at: null, deleted_at: null },
		today: saturday,
		history: [{ id: "v", effective_date: sunday, goal }],
	};
	const entries: WeeklyProgressEntry[] = [];
	const apply = (m: WeeklyProgressMutation) =>
		applyWeeklyProgress(context, entries, m);
	function accept(m: WeeklyProgressMutation) {
		const result = apply(m);
		if (result.status !== "accepted") throw new Error(result.status);
		entries.push(result.entry);
		return result.summary;
	}
	return { context, entries, apply, accept };
}
it("merges distinct days across devices without reverting a newer mark", () => {
	const { accept, apply } = setup({ type: "days", target: 2 });
	accept(mark("a", true, 0));
	expect(apply(mark("b", true, 0)).status).toBe("unchanged");
	expect(accept(mark("c", true, 0, saturday)).completedOn).toBe(saturday);
	expect(apply(mark("d", false, 0)).status).toBe("stale_day");
	accept(mark("e", false, 2));
	accept(mark("f", true, 3));
	expect(apply(reverse("a")).status).toBe("stale_day");
	expect(accept(reverse("f")).total).toBe(1);
	expect(apply(add("x", 1)).status).toBe("invalid_mode");
	expect(apply(correct(1, 0, 5)).status).toBe("invalid_mode");
});
it("accepts distinct session IDs, retries safely after closure and guards mode and payload", () => {
	const { accept, apply, context } = setup({ type: "sessions", target: 2 });
	expect(apply(mark("m", true, 0)).status).toBe("invalid_mode");
	expect(apply(add("many", 2)).status).toBe("invalid_mode");
	accept(add("a", 1));
	expect(apply(add("b", 1))).toMatchObject({ review: ["extra_session"] });
	expect(accept(add("b", 1)).total).toBe(2);
	expect(apply(excuse(true, 2)).status).toBe("already_met");
	expect(accept(correct(1, 2, 2)).remaining).toBe(1);
	context.today = addDays(saturday, 50);
	expect(apply(add("a", 1)).status).toBe("duplicate");
	expect(apply(add("a", 1, saturday)).status).toBe("id_conflict");
	expect(apply(add("late", 1)).status).toBe("date_locked");
});
it("recalculates only the edited week and reverses exactly one correction", () => {
	const { accept, apply, context, entries } = setup();
	accept(add("sat", 100, saturday));
	accept(add("tue", 90));
	expect(accept(add("thu", 60, "2026-12-31"))).toMatchObject({
		total: 250,
		completedOn: saturday,
		ratio: 1,
	});
	context.today = addDays(saturday, 1);
	expect(apply(correct(70, 90, 2)).status).toBe("stale_total");
	expect(apply(correct(70, 89, 3)).status).toBe("stale_total");
	expect(apply(correct(0, 90, 3))).toMatchObject({
		review: ["zero_day", "reopen", "closed_result"],
	});
	expect(accept(correct(70, 90, 3))).toMatchObject({
		total: 230,
		outcome: "missed",
		remaining: 10,
	});
	expect(apply(reverse("tue")).status).toBe("invalid_balance");
	expect(apply(reverse("sat")).status).toBe("invalid_entry");
	expect(accept(reverse("edit-3"))).toMatchObject({
		total: 250,
		outcome: "met",
	});
	expect(apply({ ...reverse("edit-3"), mutation_id: "again" }).status).toBe(
		"already_reversed"
	);
	expect(apply(reverse("undo-edit-3")).status).toBe("invalid_entry");
	expect(weeklyProgress(context, tuesday, entries)?.summary.total).toBe(250);
	expect(weeklyProgress(context, context.today, [])?.summary.total).toBe(0);
});
it("keeps exact distance and refuses overflows across dates", () => {
	const { accept, apply } = setup({
		type: "quantity",
		target: 15000,
		unit: "km",
		step: 500,
	});
	accept(add("a", 2500));
	accept(add("b", 4000));
	expect(accept(add("c", 8500, saturday))).toMatchObject({
		total: 15000,
		remaining: 0,
		ratio: 1,
	});
	expect(apply(add("big", Number.MAX_SAFE_INTEGER, sunday)).status).toBe(
		"invalid_balance"
	);
});
it("excuses only an open unmet week and allows undo through Saturday plus 30 days", () => {
	const { accept, context, apply } = setup();
	accept(add("a", 30));
	expect(apply(excuse(true, 0)).status).toBe("stale_week");
	expect(accept(excuse(true, 1))).toMatchObject({ excused: true, total: 30 });
	expect(apply(add("b", 20)).status).toBe("excused");
	context.today = addDays(saturday, 31);
	expect(apply(excuse(false, 2)).status).toBe("date_locked");
	context.today = addDays(saturday, 30);
	expect(accept(excuse(false, 2))).toMatchObject({
		excused: false,
		total: 30,
		outcome: "missed",
	});
	expect(apply(excuse(true, 3)).status).toBe("date_locked");
	expect(apply(add("old", 10, tuesday)).status).toBe("date_locked");
	expect(accept(add("ok", 10, saturday)).total).toBe(40);
});
it("checks origin, eligibility and version without discarding balances accepted before a pause", () => {
	const { context, accept, apply, entries } = setup();
	context.today = tuesday;
	expect(apply(add("future", 1, saturday)).status).toBe("date_locked");
	expect(apply(add("later", 1, addDays(saturday, 1))).status).toBe(
		"wrong_week"
	);
	expect(apply({ ...add("x", 1), week_start: tuesday }).status).toBe(
		"wrong_week"
	);
	expect(apply({ ...add("x", 1), habit_id: "other" }).status).toBe(
		"wrong_week"
	);
	expect(apply({ ...add("x", 1), goal_version_id: "other" }).status).toBe(
		"invalid_goal"
	);
	accept(add("a", 15));
	context.habit.lifecycle = {
		end_date: null,
		pauses: [{ start_date: tuesday, resume_date: saturday }],
	};
	expect(apply(add("b", 10)).status).toBe("unavailable");
	expect(weeklyProgress(context, tuesday, entries)?.summary).toMatchObject({
		kind: "partial",
		total: 15,
	});
	expect(weeklyProgress(context, tuesday, [...entries, ...entries])).toBeNull();
	expect(
		weeklyProgress(context, tuesday, [{ ...entries[0]!, delta: 5 }])
	).toBeNull();
});

it("keeps late edits in their original mode after crossing into the next version", () => {
	const { context, accept, apply, entries } = setup();
	const next = addDays(saturday, 1);
	context.today = next;
	context.history = [
		...context.history,
		{ id: "new", effective_date: next, goal: { type: "days", target: 3 } },
	];
	expect(accept(add("late", 240, saturday))).toMatchObject({
		outcome: "met",
		completedOn: saturday,
	});
	expect(apply({ ...add("bad", 1, next), week_start: next }).status).toBe(
		"invalid_goal"
	);
	expect(weeklyProgress(context, next, entries)).toBeNull();
	const action = {
		...mark("new-day", true, 0, next),
		week_start: next,
		goal_version_id: "new",
	};
	expect(applyWeeklyProgress(context, [], action)).toMatchObject({
		status: "accepted",
		summary: { total: 1, remaining: 2 },
	});
	expect(accept(reverse("late", saturday))).toMatchObject({
		total: 0,
		outcome: "missed",
	});
});
