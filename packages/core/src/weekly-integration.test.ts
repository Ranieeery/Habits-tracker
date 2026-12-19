import type { WeeklyRoutine, WeeklyProgressEntry } from "@habits/contracts";
import { it, expect } from "vitest";
import { todayIn } from "./window.ts";
import { weeklyLifecycle } from "./weekly-form.ts";
import { weeklyView, weeklyHistory, weeklyAction } from "./weekly-view.ts";
const id = (n: number) =>
	"00000000-0000-7000-8000-" + String(n).padStart(12, "0");
const sunday = "2026-11-01",
	saturday = "2026-11-07",
	next = "2026-11-08";
const r: WeeklyRoutine = {
	id: id(1),
	name: "Nadar",
	description: "",
	sort_key: "",
	start_date: sunday,
	lifecycle: { end_date: null, pauses: [] },
	created_at: 1,
	updated_at: 1,
	archived_at: null,
	deleted_at: null,
	revision: 1,
	quick_step: null,
	history: [
		{
			id: id(2),
			effective_date: sunday,
			goal: { type: "sessions", target: 3 },
		},
	],
};
it("attributes the repeated local hour to one Sunday while retaining both distinct sessions", () => {
	const entries: WeeklyProgressEntry[] = [];
	for (const hour of [5, 6]) {
		const now = Date.parse("2026-11-01T0" + hour + ":30:00Z");
		const day = todayIn("America/New_York", now);
		expect(day).toBe(sunday);
		expect(todayIn("America/Los_Angeles", now)).toBe("2026-10-31");
		const proposal = weeklyAction(
			r,
			entries,
			day,
			day,
			"quick",
			id(hour),
			now
		)!;
		expect(proposal.mutation.week_start).toBe(sunday);
		entries.push({ mutation: proposal.mutation, delta: 1 });
	}
	expect(weeklyView(r, entries, sunday, sunday)?.summary.days[0]?.total).toBe(
		2
	);
	expect(weeklyHistory(r, entries, next).rate).toMatchObject({
		completed: 0,
		possible: 1,
	});
});
it("keeps a paused or excused partial week neutral without adding its balance to the next week", () => {
	const first = weeklyAction(r, [], sunday, sunday, "quick", id(3), 1)!;
	const entries: WeeklyProgressEntry[] = [
		{ mutation: first.mutation, delta: 1 },
	];
	const paused = {
		...r,
		lifecycle: weeklyLifecycle(r, "2026-11-02", saturday)!,
	};
	expect(
		weeklyAction(paused, entries, "2026-11-02", "2026-11-02", "quick", id(4), 2)
	).toBeNull();
	const resumed = {
		...paused,
		lifecycle: weeklyLifecycle(paused, "2026-11-04", "resume")!,
	};
	const excuse = weeklyAction(
		resumed,
		entries,
		saturday,
		saturday,
		"excuse",
		id(5),
		3
	)!;
	entries.push({ mutation: excuse.mutation, delta: 0 });
	expect(weeklyView(resumed, entries, saturday, next)?.summary).toMatchObject({
		kind: "partial",
		excused: true,
		total: 1,
	});
	const undo = weeklyAction(
		resumed,
		entries,
		saturday,
		next,
		"excuse",
		id(6),
		4
	)!;
	entries.push({ mutation: undo.mutation, delta: 0 });
	expect(weeklyView(resumed, entries, saturday, next)?.summary).toMatchObject({
		excused: false,
		total: 1,
	});
	expect(weeklyHistory(resumed, entries, next)).toMatchObject({
		lastMissed: null,
		rate: { possible: 0, ratio: null },
	});
	expect(weeklyView(resumed, entries, next, next)?.summary).toMatchObject({
		total: 0,
		remaining: 3,
	});
});
