import { it, expect } from "vitest";
import {
	createWeeklyRoutine,
	weeklyView,
	weeklyAction,
	weeklyHistory,
	withSortKeys,
} from "@habits/core";
import { weeklyOrder, weeklyReorder, weeklyDayLabel } from "./weekly-model.ts";
const id = () => crypto.randomUUID();
const sunday = "2026-12-13",
	saturday = "2026-12-19";
const routine = () =>
	createWeeklyRoutine(
		{
			type: "weekly.create",
			habit_id: id(),
			name: "Estudar",
			version: {
				id: id(),
				goal: { type: "duration", target: 60, step: 15 },
				effective_date: sunday,
			},
			start_date: sunday,
			created_at: 1,
			mutation_id: id(),
		},
		sunday,
		1
	)!;
it("uses current revisions for manual ordering and preserves the order of completed goals", () => {
	const a = routine(),
		b = routine(),
		ended = { ...routine(), lifecycle: { pauses: [], end_date: sunday } };
	const active = weeklyOrder([a, ended, b], saturday);
	expect(active).toEqual([a, b]);
	const moves = weeklyReorder(active, b.id, 0, id, 1);
	const keys = moves.map((m) => {
		if (m.type !== "weekly.update") throw Error();
		expect(m.expected_revision).toBe(1);
		return { habit_id: m.habit_id, sort_key: m.changes.sort_key! };
	});
	expect(withSortKeys(active, keys).map((r) => r.id)).toEqual([b.id, a.id]);
});
it("labels pauses without hiding previous balances and marks future days", () => {
	const r = routine();
	const changed = {
		...r,
		lifecycle: {
			pauses: [{ start_date: sunday, resume_date: saturday }],
			end_date: null,
		},
	};
	const view = weeklyView(changed, [], sunday, sunday)!;
	const d = view.summary.days[0]!;
	expect(
		weeklyDayLabel(r, { ...d, total: 60 }, sunday, view.version.goal)
	).toBe("Hoje · Pausa · 1 h");
	expect(
		weeklyDayLabel(r, view.summary.days[6]!, sunday, view.version.goal)
	).toBe("Futuro");
});
it("reviews a correction to the original Saturday after Sunday and preserves the current week", () => {
	const r = routine();
	const prior = weeklyAction(r, [], saturday, saturday, "remaining", id(), 1)!;
	const entries = [{ mutation: prior.mutation, delta: 60 }];
	const next = "2026-12-20";
	expect(weeklyHistory(r, entries, next).rate.completed).toBe(1);
	const correction = weeklyAction(
		r,
		entries,
		saturday,
		next,
		{ correct: 45 },
		id(),
		2
	)!;
	expect(correction.before).toBe(60);
	expect(correction.warnings.length).toBeGreaterThan(0);
	expect(weeklyView(r, entries, next, next)?.summary.total).toBe(0);
});
