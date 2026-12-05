import { z } from "zod";
import { CalendarDate, Uuid } from "./primitives.ts";
import { Habit } from "./habit.ts";
import { ReschedulesResponse } from "./reschedule.ts";

export const SummaryQuery = z.object({
	merged: z.literal("1").optional(),
	year: z.coerce.number().int().min(1970).max(9999),
	habit_id: z
		.string()
		.refine(
			(ids) => ids.split(",").every((id) => Uuid.safeParse(id).success),
			"Expected comma-separated UUIDs"
		)
		.optional(),
});
export type SummaryQuery = z.infer<typeof SummaryQuery>;

/** Completion counts for one local date. */
export const SummaryDay = z.object({
	date: CalendarDate,
	completed: z.int().nonnegative(),
	possible: z.int().nonnegative(),
});
export type SummaryDay = z.infer<typeof SummaryDay>;

/**
 * Heatmap data for a year. Includes every date up to the user's today with at
 * least one possible habit (even with nothing completed); dates with nothing
 * possible may be omitted.
 */
export const SummaryResponse = z.object({
	year: z.int(),
	days: z.array(SummaryDay),
});
export type SummaryResponse = z.infer<typeof SummaryResponse>;

export const InsightsFactsResponse = ReschedulesResponse.extend({
	habits: z.array(Habit),
});
