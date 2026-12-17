import { readDesktopOrganization } from "../repos/desktop-organization.ts";
import {
	DayQuery,
	DayResponse,
	SummaryQuery,
	SummaryResponse,
	InsightsFactsResponse,
} from "@habits/contracts";
import {
	dayView,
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
import { commonErrors, jsonResponse } from "../http/errors.ts";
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
