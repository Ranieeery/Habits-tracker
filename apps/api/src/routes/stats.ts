import { readDesktopOrganization } from "../repos/desktop-organization.ts";
import { clientScheduleVersion } from "../http/schedule-version.ts";
import { readInsightPage } from "../repos/insight-range.ts";
import {
	GOAL_VERSION,
	GOAL_VERSION_HEADER,
	WEEKLY_VERSION,
	WEEKLY_VERSION_HEADER,
	SCHEDULE_VERSION,
	InsightRangeQuery,
	InsightRangeResponse,
	DayQuery,
	DayResponse,
	SummaryQuery,
	SummaryResponse,
	InsightsFactsResponse,
} from "@habits/contracts";
import {
	dayView,
	insightBounds,
	firstDayOfYear,
	lastDayOfYear,
	overdueRange,
	rescheduleIndex,
	mergedDay,
	summarizeMergedYear,
	todayView,
	addDays,
} from "@habits/core";
import { hiddenGoals } from "../http/goal-access.ts";
import { createRoute } from "@hono/zod-openapi";
import { router } from "../http/context.ts";
import {
	commonErrors,
	jsonResponse,
	conflictError,
	errorBody,
} from "../http/errors.ts";
import { userToday } from "../http/today.ts";
import { listLiveCompletions } from "../repos/completions.ts";
import { listHabits } from "../repos/habits.ts";
import { listLiveReschedules } from "../repos/reschedules.ts";

const tags = ["stats"];

const dayRoute = createRoute({
	method: "get",
	path: "/day",
	tags,
	summary:
		"Habits possible on a local date and which were completed; on the user's today, also the overdue ones",
	request: { query: DayQuery },
	responses: { 200: jsonResponse(DayResponse, "Day"), ...commonErrors },
});

const summaryRoute = createRoute({
	method: "get",
	path: "/summary",
	tags,
	summary: "Heatmap data for a year, up to the user's today",
	request: { query: SummaryQuery },
	responses: { 200: jsonResponse(SummaryResponse, "Summary"), ...commonErrors },
});

const insightRange = createRoute({
	method: "get",
	path: "/insights/range",
	tags,
	summary:
		"Paged insight facts for up to 366 local dates. Requires current schedule, goal and weekly versions.",
	request: { query: InsightRangeQuery },
	responses: {
		200: jsonResponse(InsightRangeResponse, "One snapshot page"),
		...commonErrors,
		...conflictError,
	},
});

// A cursor detects a different snapshot, account or range. It is never
// used for authorization: every SQL query is scoped to the session.
async function pageCursor(after: number, scope: string) {
	const digest = await crypto.subtle.digest(
		"SHA-256",
		new TextEncoder().encode(JSON.stringify([scope, after]))
	);
	const hex = Array.from(new Uint8Array(digest), (b) =>
		b.toString(16).padStart(2, "0")
	).join("");
	return `i1.${after}.${hex}`;
}

const insightsRoute = createRoute({
	method: "get",
	path: "/insights",
	tags,
	summary:
		"Facts for the last 24 weeks and deadline or postponement exceptions",
	responses: {
		200: jsonResponse(InsightsFactsResponse, "Insights facts"),
		...commonErrors,
	},
});

