import { z } from "zod";
import { GoalHistory, GoalSetMutation } from "./goal.ts";
import { GoalProgressMutation, GoalProgressEntry } from "./goal-progress.ts";
import { Uuid } from "./primitives.ts";
import { SYNC_PROTOCOL_VERSION, SyncCursor } from "./sync.ts";

export const GOAL_VERSION_HEADER = "X-Habits-Goal-Version";
export const GOAL_VERSION = 1;
const capability = {
	protocol: z.literal(SYNC_PROTOCOL_VERSION),
	goal_version: z.literal(GOAL_VERSION),
};

// A single occurrence write per request bounds CAS retries and D1 statements.
// The dedicated paths fail closed on servers predating quantitative goals.
export const GoalMutation = z.union([GoalSetMutation, GoalProgressMutation]);
export type GoalMutation = z.infer<typeof GoalMutation>;
export const GoalPushRequest = z.strictObject({
	...capability,
	mutation: GoalMutation,
});
export type GoalPushRequest = z.infer<typeof GoalPushRequest>;
export const GoalPushResponse = z.object({
	...capability,
	mutation_id: Uuid,
	status: z.enum(["applied", "duplicate"]),
});
export type GoalPushResponse = z.infer<typeof GoalPushResponse>;

export const GoalPullResponse = z.object({
	...capability,
	states: z.array(
		z.object({
			habit_id: Uuid,
			history: GoalHistory,
			revision: z.int().nonnegative(),
		})
	),
	entries: z.array(GoalProgressEntry),
	cursor: SyncCursor,
	has_more: z.boolean(),
	facts_seq: z.int().nonnegative(),
	reset: z.boolean().optional(),
});
export type GoalPullResponse = z.infer<typeof GoalPullResponse>;
