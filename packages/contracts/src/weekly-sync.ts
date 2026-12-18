import { z } from "zod";
import {
	HabitName,
	HabitDescription,
	RoutineLifecycle,
	SortKey,
} from "./habit.ts";
import { CalendarDate, TimestampMs, Uuid } from "./primitives.ts";
import { SYNC_PROTOCOL_VERSION, SyncCursor, SyncPullQuery } from "./sync.ts";
import {
	WeeklyGoalVersion,
	WeeklyGoalHistory,
	WeeklyGoalSetMutation,
	WeeklyProgressMutation,
	WeeklyProgressEntry,
} from "./weekly-goal.ts";

export const WEEKLY_VERSION_HEADER = "X-Habits-Weekly-Version";
export const WEEKLY_VERSION = 1;
const capability = {
	protocol: z.literal(SYNC_PROTOCOL_VERSION),
	weekly_version: z.literal(WEEKLY_VERSION),
};
const lifecycle = RoutineLifecycle.strict().refine((l) => !l.cancelled);
const order = z.union([SortKey, z.literal("")]);
const step = z.int().positive().nullable();
export const WeeklyRoutine = z.strictObject({
	id: Uuid,
	name: HabitName,
	description: HabitDescription,
	sort_key: order,
	start_date: CalendarDate,
	lifecycle,
	archived_at: TimestampMs.nullable(),
	deleted_at: TimestampMs.nullable(),
	created_at: TimestampMs,
	updated_at: TimestampMs,
	history: WeeklyGoalHistory.refine((rows) => rows.length > 0),
	revision: z.int().positive(),
	quick_step: step,
	quick_step_version_id: Uuid.optional(),
});
export type WeeklyRoutine = z.infer<typeof WeeklyRoutine>;

const identity = { habit_id: Uuid, mutation_id: Uuid, created_at: TimestampMs };
export const WeeklyCreateMutation = z.strictObject({
	...identity,
	type: z.literal("weekly.create"),
	name: HabitName,
	description: HabitDescription.optional(),
	sort_key: SortKey.optional(),
	start_date: CalendarDate,
	lifecycle: lifecycle.optional(),
	version: WeeklyGoalVersion,
});
export type WeeklyCreateMutation = z.infer<typeof WeeklyCreateMutation>;
export const WeeklyUpdateMutation = z.strictObject({
	...identity,
	type: z.literal("weekly.update"),
	expected_revision: z.int().positive(),
	changes: z
		.strictObject({
			name: HabitName.optional(),
			description: HabitDescription.optional(),
			sort_key: SortKey.optional(),
			quick_step: step.optional(),
			lifecycle: lifecycle.optional(),
		})
		.refine((c) => Object.keys(c).length > 0),
});
export type WeeklyUpdateMutation = z.infer<typeof WeeklyUpdateMutation>;
export const WeeklyMutation = z.union([
	WeeklyCreateMutation,
	WeeklyUpdateMutation,
	WeeklyGoalSetMutation,
	WeeklyProgressMutation,
]);
export type WeeklyMutation = z.infer<typeof WeeklyMutation>;

export const WeeklyPushRequest = z.strictObject({
	...capability,
	mutation: WeeklyMutation,
});
export type WeeklyPushRequest = z.infer<typeof WeeklyPushRequest>;
export const WeeklyPushResponse = z.object({
	...capability,
	mutation_id: Uuid,
	revision: z.int().positive(),
	status: z.enum(["applied", "duplicate"]),
});
export type WeeklyPushResponse = z.infer<typeof WeeklyPushResponse>;
export const WeeklyPullResponse = z.object({
	...capability,
	routines: z.array(WeeklyRoutine),
	entries: z.array(WeeklyProgressEntry),
	cursor: SyncCursor,
	has_more: z.boolean(),
	reset: z.boolean().optional(),
	range: z.literal(true).optional(),
	facts_seq: z.int().nonnegative(),
});
export type WeeklyPullResponse = z.infer<typeof WeeklyPullResponse>;
export const WeeklyRangeQuery = SyncPullQuery.extend({
	from: CalendarDate,
	to: CalendarDate,
	habit_id: Uuid.optional(),
}).refine((q) => q.from <= q.to);
export type WeeklyRangeQuery = z.infer<typeof WeeklyRangeQuery>;