// One query per table; "possible" and the counts come from core, the same
// functions the mobile app runs on its local database.
export const statsRoutes = router()
	.openapi(insightRange, async (c) => {
		if (
			clientScheduleVersion(c) < SCHEDULE_VERSION ||
			c.req.header(GOAL_VERSION_HEADER) !== String(GOAL_VERSION) ||
			c.req.header(WEEKLY_VERSION_HEADER) !== String(WEEKLY_VERSION)
		)
			return c.json(
				errorBody("validation_error", "Unsupported insights client"),
				422
			);
		const { db, userId, config } = c.var;
		const { today, timeZone } = await userToday(c);
		const { from, to, cursor, limit = 100 } = c.req.valid("query");
		const after = cursor ? Number(cursor.split(".")[1]) : 0;

		const rollout = config.recurringOverdueFrom;
		const recurringOverdueFrom =
			rollout && rollout <= today ? rollout : undefined;
		const bounds = insightBounds({ from, to }, today, recurringOverdueFrom);
		if (!Number.isSafeInteger(after) || !bounds)
			return c.json(
				errorBody("validation_error", "Invalid insights range"),
				422
			);
		const { facts, facts_seq, organization_version, next } =
			await readInsightPage(db, userId, bounds, after, limit);
		const scope = JSON.stringify([
			userId,
			from,
			to,
			today,
			timeZone,
			recurringOverdueFrom,
			facts_seq,
			organization_version,
		]);
		if (cursor && cursor !== (await pageCursor(after, scope)))
			return c.json(errorBody("conflict", "Restart the insights range"), 409);
		if (recurringOverdueFrom) facts.recurringOverdueFrom = recurringOverdueFrom;
		return c.json(
			{
				from,
				to,
				user_id: userId,
				today,
				timezone: timeZone,
				facts,
				facts_seq,
				organization_version,
				has_more: next !== undefined,
				...(next !== undefined && { cursor: await pageCursor(next, scope) }),
			},
			200
		);
	})
	.openapi(insightsRoute, async (c) => {
		const { db, userId } = c.var;
		const { today } = await userToday(c);
		const [allHabits, allCompletions, allMoves, hidden] = await Promise.all([
			listHabits(db, userId),
			listLiveCompletions(db, userId, addDays(today, -168), addDays(today, -1)),
			listLiveReschedules(db, userId),
			hiddenGoals(c),
		]);
		const habits = allHabits.filter((h) => !hidden.has(h.id));
		const completions = allCompletions.filter((h) => !hidden.has(h.habit_id));
		const reschedules = allMoves.filter((h) => !hidden.has(h.habit_id));
		return c.json(
			{
				habits,
				completions: completions.map((item) => ({ ...item, deleted_at: null })),
				reschedules,
			},
			200
		);
	})
	.openapi(dayRoute, async (c) => {
		const { date, overdue_policy, merged } = c.req.valid("query");
		const { db, userId } = c.var;
		const { timeZone, today } = await userToday(c);
		// Today also lists the overdue fixed-day habits (2.8.0), which need the
		// completions of the last OVERDUE_DAYS: same query, wider range.
		const isToday = date === today;
		const { recurringOverdueFrom: rollout } = c.var.config;
		const recurringOverdueFrom =
			isToday && overdue_policy === "recurring" && rollout && rollout <= today
				? rollout
				: undefined;
		const range = isToday ? overdueRange(today) : { from: date, to: date };
		// 2.16.0: the postponed occurrences (the completions of their habits
		// come with the same statement).
		const [allHabits, allCompletions, allMoves, hidden] = await Promise.all([
			listHabits(db, userId),
			listLiveCompletions(
				db,
				userId,
				range.from,
				range.to,
				recurringOverdueFrom
			),
			listLiveReschedules(db, userId),
			hiddenGoals(c),
		]);
		const habits = allHabits.filter((h) => !hidden.has(h.id));
		const completions = allCompletions.filter((h) => !hidden.has(h.habit_id));
		const reschedules = allMoves.filter((h) => !hidden.has(h.habit_id));
		const view = isToday ? todayView : dayView;
		const day = view(habits, completions, date, {
			timeZone,
			...(recurringOverdueFrom && { recurringOverdueFrom }),
			reschedules: rescheduleIndex(reschedules, completions),
		});
		return c.json(
			merged
				? mergedDay(
						day,
						habits,
						(await readDesktopOrganization(db, userId)).merges
					)
				: day,
			200
		);
	})
	.openapi(summaryRoute, async (c) => {
		const { year, habit_id, merged } = c.req.valid("query");
		const { db, userId } = c.var;
		const { timeZone, today } = await userToday(c);
		const from = firstDayOfYear(year);
		const yearEnd = lastDayOfYear(year);
		const to = today < yearEnd ? today : yearEnd;
		if (to < from) return c.json({ year, days: [] }, 200);

		const [allHabits, allCompletions, allMoves, hidden] = await Promise.all([
			listHabits(db, userId),
			listLiveCompletions(db, userId, from, to),
			listLiveReschedules(db, userId),
			hiddenGoals(c),
		]);
		const habits = allHabits.filter((h) => !hidden.has(h.id));
		const completions = allCompletions.filter((h) => !hidden.has(h.habit_id));
		const reschedules = allMoves.filter((h) => !hidden.has(h.habit_id));
		const scope = habit_id ? new Set(habit_id.split(",")) : null;
		const days = summarizeMergedYear(
			habits,
			completions,
			{
				year,
				today,
				timeZone,
				reschedules: rescheduleIndex(reschedules, completions),
			},
			merged ? (await readDesktopOrganization(db, userId)).merges : [],
			scope ?? undefined
		);
		return c.json({ year, days }, 200);
	});
