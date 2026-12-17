import { z } from "zod";
import { CalendarDate, TimestampMs, Uuid } from "./primitives.ts";

// Staged separately from Mutation until the server can persist these writes.
// The version identifies the unit and scale. The server supplies the account.
const fields = {
	mutation_id: Uuid,
	created_at: TimestampMs,
	habit_id: Uuid,
	origin_date: CalendarDate,
	goal_version_id: Uuid,
	date: CalendarDate,
};

export const GoalProgressMutation = z
	.discriminatedUnion("type", [
		z.strictObject({
			...fields,
			type: z.literal("progress.add"),
			amount: z.int().positive(),
		}),
		z.strictObject({
			...fields,
			type: z.literal("progress.correct"),
			// Number of accepted entries, including reversals, and balance through date.
			expected_revision: z.int().nonnegative(),
			expected_total: z.int().nonnegative(),
			total: z.int().nonnegative(),
		}),
		z.strictObject({
			...fields,
			type: z.literal("progress.reverse"),
			entry_id: Uuid,
		}),
	])
	.refine(
		(m) =>
			m.date >= m.origin_date &&
			(m.type !== "progress.reverse" || m.entry_id !== m.mutation_id)
	);
export type GoalProgressMutation = z.infer<typeof GoalProgressMutation>;

export const GoalProgressEntry = z
	.strictObject({
		mutation: GoalProgressMutation,
		// Frozen at acceptance. A later reversal must not reinterpret a correction.
		delta: z.int(),
	})
	.refine(({ mutation, delta }) => {
		switch (mutation.type) {
			case "progress.add":
				return delta === mutation.amount;
			case "progress.correct":
				return delta === mutation.total - mutation.expected_total;
			case "progress.reverse":
				return true;
		}
	});
export type GoalProgressEntry = z.infer<typeof GoalProgressEntry>;
