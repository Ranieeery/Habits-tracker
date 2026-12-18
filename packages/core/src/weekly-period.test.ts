import type {
	WeeklyGoalSetMutation,
	WeeklyGoalVersion,
} from "@habits/contracts";
import { describe, expect, it } from "vitest";
import { localDateAt } from "./dates.ts";
import {
	weeklyPeriod,
	weeklyVersionAt,
	weeklyGoalEditDate,
	applyWeeklyGoalEdit,
	weeklyQuickStep,
} from "./weekly-period.ts";

const untouched = new Set<string>();
const sun = "2026-12-27",
	sat = "2027-01-02",
	next = "2027-01-03";
const habit = { id: "h", start_date: sun, archived_at: null, deleted_at: null };
const version: WeeklyGoalVersion = {
	id: "a",
	effective_date: sun,
	goal: { type: "days", target: 3 },
};
const future: WeeklyGoalVersion = {
	id: "b",
	effective_date: next,
	goal: { type: "quantity", target: 15000, unit: "km", step: 1000 },
};
const create: WeeklyGoalSetMutation = {
	type: "weekly.set",
	habit_id: "h",
	expected_version_id: null,
	created_at: 1,
	mutation_id: "m",
	version,
};
const change: WeeklyGoalSetMutation = {
	...create,
	expected_version_id: "a",
	mutation_id: "n",
	version: future,
};

describe("weekly calendar", () => {
	it("attributes the whole week to the same Sunday across years and includes the last active Saturday", () => {
		const routine = { ...habit, lifecycle: { end_date: sat, pauses: [] } };
		const week = weeklyPeriod(routine, sun);
		expect(week).toMatchObject({ start: sun, end: sat, kind: "full" });
		expect(week.activeDates).toHaveLength(7);
		expect(weeklyPeriod(routine, sat)).toEqual(week);
		expect(weeklyPeriod(routine, next)).toMatchObject({
			kind: "inactive",
			activeDates: [],
		});
		expect(weeklyPeriod(routine, "2026-12-26").kind).toBe("inactive");
	});
	it("starts a new week at account midnight, including across a daylight saving change", () => {
		const zone = "America/New_York";
		const routine = { start_date: "2026-01-01" };
		const start = Date.parse("2026-03-08T05:00:00Z");
		const weekAt = (instant: number) =>
			weeklyPeriod(routine, localDateAt(instant, zone));
		expect(weekAt(start - 1).start).toBe("2026-03-01");
		expect(weekAt(start)).toMatchObject({
			start: "2026-03-08",
			end: "2026-03-14",
			kind: "full",
		});
		expect(weekAt(Date.parse("2026-03-15T03:59:59Z"))).toEqual(weekAt(start));
		expect(weekAt(Date.parse("2026-03-15T04:00:00Z")).start).toBe("2026-03-15");
	});
	it("limits partial periods to real dates, including leap day and the return from a pause", () => {
		const routine = {
			start_date: "2028-02-28",
			lifecycle: {
				end_date: "2028-03-03",
				pauses: [{ start_date: "2028-03-01", resume_date: "2028-03-03" }],
			},
		};
		expect(weeklyPeriod(routine, "2028-02-29")).toEqual({
			kind: "partial",
			start: "2028-02-27",
			end: "2028-03-04",
			activeDates: ["2028-02-28", "2028-02-29", "2028-03-03"],
		});
	});
	it("excludes a fully paused week and restores eligibility on the exact return date", () => {
		const routine = {
			...habit,
			lifecycle: {
				end_date: null,
				pauses: [{ start_date: sun, resume_date: next }],
			},
		};
		expect(weeklyPeriod(routine, sat).kind).toBe("inactive");
		expect(weeklyPeriod(routine, next).kind).toBe("full");
		expect(weeklyGoalEditDate(routine, [version], sun)).toBe(next);
	});
});

