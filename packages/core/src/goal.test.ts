import { describe, it, expect } from "vitest";
import type { GoalVersion, StoredSchedule } from "@habits/contracts";
import {
	applyGoalEdit,
	goalAt,
	goalValue,
	goalVersionAt,
	goalEditDate,
	parseGoalDuration,
	parseGoalQuantity,
	supportsGoal,
} from "./goal.ts";
import { NO_RESCHEDULES, rescheduleIndex } from "./reschedule-index.ts";
import type { SchedulableHabit } from "./schedule.ts";

const mon = "2026-12-14",
	thu = "2026-12-17";
const options = { timeZone: "America/Sao_Paulo", reschedules: NO_RESCHEDULES };
const habit: SchedulableHabit = {
	id: "h",
	start_date: mon,
	schedule: { type: "weekdays", days: [1, 4] },
	archived_at: null,
	deleted_at: null,
};
const pages = {
	type: "quantity",
	unit: "páginas",
	target: 20000,
	step: 5000,
} as const;
describe("exact input", () => {
	it("formats exact thousandths, whole minutes and unknown units", () => {
		expect(goalValue(1234567, pages)).toBe("1.234,567 páginas");
		expect(goalValue(10, pages)).toBe("0,01 páginas");
		expect(goalValue(45, { type: "duration", target: 90, step: 5 })).toBe(
			"45 min"
		);
		expect(goalValue(0, null)).toBe("valor indisponível");
	});
	it("accepts pt-BR decimals and zero for corrections", () => {
		expect(parseGoalQuantity(" 2,5 ")).toBe(2500);
		expect(parseGoalQuantity("0,001")).toBe(1);
		expect(parseGoalQuantity("0")).toBe(0);
		expect(parseGoalQuantity("9007199254740,991")).toBe(
			Number.MAX_SAFE_INTEGER
		);
	});
	it.each([
		"",
		"-1",
		"1e2",
		"1.000",
		"1.000,5",
		"0,0001",
		"9007199254740,992",
		"2,",
	])("rejects %s", (input) => expect(parseGoalQuantity(input)).toBeNull());
	it("validates combined hours and minutes or standalone minutes", () => {
		expect(parseGoalDuration("1", "30")).toBe(90);
		expect(parseGoalDuration("", "90")).toBe(90);
		expect(parseGoalDuration("1", "")).toBe(60);
		for (const [h, m] of [
			["1", "60"],
			["", ""],
			["1,5", ""],
			["-1", "30"],
			["9007199254740991", ""],
		] as const)
			expect(parseGoalDuration(h, m)).toBeNull();
	});
});
describe("goal eligibility and history", () => {
	it("uses the actual schedule", () => {
		for (const schedule of [
			{ type: "once", date: mon },
			{ type: "deadline", due_date: thu },
		] as StoredSchedule[]) {
			expect(supportsGoal(schedule, pages)).toBe(false);
			expect(supportsGoal(schedule, { type: "binary" })).toBe(true);
			expect(
				goalEditDate({ ...habit, schedule }, mon, new Set(), options)
			).toBeNull();
		}
		expect(supportsGoal({ type: "unknown" }, pages)).toBe(false);
		for (const schedule of [
			habit.schedule,
			{ type: "interval", every: 2, anchor_date: mon },
			{ type: "monthly_days", days: [14] },
			{ type: "yearly", month: 12, day: 14 },
		] as StoredSchedule[])
			expect(supportsGoal(schedule, pages)).toBe(true);
	});
	it("keeps prior units, binary history and the origin's target after recovery", () => {
		const versions: GoalVersion[] = [
			{ id: "a", effective_date: mon, goal: pages },
			{ id: "b", effective_date: thu, goal: { ...pages, target: 30000 } },
			{
				id: "c",
				effective_date: "2026-12-21",
				goal: { type: "duration", target: 60, step: 10 },
			},
		];
		expect(goalAt(undefined, mon)).toEqual({ type: "binary" });
		expect(goalAt(versions, "2026-12-13")).toEqual({ type: "binary" });
		expect(goalVersionAt(versions, mon)?.id).toBe("a");
		expect(goalAt(versions, "2026-12-16")).toEqual(pages);
		expect(goalAt(versions, thu)).toMatchObject({ target: 30000 });
		expect(goalAt(versions, "2026-12-21").type).toBe("duration");
	});
	it("skips touched occurrences, including zero totals, and respects the inclusive end", () => {
		expect(goalEditDate(habit, mon, new Set(), options)).toBe(mon);
		expect(goalEditDate(habit, mon, new Set([mon]), options)).toBe(thu);
		expect(
			goalEditDate(
				{ ...habit, lifecycle: { end_date: mon, pauses: [] } },
				mon,
				new Set([mon]),
				options
			)
		).toBeNull();
	});
	it("retains the original version of postponed work", () => {
		const tuesday = "2026-12-15";
		const reschedules = rescheduleIndex(
			[
				{
					id: "m",
					habit_id: "h",
					original_date: mon,
					from_date: mon,
					to_date: tuesday,
					deleted_at: null,
					sequence: 1,
				},
			],
			[]
		);
		expect(
			goalEditDate(habit, tuesday, new Set(), { ...options, reschedules })
		).toBe(thu);
	});
	it("looks beyond long pauses", () => {
		const lifecycle = {
			end_date: null,
			pauses: [{ start_date: mon, resume_date: "2028-01-03" }],
		};
		expect(goalEditDate({ ...habit, lifecycle }, mon, new Set(), options)).toBe(
			"2028-01-03"
		);
	});
});

it("rechecks a goal edit and preserves touched versions even after reversal", () => {
	const mutation = {
		type: "goal.set",
		mutation_id: "m",
		created_at: 0,
		habit_id: "h",
		expected_version_id: null,
		version: { id: "a", effective_date: mon, goal: pages },
	} as const;
	const first = applyGoalEdit(habit, [], mutation, mon, new Set(), options)!;
	expect(first).toEqual([mutation.version]);
	const edit = {
		...mutation,
		mutation_id: "n",
		expected_version_id: "a",
		version: {
			id: "b",
			effective_date: mon,
			goal: { ...pages, target: 30000 },
		},
	};
	expect(applyGoalEdit(habit, first, edit, mon, new Set(), options)).toEqual([
		edit.version,
	]);
	expect(
		applyGoalEdit(habit, first, edit, mon, new Set([mon]), options)
	).toBeNull();
	edit.version.effective_date = thu;
	expect(
		applyGoalEdit(habit, first, edit, mon, new Set([mon]), options)
	).toEqual([...first, edit.version]);
	expect(
		applyGoalEdit(
			habit,
			first,
			{ ...edit, expected_version_id: null },
			mon,
			new Set([mon]),
			options
		)
	).toBeNull();
});
