import { OVERDUE_DAYS } from "./overdue.ts";
import { MAX_OCCURRENCE_RANGE_DAYS } from "./schedule.ts";
import {
	isCalendarDate,
	addDays,
	daysInMonth,
	diffInDays,
	formatCalendarDate,
	parseCalendarDate,
	startOfWeek,
	weekdayOf,
	type CalendarDate,
} from "./dates.ts";
import { heatmapPeriod, type HeatmapPeriod } from "./heatmap.ts";
import { insightPeriods } from "./insights.ts";

import type { DateWindow } from "./window.ts";

/** Shared read bounds for D1 and SQLite. Keep the display interval separate
 * from the surrounding records needed to explain cross-boundary recoveries. */
export function insightBounds(
	{ from, to }: DateWindow,
	today: CalendarDate,
	recurringOverdueFrom?: CalendarDate
) {
	if (
		!isCalendarDate(from) ||
		!isCalendarDate(to) ||
		!isCalendarDate(today) ||
		from < "1970-01-01" ||
		from > to ||
		to > today ||
		diffInDays(from, to) >= MAX_OCCURRENCE_RANGE_DAYS
	)
		return null;
	const margin = recurringOverdueFrom
		? MAX_OCCURRENCE_RANGE_DAYS
		: OVERDUE_DAYS;
	return {
		from: addDays(from, -margin),
		to: addDays(to, margin),
		firstWeek: startOfWeek(from),
		lastWeek: startOfWeek(to),
	};
}

function interval(from: CalendarDate, to: CalendarDate) {
	const days = diffInDays(from, to) + 1;
	if (days < 1) throw new RangeError("Invalid insight interval");
	const saturdays = Math.floor((days + weekdayOf(from)) / 7);
	return { from, to, days, saturdays };
}

/** Same moving windows as the original Insights list. */
export function rollingInsightPeriods(today: CalendarDate, weeks: 4 | 12) {
	const { from, to, previousFrom, previousTo } = insightPeriods(
		[],
		today,
		weeks
	);
	return {
		current: interval(from, to),
		previous: interval(previousFrom, previousTo),
	};
}

/** A closed calendar month always compares to a full month, including leap days.
 * An ongoing period compares only through the same month/day as yesterday. */
export function calendarInsightPeriods(
	period: HeatmapPeriod,
	anchor: CalendarDate,
	today: CalendarDate,
	referenceYear = parseCalendarDate(anchor).year - 1
) {
	const { year, month } = parseCalendarDate(anchor);
	const { year: last } = parseCalendarDate(today);
	if (
		!Number.isInteger(referenceYear) ||
		referenceYear < 1 ||
		referenceYear >= year
	)
		throw new RangeError("Expected an earlier reference year");
	const selected = heatmapPeriod(period, anchor, anchor, {
		first: year,
		last: year,
	});
	if (year > last || selected.start > today)
		throw new RangeError("Future insight period");
	if (selected.start === today) return null;
	const referenceAnchor = formatCalendarDate({
		year: referenceYear,
		month,
		day: 1,
	});
	const reference = heatmapPeriod(period, referenceAnchor, referenceAnchor, {
		first: referenceYear,
		last: referenceYear,
	});
	const closed = selected.end < today;
	const to = closed ? selected.end : addDays(today, -1);
	const cut = parseCalendarDate(to);
	const previousTo = closed
		? reference.end
		: formatCalendarDate({
				year: referenceYear,
				month: cut.month,
				day: Math.min(cut.day, daysInMonth(referenceYear, cut.month)),
			});
	return {
		current: interval(selected.start, to),
		previous: interval(reference.start, previousTo),
	};
}

/** The selectable week includes today for live progress. Only closed days
 * belong in its planned score. On Sunday the score has no sample yet. */
export function insightReviewWeek(
	today: CalendarDate,
	anchor: CalendarDate = addDays(startOfWeek(today), -1)
) {
	const from = startOfWeek(anchor);
	if (from > today) throw new RangeError("Future review week");
	const end = addDays(from, 6);
	const open = end >= today;
	return {
		from,
		end,
		open,
		readThrough: open ? today : end,
		closed:
			from === today ? null : interval(from, open ? addDays(today, -1) : end),
		previous: addDays(from, -7),
		next: open ? null : addDays(from, 7),
	};
}

/** Daily chart buckets. Weekly goals use their own Sunday-based ledger. */
export function insightBuckets(
	{ from, to }: DateWindow,
	kind: HeatmapPeriod | "rolling"
) {
	const result: ReturnType<typeof interval>[] = [];
	if (diffInDays(from, to) < 0)
		throw new RangeError("Invalid insight interval");
	for (let start = from; start <= to;) {
		const { year, month } = parseCalendarDate(start);
		const end =
			kind === "year"
				? formatCalendarDate({ year, month, day: daysInMonth(year, month) })
				: kind === "quarter"
					? addDays(startOfWeek(start), 6)
					: kind === "rolling"
						? addDays(start, 6)
						: start;
		const bucket = interval(start, end > to ? to : end);
		result.push(bucket);
		if (bucket.to === to) break;
		start = addDays(bucket.to, 1);
	}
	return result;
}