describe("weekly versions", () => {
	it("anchors the initial rule on Sunday without authorizing earlier dates", () => {
		const friday = { ...habit, start_date: "2027-01-01" };
		expect(weeklyPeriod(friday, sat)).toMatchObject({
			kind: "partial",
			activeDates: ["2027-01-01", sat],
		});
		expect(
			applyWeeklyGoalEdit(friday, [], create, friday.start_date, untouched)
		).toEqual([version]);
		expect(weeklyVersionAt([version], "2026-12-26")).toBeUndefined();
		expect(weeklyVersionAt([version], sat)).toBe(version);
		expect(
			applyWeeklyGoalEdit(
				friday,
				[],
				{
					...create,
					version: { ...version, effective_date: friday.start_date },
				},
				friday.start_date,
				untouched
			)
		).toBeNull();
	});
	it("retains the old rule and replaces only an unstarted version", () => {
		const first = [version];
		const history = applyWeeklyGoalEdit(habit, first, change, sun, untouched)!;
		expect(history).toEqual([version, future]);
		expect(first).toEqual([version]);
		const replacement: WeeklyGoalVersion = {
			...future,
			id: "c",
			goal: { type: "quantity", target: 15000, unit: "m", step: 1000 },
		};
		const replace = {
			...change,
			expected_version_id: "b",
			version: replacement,
		};
		const edited = applyWeeklyGoalEdit(
			habit,
			history,
			replace,
			sat,
			untouched
		)!;
		expect(weeklyVersionAt(edited, sat)).toBe(version);
		expect(weeklyVersionAt(edited, next)).toBe(replacement);
		expect(history[1]).toBe(future);
		expect(
			applyWeeklyGoalEdit(habit, history, replace, next, untouched)
		).toBeNull();
		expect(
			applyWeeklyGoalEdit(
				habit,
				history,
				{ ...replace, expected_version_id: "a" },
				sat,
				untouched
			)
		).toBeNull();
	});
	it("rejects wrong routines, reused version ids, inactive routines and edits after an inclusive end", () => {
		expect(
			applyWeeklyGoalEdit(
				habit,
				[version],
				{ ...change, habit_id: "other" },
				sat,
				untouched
			)
		).toBeNull();
		expect(
			applyWeeklyGoalEdit(
				habit,
				[version],
				{ ...change, version: { ...future, id: "a" } },
				sat,
				untouched
			)
		).toBeNull();
		expect(
			weeklyGoalEditDate({ ...habit, archived_at: 1 }, [version], sun)
		).toBeNull();
		expect(
			weeklyGoalEditDate({ ...habit, deleted_at: 1 }, [version], sun)
		).toBeNull();
		expect(
			weeklyGoalEditDate(
				{ ...habit, lifecycle: { end_date: sat, pauses: [] } },
				[version],
				sun
			)
		).toBeNull();
		expect(
			weeklyGoalEditDate(
				{ ...habit, lifecycle: { end_date: next, pauses: [] } },
				[version],
				sun
			)
		).toBe(next);
		expect(weeklyGoalEditDate(habit, [version], "9999-12-31")).toBeNull();
	});
	it("uses a separate immediate step without introducing a version or changing units", () => {
		const goal = { type: "duration", target: 240, step: 15 } as const;
		expect(weeklyQuickStep(goal, 30)).toBe(30);
		expect(weeklyQuickStep(goal)).toBe(15);
		for (const n of [0, -1, 0.5, 241, Infinity, NaN])
			expect(weeklyQuickStep(goal, n)).toBeNull();
		expect(weeklyQuickStep(version.goal)).toBe(1);
		expect(weeklyQuickStep({ type: "sessions", target: 3 }, 2)).toBeNull();
		expect(
			applyWeeklyGoalEdit(
				habit,
				[{ ...version, goal }],
				{ ...change, version: { ...future, goal: { ...goal, step: 30 } } },
				sat,
				untouched
			)
		).toBeNull();
	});
});
it("guards a touched Sunday after the account time zone moves back to Saturday", () => {
	expect(
		applyWeeklyGoalEdit(habit, [version], change, sat, new Set([next]))
	).toBeNull();
	const replacement = {
		...change,
		expected_version_id: future.id,
		version: { ...future, id: "c", goal: { type: "sessions", target: 2 } },
	} as const;
	expect(
		applyWeeklyGoalEdit(
			habit,
			[version, future],
			replacement,
			sat,
			new Set([next])
		)
	).toBeNull();
	expect(
		applyWeeklyGoalEdit(
			habit,
			[version, future],
			replacement,
			sat,
			new Set([sun])
		)
	).toEqual([version, replacement.version]);
});
it("rejects a version whose week would end outside the calendar", () => {
	expect(
		weeklyGoalEditDate({ ...habit, start_date: "9999-12-31" }, [], sat)
	).toBeNull();
});

it("rejects a misaligned version even when reading a later week", () => {
	expect(
		weeklyVersionAt([{ ...version, effective_date: sat }], next)
	).toBeUndefined();
});
