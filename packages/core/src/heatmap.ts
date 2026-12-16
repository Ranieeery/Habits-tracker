import type { Habit, DesktopOrganization } from "@habits/contracts";
import { habitClassification } from "./organization.ts";
import type { CalendarDate } from "./dates.ts";
import {
	addDays,
	daysInMonth,
	firstDayOfYear,
	formatCalendarDate,
	parseCalendarDate,
} from "./dates.ts";
import type { GridCell, YearGrid, YearRange } from "./grid.ts";
import { MONTH_NAMES } from "./habit-draft.ts";
import { completionRatio } from "./progress.ts";

export type HeatmapPeriod = "year" | "quarter" | "month";

export interface HeatmapInterval {
	start: CalendarDate;
	end: CalendarDate;
	year: number;
	label: string;
	previous: CalendarDate | null;
	next: CalendarDate | null;
}

/** The navigation anchors stay in the same calendar as the account. */
export function heatmapPeriod(
	period: HeatmapPeriod,
	anchor: CalendarDate,
	today: CalendarDate,
	range: YearRange
): HeatmapInterval {
	const first = firstDayOfYear(range.first);
	const { year, month } = parseCalendarDate(
		anchor < first ? first : anchor > today ? today : anchor
	);
	const size = period === "year" ? 12 : period === "quarter" ? 3 : 1;
	const index = Math.floor((month - 1) / size);
	const from = index * size + 1;
	const to = from + size - 1;
	const start = formatCalendarDate({ year, month: from, day: 1 });
	const end = formatCalendarDate({
		year,
		month: to,
		day: daysInMonth(year, to),
	});
	const name = MONTH_NAMES[month - 1]!;
	const label =
		period === "year"
			? String(year)
			: period === "quarter"
				? `${index + 1}º tri. ${year}`
				: `${name.charAt(0).toUpperCase()}${name.slice(1)} ${year}`;
	return {
		start,
		end,
		year,
		label,
		previous: start > first ? addDays(start, -1) : null,
		next: end < today ? addDays(end, 1) : null,
	};
}

/** Merged tasks and aggregate totals cannot prove a routine was paused. */
export function filteredHeatmapRoutine(
	ids: readonly string[],
	habits: readonly Habit[] | undefined,
	organization:
		Pick<DesktopOrganization, "classifications" | "merges"> | undefined
) {
	if (ids.length !== 1 || !organization) return undefined;
	const habit = habits?.find((h) => h.id === ids[0] && h.deleted_at === null);
	return habit && habitClassification(habit, organization) === "routine"
		? habit
		: undefined;
}

export function heatmapState(
	cell: Pick<GridCell, "relation" | "completed" | "possible" | "paused">
) {
	if (cell.relation === "future") return "future";
	if (!cell.possible) return cell.paused ? "paused" : "empty";
	if (!cell.completed) return "zero";
	return cell.completed === cell.possible ? "perfect" : "partial";
}

/** Count occurrences through today, never the padding or the future preview. */
export function heatmapSummary(grid: YearGrid) {
	let completed = 0,
		possible = 0;
	for (const week of grid.weeks) {
		for (const day of week.days) {
			if (!day.shown || day.relation === "future") continue;
			completed += day.completed;
			possible += day.possible;
		}
	}
	const percent = possible
		? Math.round(completionRatio(completed, possible) * 100)
		: null;
	return {
		completed,
		possible,
		percent,
		text:
			percent === null
				? "Sem atividades previstas"
				: `${completed} de ${possible} · ${percent}%`,
	};
}
