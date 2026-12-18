import { z } from "zod";
import { CalendarDate, TimestampMs, Uuid } from "./primitives.ts";

/** Wire values are safe integers in thousandths of a unit or whole minutes. */
export const GOAL_QUANTITY_SCALE = 1000;
const amounts = {
	target: z.int().positive(),
	step: z.int().positive(),
};

const quantity = z.strictObject({
	type: z.literal("quantity"),
	...amounts,
	unit: z.string().trim().min(1).max(40),
});
const duration = z.strictObject({ type: z.literal("duration"), ...amounts });
const binary = z.strictObject({ type: z.literal("binary") });

function validStep(
	goal: z.infer<typeof quantity | typeof duration | typeof binary>
) {
	return goal.type === "binary" || goal.step <= goal.target;
}
const stepIssue = { message: "Increment exceeds target", path: ["step"] };

export const QuantitativeGoal = z
	.discriminatedUnion("type", [quantity, duration])
	.refine(validStep, stepIssue);
export type QuantitativeGoal = z.infer<typeof QuantitativeGoal>;

export const Goal = z
	.discriminatedUnion("type", [binary, quantity, duration])
	.refine(validStep, stepIssue);
export type Goal = z.infer<typeof Goal>;

export const GoalVersion = z.strictObject({
	id: Uuid,
	effective_date: CalendarDate,
	goal: Goal,
});
export type GoalVersion = z.infer<typeof GoalVersion>;

/** Absence of an applicable version means binary tracking. */
export const GoalHistory = z
	.array(GoalVersion)
	.refine(
		(rows) =>
			rows.every(
				(v, i) => i === 0 || rows[i - 1]!.effective_date < v.effective_date
			) && new Set(rows.map((v) => v.id)).size === rows.length,
		"Goal versions need distinct ids and strictly increasing effective dates"
	);
export type GoalHistory = z.infer<typeof GoalHistory>;

// Deliberately outside Mutation until goal-aware persistence is available.
export const GoalSetMutation = z.strictObject({
	type: z.literal("goal.set"),
	mutation_id: Uuid,
	created_at: TimestampMs,
	habit_id: Uuid,
	expected_version_id: Uuid.nullable(),
	version: GoalVersion,
});
export type GoalSetMutation = z.infer<typeof GoalSetMutation>;
