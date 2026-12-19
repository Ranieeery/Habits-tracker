import type { HeatmapInterval } from "./heatmap.ts";
import { previousVersion } from "./schedule-history.ts";
import type { Habit, SummaryDay } from "@habits/contracts";
import {
	addDays,
	type CalendarDate,
	diffInDays,
	firstDayOfYear,
	lastDayOfYear,
	parseCalendarDate,
	startOfWeek,
} from "./dates.ts";
import {
	completionRatio,
	type HeatmapLevel,
	heatmapLevel,
} from "./progress.ts";

export type DayRelation = "past" | "today" | "future";

export interface GridCell {
	date: CalendarDate;
	/** Calendar year membership. Use shown to test period boundaries. */
	in_year: boolean;
	/** In the selected interval, or a preview day spilling into the next one. */
	shown: boolean;
	/**
	 * A future day inside the preview window (`isPreviewDate`, 2.14.0): drawn
	 * as a read-only cell that opens its day. Never carries counts.
	 */
	preview: boolean;
	relation: DayRelation;
	completed: number;
	possible: number;
	ratio: number;
	level: HeatmapLevel;
	/** Only confirmed for a single, unmerged routine. */
	paused?: boolean;
	weekly?: string;
	weeklyOnly?: boolean;
}

export interface GridWeek {
	/** The Sunday that starts the week. */
	start: CalendarDate;
	/** Sunday to Saturday. */
	days: GridCell[];
}

export interface YearGrid {
	year: number;
	weeks: GridWeek[];
	/** Index of the week containing `today`, or null if it is outside the grid. */
	today_week_index: number | null;
}

export interface BuildYearGridInput {
	year: number;
	/** The user's local date, from `todayIn(timeZone, nowMs)`. */
	today: CalendarDate;
	summary?: readonly SummaryDay[];
	/** Add read-only days only to the interval containing today. */
	previewDays?: number;
	interval?: HeatmapInterval;
	filteredHabit?: Habit;
}

/** Sunday-first weeks covering the selected interval (a full year by default). */
export function buildYearGrid({
	year,
	today,
	summary = [],
	previewDays = 0,
	interval,
	filteredHabit,
}: BuildYearGridInput): YearGrid {
	const byDate = new Map(summary.map((day) => [day.date, day]));
	const yearPrefix = `${String(year).padStart(4, "0")}-`;
	const from = interval?.start ?? firstDayOfYear(year);
	const to = interval?.end ?? lastDayOfYear(year);
	const previewTo =
		previewDays > 0 && today >= from && today <= to
			? addDays(today, previewDays)
			: null;
	const first = startOfWeek(from);
	const last = previewTo !== null && previewTo > to ? previewTo : to;
	const weekCount = Math.floor(diffInDays(first, last) / 7) + 1;

	let todayWeekIndex: number | null = null;
	const weeks = Array.from({ length: weekCount }, (_, weekIndex): GridWeek => {
		const start = addDays(first, weekIndex * 7);
		const days = Array.from({ length: 7 }, (_, dayIndex): GridCell => {
			const date = addDays(start, dayIndex);
			const inPeriod = date >= from && date <= to;
			const day = inPeriod && date <= today ? byDate.get(date) : undefined;
			const completed = day?.completed ?? 0;
			const possible = day?.possible ?? 0;
			const ratio = completionRatio(completed, possible);
			if (date === today) todayWeekIndex = weekIndex;
			const inYear = date.startsWith(yearPrefix);
			const preview = previewTo !== null && date > today && date <= previewTo;
			return {
				date,
				in_year: inYear,
				shown: inPeriod || preview,
				...(inPeriod &&
				date <= today &&
				possible === 0 &&
				filteredHabit &&
				isHeatmapPaused(filteredHabit, date)
					? { paused: true }
					: {}),
				preview,
				relation: date < today ? "past" : date === today ? "today" : "future",
				completed,
				possible,
				ratio,
				level: heatmapLevel(ratio),
			};
		});
		return { start, days };
	});

	return { year, weeks, today_week_index: todayWeekIndex };
}

export function isHeatmapPaused(habit: Habit, date: CalendarDate): boolean {
	if (habit.deleted_at !== null || date < habit.start_date) return false;
	const snapshot = previousVersion(habit, date) ?? habit;
	const life = snapshot.lifecycle;
	return (
		!!life &&
		(!life.end_date || date <= life.end_date) &&
		life.pauses.some((p) => p.start_date <= date && date < p.resume_date)
	);
}

export interface MonthLabel {
	/** 1-12. */
	month: number;
	/** The week column that holds the 1st of the month. */
	week_index: number;
}

/**
 * Where each month of the grid starts, in week columns: the months of its
 * year, plus January of the next year when the preview reaches it.
 */
export function monthLabels(grid: YearGrid): MonthLabel[] {
	const labels: MonthLabel[] = [];
	grid.weeks.forEach((week, weekIndex) => {
		for (const cell of week.days) {
			if (cell.shown && cell.date.endsWith("-01")) {
				labels.push({
					month: parseCalendarDate(cell.date).month,
					week_index: weekIndex,
				});
			}
		}
	});
	return labels;
}

export interface YearRange {
	/** Earliest year with something to show. */
	first: number;
	/** The current year (no navigating into the future). */
	last: number;
}

/**
 * The years the heatmap can show: from the year the oldest live habit
 * (archived included) started, up to the year of `today`. Without habits,
 * only the current year.
 */
export function heatmapYearRange(
	habits: readonly Pick<Habit, "start_date" | "deleted_at">[],
	today: CalendarDate
): YearRange {
	const last = parseCalendarDate(today).year;
	let first = last;
	for (const habit of habits) {
		if (habit.deleted_at !== null) continue;
		first = Math.min(first, parseCalendarDate(habit.start_date).year);
	}
	return { first, last };
}

/** `year` limited to `range` (a year that no longer has data is not kept). */
export function clampYear(year: number, { first, last }: YearRange): number {
	return Math.min(last, Math.max(first, year));
}
