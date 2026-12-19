import { z } from "zod";
import { CalendarDate, TimeZone } from "./primitives.ts";
import { InsightsFactsResponse } from "./summary.ts";
import { GoalPullResponse } from "./goal-sync.ts";
import { WeeklyPullResponse } from "./weekly-sync.ts";
import { DesktopTaskMerge } from "./desktop-organization.ts";

/** One account, one calendar range. Entries are in acceptance order.
 * Only interpret the assembled facts after consuming every page. */
export const InsightFacts = InsightsFactsResponse.extend({
	goalStates: GoalPullResponse.shape.states,
	goalEntries: GoalPullResponse.shape.entries,
	weeklyRoutines: WeeklyPullResponse.shape.routines,
	weeklyEntries: WeeklyPullResponse.shape.entries,
	merges: z.array(DesktopTaskMerge),
	recurringOverdueFrom: CalendarDate.optional(),
});
export type InsightFacts = z.infer<typeof InsightFacts>;
const bounds = { from: CalendarDate, to: CalendarDate };
const cursor = z.string().regex(/^i1\.[1-9]\d{0,15}\.[a-f0-9]{64}$/);
export const InsightRangeQuery = z
	.object({
		...bounds,
		limit: z.coerce.number().int().min(1).max(100).optional(),
		cursor: cursor.optional(),
	})
	.refine(({ from, to }) => from <= to);
export type InsightRangeQuery = z.infer<typeof InsightRangeQuery>;
export const InsightRangeResponse = z
	.object({
		...bounds,
		user_id: z.string().min(1),
		today: CalendarDate,
		timezone: TimeZone,
		facts: InsightFacts,
		facts_seq: z.int().nonnegative(),
		organization_version: z.int().nonnegative(),
		has_more: z.boolean(),
		cursor: cursor.optional(),
	})
	.refine((p) => p.from <= p.to && p.has_more === (p.cursor !== undefined));
export type InsightRangeResponse = z.infer<typeof InsightRangeResponse>;
