import type {
	GoalProgressEntry,
	GoalProgressMutation,
	QuantitativeGoal,
} from "@habits/contracts";
import { describe, expect, it } from "vitest";
import { addDays } from "./dates.ts";
import {
	applyGoalProgress,
	goalProgress,
	type GoalProgressContext,
} from "./goal-progress.ts";
import { NO_RESCHEDULES, rescheduleIndex } from "./reschedule-index.ts";
import { parseGoalQuantity } from "./goal.ts";

const monday = "2026-12-14";
const tuesday = "2026-12-15";
const thursday = "2026-12-17";
const reading: QuantitativeGoal = {
	type: "quantity",
	unit: "páginas",
	target: 20000,
	step: 5000,
};
function context(goal: QuantitativeGoal = reading): GoalProgressContext {
	return {
		habit: {
			id: "habit",
			start_date: "2026-01-01",
			created_at: 1,
			archived_at: null,
			deleted_at: null,
			schedule: { type: "weekdays", days: [1, 4] },
		},
		history: [{ id: "goal", effective_date: monday, goal }],
		options: {
			timeZone: "America/Sao_Paulo",
			reschedules: NO_RESCHEDULES,
			recurringOverdueFrom: "2026-01-01",
		},
		today: thursday,
		otherCompletions: new Set(),
	};
}
const base = {
	created_at: 1,
	habit_id: "habit",
	origin_date: monday,
	goal_version_id: "goal",
	date: monday,
};
function add(id: string, amount: number, date = monday): GoalProgressMutation {
	return { ...base, type: "progress.add", mutation_id: id, amount, date };
}
function correct(
	id: string,
	expected_revision: number,
	expected_total: number,
	total: number,
	date = monday
): GoalProgressMutation {
	return {
		...base,
		type: "progress.correct",
		mutation_id: id,
		expected_revision,
		expected_total,
		total,
		date,
	};
}
function reverse(
	id: string,
	entry_id: string,
	date = monday
): GoalProgressMutation {
	return { ...base, type: "progress.reverse", mutation_id: id, entry_id, date };
}
function ledger(ctx = context()) {
	const entries: GoalProgressEntry[] = [];
	function apply(m: GoalProgressMutation) {
		const r = applyGoalProgress(ctx, entries, m);
		if (r.status === "accepted") entries.push(r.entry);
		return r;
	}
	function accept(m: GoalProgressMutation) {
		const r = apply(m);
		if (r.status !== "accepted") throw new Error(r.status);
		return r.progress;
	}
	return { apply, accept, entries };
}

