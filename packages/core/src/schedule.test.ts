import { describe, expect, it } from "vitest";
import { resolveRoutineEnd, isValidLifecycle } from "./lifecycle.ts";
import { eachDay } from "./dates.ts";
import {
	countOn,
	isHabitPossibleOn,
	matchesSchedule,
	nextOccurrence,
	occurrencesBetween,
	type SchedulableHabit,
} from "./schedule.ts";
import { NO_RESCHEDULES } from "./reschedule-index.ts";

const everyDay = { type: "weekdays", days: [0, 1, 2, 3, 4, 5, 6] } as const;
const sp = { reschedules: NO_RESCHEDULES, timeZone: "America/Sao_Paulo" };

function habit(overrides: Partial<SchedulableHabit> = {}): SchedulableHabit {
	return {
		id: "h",
		schedule: { type: "weekdays", days: [...everyDay.days] },
		start_date: "2026-01-01",
		archived_at: null,
		deleted_at: null,
		...overrides,
	};
}

describe("routine end", () => {
	it("counts the first day and crosses calendar boundaries", () => {
		expect(resolveRoutineEnd("2026-12-10", { days: 7 })).toBe("2026-12-16");
		expect(resolveRoutineEnd("2026-12-31", { days: 2 })).toBe("2027-01-01");
		expect(resolveRoutineEnd("2028-02-28", { days: 2 })).toBe("2028-02-29");
		expect(resolveRoutineEnd("9999-12-31", { days: 1 })).toBe("9999-12-31");
	});

	it("rejects invalid dates, reversed periods and invalid durations", () => {
		expect(() => resolveRoutineEnd("2026-02-29", null)).toThrow(RangeError);
		for (const end of ["2025-12-31", "2026-02-29"]) {
			expect(() => resolveRoutineEnd("2026-01-01", end)).toThrow(RangeError);
		}
		for (const days of [-1, 0, 1.5, NaN, Infinity, 2]) {
			expect(() => resolveRoutineEnd("9999-12-31", { days })).toThrow(
				RangeError
			);
		}
	});

	it("allows a single day and preserves completions after a shortened period", () => {
		const routine = habit({
			lifecycle: {
				end_date: resolveRoutineEnd("2026-01-01", "2026-01-01"),
				pauses: [],
			},
		});
		expect(isHabitPossibleOn(routine, "2026-01-01", sp)).toBe(true);
		expect(nextOccurrence(routine, "2026-01-02", sp)).toBeNull();
		expect(countOn(routine, "2026-01-02", false, sp)).toEqual({
			counted: false,
			done: false,
		});
		expect(countOn(routine, "2026-01-02", true, sp)).toEqual({
			counted: true,
			done: true,
		});
	});

	it("limits scheduled days without forcing an occurrence on the last day", () => {
		const routine = habit({
			schedule: { type: "weekdays", days: [1, 3] },
			lifecycle: {
				end_date: resolveRoutineEnd("2026-01-01", { days: 8 }),
				pauses: [],
			},
		});
		expect(occurrencesBetween(routine, "2026-01-01", "2026-01-31", sp)).toEqual(
			["2026-01-05", "2026-01-07"]
		);
		expect(nextOccurrence(routine, "2026-01-08", sp)).toBeNull();
	});

	it("keeps the earlier archive cutoff and leaves open periods unchanged", () => {
		const open = habit({
			lifecycle: {
				end_date: resolveRoutineEnd("2026-01-01", null),
				pauses: [],
			},
		});
		expect(nextOccurrence(open, "2030-01-01", sp)).toBe("2030-01-01");
		const archived = habit({
			lifecycle: { end_date: "2026-01-31", pauses: [] },
			archived_at: Date.UTC(2026, 0, 10, 1),
		});
		expect(nextOccurrence(archived, "2026-01-10", sp)).toBeNull();
	});

	it("keeps the original date for single-date and deadline tasks", () => {
		const date = "2026-01-10";
		const lifecycle = { end_date: "2026-01-05", pauses: [] };
		const once = habit({ schedule: { type: "once", date } });
		const deadline = habit({
			schedule: { type: "deadline", due_date: date },
		});
		expect(isValidLifecycle({ ...once, lifecycle })).toBe(false);
		expect(isValidLifecycle({ ...deadline, lifecycle })).toBe(false);
		expect(nextOccurrence(once, "2026-01-01", sp)).toBe(date);
		expect(nextOccurrence(deadline, "2026-01-01", sp)).toBe(date);
	});
});

describe("matchesSchedule", () => {
	it("matches the chosen weekdays only", () => {
		const mondayWednesday = { type: "weekdays", days: [1, 3] } as const;
		const week = eachDay("2026-01-04", "2026-01-10"); // Sunday..Saturday
		expect(
			week.filter((date) =>
				matchesSchedule(
					{ ...mondayWednesday, days: [...mondayWednesday.days] },
					date
				)
			)
		).toEqual(["2026-01-05", "2026-01-07"]);
	});
});

describe("isHabitPossibleOn", () => {
	it("starts counting on start_date for a habit created mid-week", () => {
		// 2026-01-07 is a Wednesday.
		const created = habit({ start_date: "2026-01-07" });
		const week = eachDay("2026-01-04", "2026-01-10");
		expect(week.filter((date) => isHabitPossibleOn(created, date, sp))).toEqual(
			["2026-01-07", "2026-01-08", "2026-01-09", "2026-01-10"]
		);
	});

	it("keeps the archive day possible and drops the days after it", () => {
		// 2026-01-10T01:00Z is 2026-01-09 22:00 in São Paulo.
		const archived = habit({ archived_at: Date.UTC(2026, 0, 10, 1) });
		expect(isHabitPossibleOn(archived, "2026-01-09", sp)).toBe(true);
		expect(isHabitPossibleOn(archived, "2026-01-10", sp)).toBe(false);
	});

	it("derives the archive day from the user's time zone", () => {
		const archived = habit({ archived_at: Date.UTC(2026, 0, 10, 1) });
		// Same instant is already 2026-01-10 10:00 in Tokyo.
		expect(
			isHabitPossibleOn(archived, "2026-01-10", {
				reschedules: NO_RESCHEDULES,
				timeZone: "Asia/Tokyo",
			})
		).toBe(true);
		expect(isHabitPossibleOn(archived, "2026-01-10", sp)).toBe(false);
	});

	it("is never possible once deleted", () => {
		expect(isHabitPossibleOn(habit({ deleted_at: 1 }), "2026-01-05", sp)).toBe(
			false
		);
	});

	it("crosses the year boundary using the weekday of each date", () => {
		const sundays = habit({
			schedule: { type: "weekdays", days: [0] },
			start_date: "2025-12-01",
		});
		expect(
			eachDay("2025-12-25", "2026-01-10").filter((date) =>
				isHabitPossibleOn(sundays, date, sp)
			)
		).toEqual(["2025-12-28", "2026-01-04"]);
	});

	it("handles Feb 29 in a leap year", () => {
		const thursdays = habit({
			schedule: { type: "weekdays", days: [4] },
			start_date: "2024-01-01",
		});
		expect(isHabitPossibleOn(thursdays, "2024-02-29", sp)).toBe(true);
	});
});
