import { z } from "zod";
import { QuantitativeGoal } from "./goal.ts";
import { CalendarDate, TimestampMs, Uuid } from "./primitives.ts";

// Independent of daily schedules and protocol 1 until weekly storage is available.
export const WeeklyGoal = z.union([
	z.strictObject({ type: z.literal("days"), target: z.int().min(1).max(7) }),
	z.strictObject({ type: z.literal("sessions"), target: z.int().positive() }),
	QuantitativeGoal,
]);
export type WeeklyGoal = z.infer<typeof WeeklyGoal>;

// Calendar alignment and lifecycle eligibility are checked by core.
export const WeeklyGoalVersion = z.strictObject({
	id: Uuid,
	effective_date: CalendarDate,
	goal: WeeklyGoal,
});
export type WeeklyGoalVersion = z.infer<typeof WeeklyGoalVersion>;
export const WeeklyGoalHistory = z
	.array(WeeklyGoalVersion)
	.refine(
		(rows) =>
			rows.every(
				(v, i) => !i || rows[i - 1]!.effective_date < v.effective_date
			) && new Set(rows.map((v) => v.id)).size === rows.length,
		"Weekly versions need unique ids and strictly increasing dates"
	);
export type WeeklyGoalHistory = z.infer<typeof WeeklyGoalHistory>;

const identity = { mutation_id: Uuid, habit_id: Uuid, created_at: TimestampMs };
export const WeeklyGoalSetMutation = z.strictObject({
	...identity,
	type: z.literal("weekly.set"),
	expected_version_id: Uuid.nullable(),
	version: WeeklyGoalVersion,
});
export type WeeklyGoalSetMutation = z.infer<typeof WeeklyGoalSetMutation>;

const week = { ...identity, week_start: CalendarDate, goal_version_id: Uuid };
const dated = { ...week, date: CalendarDate };
const expected_revision = z.int().nonnegative();
// Revision counts all accepted operations for the week. Independent additions
// commute, whereas a correction replaces only the chosen date's subtotal.
export const WeeklyProgressMutation = z
	.discriminatedUnion("type", [
		z.strictObject({
			...dated,
			type: z.literal("weekly.mark"),
			marked: z.boolean(),
			expected_revision,
		}),
		z.strictObject({
			...dated,
			type: z.literal("weekly.add"),
			amount: z.int().positive(),
		}),
		z.strictObject({
			...dated,
			type: z.literal("weekly.correct"),
			total: z.int().nonnegative(),
			expected_total: z.int().nonnegative(),
			expected_revision,
		}),
		z.strictObject({
			...dated,
			type: z.literal("weekly.reverse"),
			entry_id: Uuid,
		}),
		z.strictObject({
			...week,
			type: z.literal("weekly.excuse"),
			excused: z.boolean(),
			expected_revision,
		}),
	])
	.refine(
		(m) =>
			m.type === "weekly.excuse" ||
			(m.date >= m.week_start &&
				(m.type !== "weekly.reverse" || m.entry_id !== m.mutation_id))
	);
export type WeeklyProgressMutation = z.infer<typeof WeeklyProgressMutation>;

export const WeeklyProgressEntry = z
	.strictObject({ mutation: WeeklyProgressMutation, delta: z.int() })
	.refine(({ mutation: m, delta }) => {
		switch (m.type) {
			case "weekly.add":
				return delta === m.amount;
			case "weekly.mark":
				return delta === (m.marked ? 1 : -1);
			case "weekly.correct":
				return delta !== 0 && delta === m.total - m.expected_total;
			case "weekly.reverse":
				return delta !== 0;
			case "weekly.excuse":
				return delta === 0;
		}
	});
export type WeeklyProgressEntry = z.infer<typeof WeeklyProgressEntry>;
