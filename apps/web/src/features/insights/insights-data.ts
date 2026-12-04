import type { SummaryDay } from "@habits/contracts";
import { addDays, periodProgress, type CalendarDate } from "@habits/core";

export function insightPeriods(
	days: readonly SummaryDay[],
	today: CalendarDate,
	weeks: 4 | 12
) {
	const to = addDays(today, -1);
	const from = addDays(to, 1 - weeks * 7);
	const previousTo = addDays(from, -1);
	const previousFrom = addDays(previousTo, 1 - weeks * 7);
	return {
		from,
		to,
		previousFrom,
		previousTo,
		current: periodProgress(days, from, to),
		previous: periodProgress(days, previousFrom, previousTo),
	};
}
