import { describe, expect, it } from "vitest";
import {
	weeklyRate,
	weeklySummary,
	type WeeklySummaryInput,
} from "./weekly-summary.ts";

const sunday = "2026-12-27",
	monday = "2026-12-28",
	tuesday = "2026-12-29",
	thursday = "2026-12-31",
	friday = "2027-01-01",
	saturday = "2027-01-02",
	next = "2027-01-03";
const habit = { id: "h", start_date: sunday };
function summary(
	rows: [string, number][] = [],
	overrides: Partial<WeeklySummaryInput> = {}
) {
	return weeklySummary({
		habit,
		goal: { type: "days", target: 3 },
		date: monday,
		today: saturday,
		balances: new Map(rows),
		excused: false,
		...overrides,
	});
}

describe("weekly progress", () => {
	it("counts dates once, attributes the crossing chronologically and resets on Sunday", () => {
		const rows: [string, number][] = [
			[saturday, 2],
			[monday, 2],
			[friday, 1],
			[tuesday, 1],
			[next, 1],
		];
		const week = summary(rows);
		expect(week).toMatchObject({
			start: sunday,
			end: saturday,
			kind: "full",
			phase: "open",
			total: 4,
			completedOn: friday,
			remaining: 0,
			opportunities: 0,
			ratio: 1,
			outcome: null,
			reminderEligible: false,
		});
		expect(week.days.map((d) => d.total)).toEqual([0, 1, 1, 0, 0, 1, 1]);
		expect(summary(rows, { date: next, today: next })).toMatchObject({
			total: 1,
			remaining: 2,
			completedOn: null,
			opportunities: 6,
		});
		expect(
			summary([[sunday, 2]], { goal: { type: "sessions", target: 3 } })
		).toMatchObject({
			total: 2,
			opportunities: 1,
			infeasible: false,
			reminderEligible: true,
		});
	});
	it("uses exact thousandths and never transfers a surplus", () => {
		const goal = {
			type: "quantity",
			unit: "km",
			step: 2500,
			target: 15000,
		} as const;
		const rows: [string, number][] = [
			[monday, 2500],
			[thursday, 4000],
			[friday, 8500],
			[saturday, 1],
		];
		expect(summary(rows, { goal })).toMatchObject({
			total: 15001,
			completedOn: friday,
			remaining: 0,
			ratio: 1,
		});
		expect(summary(rows, { goal, today: next, date: next })).toMatchObject({
			total: 0,
			ratio: 0,
			remaining: 15000,
		});
	});
	it("reopens a corrected duration and updates a closed result without touching the following week", () => {
		const goal = { type: "duration", target: 240, step: 15 } as const;
		const study = (minutes: number, today: string) =>
			summary(
				[
					[tuesday, minutes],
					[thursday, 60],
					[saturday, 100],
				],
				{ goal, today }
			);
		expect(study(90, next)).toMatchObject({
			total: 250,
			completedOn: saturday,
			outcome: "met",
		});
		expect(study(70, saturday)).toMatchObject({
			total: 230,
			remaining: 10,
			completedOn: null,
			reminderEligible: true,
			outcome: null,
		});
		expect(study(70, next)).toMatchObject({
			outcome: "missed",
			canRegisterToday: false,
			reminderEligible: false,
		});
	});
	it("warns on insufficient dates but never closes an open week early", () => {
		expect(summary([[monday, 1]], { today: friday })).toMatchObject({
			opportunities: 2,
			infeasible: false,
			reminderEligible: true,
		});
		expect(
			summary(
				[
					[monday, 1],
					[friday, 1],
				],
				{ today: friday }
			)
		).toMatchObject({
			opportunities: 1,
			remaining: 1,
			reminderEligible: false,
		});
		expect(summary([[monday, 1]])).toMatchObject({
			infeasible: true,
			phase: "open",
			outcome: null,
			canRegisterToday: true,
			reminderEligible: false,
		});
		expect(summary([], { today: tuesday })).toMatchObject({
			opportunities: 5,
			reminderEligible: false,
		});
		expect(
			summary([], { habit: { ...habit, start_date: friday }, today: friday })
		).toMatchObject({ kind: "partial", opportunities: 2, infeasible: true });
	});
	it("keeps accepted values when paused or excused and omits inactive days from opportunities", () => {
		const paused = {
			...habit,
			lifecycle: {
				end_date: null,
				pauses: [{ start_date: thursday, resume_date: saturday }],
			},
		};
		const rows: [string, number][] = [
			[monday, 1],
			[thursday, 1],
		];
		expect(summary(rows, { habit: paused, today: thursday })).toMatchObject({
			total: 2,
			kind: "partial",
			opportunities: 1,
			canRegisterToday: false,
			reminderEligible: false,
		});
		expect(summary(rows, { habit: paused })).toMatchObject({
			total: 2,
			canRegisterToday: true,
			reminderEligible: true,
		});
		expect(summary(rows, { excused: true })).toMatchObject({
			total: 2,
			reminderEligible: false,
			canRegisterToday: false,
			infeasible: false,
		});
		expect(summary(rows)).toMatchObject({
			total: 2,
			canRegisterToday: true,
			reminderEligible: true,
		});
		expect(summary([], { date: next })).toMatchObject({
			phase: "future",
			canRegisterToday: false,
			reminderEligible: false,
		});
		expect(
			summary([], { habit: { ...habit, start_date: next } })
		).toMatchObject({
			kind: "inactive",
			infeasible: false,
			reminderEligible: false,
		});
	});
	it("rejects invalid balances and unsafe accumulation", () => {
		for (const n of [-1, 0.1, Number.MAX_SAFE_INTEGER + 1])
			expect(() => summary([[monday, n]])).toThrow(RangeError);
		expect(() =>
			summary(
				[
					[monday, Number.MAX_SAFE_INTEGER],
					[friday, 1],
				],
				{ goal: { type: "sessions", target: 3 } }
			)
		).toThrow(RangeError);
	});
});

describe("weekly rate", () => {
	it("counts the closing Saturday once per habit and replaces outdated snapshots", () => {
		const met = summary(
			[
				[monday, 1],
				[friday, 1],
				[saturday, 1],
			],
			{ today: next }
		);
		const alsoMet = { ...met, habitId: "second" };
		const missed = summary([], {
			today: next,
			habit: { ...habit, id: "third" },
		});
		const excused = summary([], {
			today: next,
			habit: { ...habit, id: "fourth" },
			excused: true,
		});
		const partial = summary(
			[
				[tuesday, 1],
				[friday, 1],
				[saturday, 1],
			],
			{ today: next, habit: { id: "fifth", start_date: tuesday } }
		);
		expect(partial).toMatchObject({
			completedOn: saturday,
			kind: "partial",
			outcome: null,
		});
		const weeks = [met, met, alsoMet, missed, excused, partial];
		expect(weeklyRate(weeks, sunday, thursday)).toEqual({
			completed: 0,
			possible: 0,
			ratio: null,
		});
		expect(weeklyRate(weeks, saturday, saturday)).toEqual({
			completed: 2,
			possible: 3,
			ratio: 2 / 3,
		});
		expect(
			weeklyRate([...weeks, { ...excused, habitId: "h" }], friday, next)
		).toEqual({ completed: 1, possible: 2, ratio: 0.5 });
		expect(
			weeklyRate([summary(), partial, excused], friday, next).ratio
		).toBeNull();
	});
});