describe("quantitative occurrence ledger", () => {
	it("tracks partial progress, credit, surplus and selective reversal", () => {
		const { accept, apply } = ledger();
		expect(accept(add("a", 19000))).toMatchObject({
			remaining: 1000,
			ratio: 0.95,
			completedOn: null,
		});
		expect(accept(add("b", 1000))).toMatchObject({
			completedOn: monday,
			remaining: 0,
		});
		expect(accept(add("c", 500))).toMatchObject({
			total: 20500,
			ratio: 1,
			completedOn: monday,
		});
		expect(accept(reverse("d", "b"))).toMatchObject({
			total: 19500,
			completedOn: null,
		});
		expect(apply(reverse("e", "b")).status).toBe("already_reversed");
		expect(apply(reverse("f", "d")).status).toBe("invalid_entry");
	});
	it("compares exact thousandths", () => {
		const { accept } = ledger(
			context({ ...reading, unit: "km", target: 300, step: 100 })
		);
		accept(add("a", parseGoalQuantity("0,1")!));
		expect(accept(add("b", parseGoalQuantity("0,2")!)).completedOn).toBe(
			monday
		);
	});
	it("preserves other increments when undoing a correction", () => {
		const { accept } = ledger(
			context({ type: "duration", target: 60, step: 15 })
		);
		accept(add("a", 45));
		accept(add("b", 15));
		expect(accept(add("c", 10))).toMatchObject({ total: 70, ratio: 1 });
		expect(accept(correct("d", 3, 70, 50)).completedOn).toBeNull();
		accept(add("e", 5));
		expect(accept(reverse("f", "d"))).toMatchObject({
			total: 75,
			completedOn: monday,
		});
	});
	it.each([
		["a", "b"],
		["b", "a"],
	])("merges devices %s then %s exactly once", (first, second) => {
		const { accept, apply } = ledger(
			context({ ...reading, unit: "ml", target: 2000000, step: 250000 })
		);
		accept(add("start", 1500000));
		accept(add(first, 250000));
		expect(apply(correct("stale", 1, 1500000, 1000000)).status).toBe(
			"stale_total"
		);
		expect(apply(correct("wrong", 2, 1500000, 1000000)).status).toBe(
			"stale_total"
		);
		expect(accept(add(second, 250000))).toMatchObject({
			total: 2000000,
			revision: 3,
			completedOn: monday,
		});
		expect(apply(add(first, 250000)).status).toBe("duplicate");
		expect(apply(add(first, 10)).status).toBe("id_conflict");
	});
	it("prevents unsafe or negative totals, including intermediate dates", () => {
		const { accept, apply } = ledger();
		accept(add("a", Number.MAX_SAFE_INTEGER));
		expect(apply(add("b", 1)).status).toBe("invalid_balance");
		accept(correct("c", 1, Number.MAX_SAFE_INTEGER, 0));
		accept(add("d", 1, tuesday));
		expect(apply(reverse("e", "a")).status).toBe("invalid_balance");
		expect(apply(reverse("e", "c")).status).toBe("invalid_balance");
	});
	it("credits recovery on its date, then moves credit on backfill without losing later entries", () => {
		const ctx = context();
		ctx.history.push({
			id: "new",
			effective_date: tuesday,
			goal: { ...reading, target: 30000 },
		});
		const { accept, apply } = ledger(ctx);
		accept(add("a", 12000));
		expect(accept(add("b", 8000, tuesday)).completedOn).toBe(tuesday);
		expect(accept(correct("c", 2, 12000, 20000))).toMatchObject({
			total: 28000,
			completedOn: monday,
		});
		expect(accept(reverse("d", "c")).completedOn).toBe(tuesday);
		expect(apply(add("e", 1, thursday)).status).toBe("unavailable");
	});
	it("orders by attributed date, independent of arrival and device clocks", () => {
		const { accept, entries } = ledger();
		accept(add("later", 8000, tuesday));
		expect(accept(add("earlier", 20000))).toMatchObject({
			total: 28000,
			completedOn: monday,
		});
		expect(goalProgress(reading, entries)).toEqual(
			goalProgress(reading, [...entries].reverse())
		);
	});
	it("refuses wrong versions, habits, binary tracking and tasks", () => {
		const ctx = context();
		const { apply } = ledger(ctx);
		expect(apply({ ...add("x", 1), habit_id: "other" }).status).toBe(
			"wrong_occurrence"
		);
		expect(apply({ ...add("x", 1), goal_version_id: "old" }).status).toBe(
			"invalid_goal"
		);
		ctx.habit.schedule = { type: "once", date: monday };
		expect(apply(add("x", 1)).status).toBe("invalid_goal");
		ctx.history = [];
		expect(apply(add("x", 1)).status).toBe("invalid_goal");
	});
	it("uses the account date and recognizes retries after the edit window", () => {
		const ctx = context();
		const { apply, accept } = ledger(ctx);
		ctx.today = addDays(monday, -1);
		expect(apply(add("x", 1)).status).toBe("date_locked");
		ctx.today = addDays(monday, 30);
		accept(add("x", 1));
		ctx.today = addDays(monday, 31);
		expect(apply(add("x", 1)).status).toBe("duplicate");
		expect(apply(add("y", 1)).status).toBe("date_locked");
	});
	it("preserves partials across postponement and blocks exceptions", () => {
		const ctx = context();
		const { accept, apply } = ledger(ctx);
		accept(add("x", 12000));
		ctx.options.reschedules = rescheduleIndex(
			[
				{
					id: "move",
					habit_id: "habit",
					original_date: monday,
					from_date: monday,
					to_date: tuesday,
					sequence: 1,
					deleted_at: null,
				},
			],
			[]
		);
		expect(apply(add("z", 1)).status).toBe("unavailable");
		ctx.habit.exceptions = [{ date: tuesday, kind: "excused" }];
		expect(apply(add("y", 8000, tuesday)).status).toBe("unavailable");
		expect(apply(reverse("undo", "x")).status).toBe("unavailable");
		ctx.habit.exceptions = [];
		expect(accept(add("y", 8000, tuesday))).toMatchObject({
			completedOn: tuesday,
			total: 20000,
		});
		expect(accept(reverse("undo", "x"))).toMatchObject({
			total: 8000,
			completedOn: null,
		});
	});
});
