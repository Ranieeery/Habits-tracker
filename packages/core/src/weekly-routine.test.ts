import { it, expect } from "vitest";
import type { WeeklyUpdateMutation } from "@habits/contracts";
import {
	createWeeklyRoutine,
	updateWeeklyRoutine,
	weeklyRange,
} from "./weekly-routine.ts";
const today = "2026-12-18";
const version = {
	id: "10000000-0000-4000-8000-000000000000",
	effective_date: "2026-12-13",
	goal: { type: "duration", target: 60, step: 15 },
} as const;
const create = {
	habit_id: "10000000-0000-4000-8000-000000000001",
	mutation_id: "10000000-0000-4000-8000-000000000002",
	created_at: 1,
	type: "weekly.create",
	name: "Ler",
	start_date: "2026-12-15",
	version,
} as const;
const routine = createWeeklyRoutine(create, today, 2)!;
function edit(changes: WeeklyUpdateMutation["changes"], base = routine) {
	return updateWeeklyRoutine(
		base,
		{
			type: "weekly.update",
			habit_id: create.habit_id,
			mutation_id: "10000000-0000-4000-8000-000000000003",
			created_at: 2,
			expected_revision: 1,
			changes,
		},
		today
	);
}
it("covers partial weeks through Saturday across years", () => {
	expect(weeklyRange("2026-12-31", "2027-01-03")).toEqual({
		from: "2026-12-27",
		to: "2027-01-03",
		end: "2027-01-09",
	});
	expect(weeklyRange(today, "2026-12-01")).toBeNull();
	expect(weeklyRange(today, "9999-12-31")).toBeNull();
});
it("requires the first Sunday of the starting week and enforces backfill", () => {
	expect(routine.history).toEqual([version]);
	expect(
		createWeeklyRoutine(
			{ ...create, version: { ...version, effective_date: "2026-12-20" } },
			today,
			1
		)
	).toBeNull();
	expect(createWeeklyRoutine(create, "2027-02-01", 1)).toBeNull();
});
it("preserves inactive dates when resuming", () => {
	const ended = {
		...routine,
		lifecycle: { end_date: "2026-12-15", pauses: [] },
	};
	expect(edit({ lifecycle: { end_date: null, pauses: [] } }, ended)).toBeNull();
	expect(
		edit(
			{
				lifecycle: {
					end_date: null,
					pauses: [{ start_date: "2026-12-16", resume_date: today }],
				},
			},
			ended
		)
	).not.toBeNull();
});
it("binds quick steps to a goal and rejects stale revisions", () => {
	expect(edit({ quick_step: 61 })).toBeNull();
	expect(edit({ quick_step: 10 })).toMatchObject({
		quick_step: 10,
		quick_step_version_id: version.id,
	});
	expect(edit({ name: "Novo" }, { ...routine, revision: 2 })).toBeNull();
});
