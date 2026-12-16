// pt-BR sentences for the history's quieter sections (2.7.0) and the
// Insights tab. The numbers come from core's insights; this only words and
// formats them, briefly.
import { type Habit, isSupportedSchedule } from "@habits/contracts";
import {
	addDays,
	type CalendarDate,
	formatDayMonthYear,
	type InsightPeriods,
	MONTH_NAMES,
	parseCalendarDate,
	type TrendChange,
	type YearHighlights,
} from "@habits/core";
import type { InsightHabitRow } from "@/data/repository.ts";
import { capitalizeFirst, formatPercent, weekdayName } from "@/lib/format.ts";

/** "Últimas 4 semanas: 78%, 6 pontos percentuais acima das 4 anteriores." */
export function trendSentence(change: TrendChange): string | null {
	if (change.recent.possible === 0) return null;
	const recent = `Últimas 4 semanas: ${formatPercent(change.recent.ratio)}`;
	if (change.delta === null) return `${recent}.`;
	if (change.delta === 0) return `${recent}, igual às 4 anteriores.`;
	return `${recent}, ${comparisonLabel(change.delta)} das 4 anteriores.`;
}

/** Comparison between two displayed percentages. */
export function comparisonLabel(delta: number | null) {
	if (delta === null) return null;
	if (delta === 0) return "Sem variação";
	const amount = Math.abs(delta);
	return `${amount} ${amount === 1 ? "ponto percentual" : "pontos percentuais"} ${delta > 0 ? "acima" : "abaixo"}`;
}

/** At most three short highlights, only those the data supports. */
export function highlightSentences(
	highlights: YearHighlights,
	{ currentYear }: { currentYear: boolean }
): string[] {
	const lines: string[] = [];
	if (highlights.bestWeekday) {
		const name = weekdayName(highlights.bestWeekday.weekday);
		const verb = currentYear ? "é" : "foi";
		lines.push(
			`Seu melhor dia ${verb} ${name} (${formatPercent(highlights.bestWeekday.ratio)}).`
		);
	}
	if (highlights.bestMonth) {
		const month = capitalizeFirst(
			MONTH_NAMES[highlights.bestMonth.month - 1] ?? ""
		);
		lines.push(
			currentYear
				? `${month} é seu melhor mês até agora.`
				: `${month} foi seu melhor mês.`
		);
	}
	if (highlights.perfectDays > 0) {
		const days = highlights.perfectDays;
		lines.push(`${days} ${days === 1 ? "dia" : "dias"} com tudo feito.`);
	}
	return lines;
}

/** Exact comparison date range for the Insights header. */
export function formatInsightsPeriodRange(
	period: Pick<InsightPeriods, "from" | "to" | "previousFrom" | "previousTo">
): string {
	return `${formatDayMonthYear(period.from)} a ${formatDayMonthYear(period.to)} · comparação: ${formatDayMonthYear(period.previousFrom)} a ${formatDayMonthYear(period.previousTo)}`;
}

export interface InsightGroupTotals {
	completed: number;
	possible: number;
	ratio: number;
	percent: number | null;
}

/** Sums completed and possible occurrences across all rows in an Insights group. */
export function summarizeInsightGroup(rows: readonly InsightHabitRow[]): {
	current: InsightGroupTotals;
	previous: InsightGroupTotals;
} {
	const sum = (key: "current" | "previous"): InsightGroupTotals => {
		const completed = rows.reduce((n, row) => n + row[key].completed, 0);
		const possible = rows.reduce((n, row) => n + row[key].possible, 0);
		return {
			completed,
			possible,
			ratio: possible > 0 ? completed / possible : 0,
			percent: possible > 0 ? Math.round((100 * completed) / possible) : null,
		};
	};
	return { current: sum("current"), previous: sum("previous") };
}

/** Schedule and archived subtitle for a habit row in Insights. */
export function habitPeriodSubtitle(habit: Habit): string {
	let schedulePart = "";
	if (isSupportedSchedule(habit.schedule)) {
		if (habit.schedule.type === "once") {
			schedulePart = `Em ${formatDayMonthYear(habit.schedule.date)}`;
		} else if (habit.schedule.type === "deadline") {
			schedulePart = `Até ${formatDayMonthYear(habit.schedule.due_date)}`;
		}
	}
	if (habit.archived_at !== null) {
		return schedulePart ? `${schedulePart} (arquivado)` : "(arquivado)";
	}
	return schedulePart;
}

/**
 * Years needed by the per-habit 30-day strip and streak calculation:
 * includes `currentYear - 1` when the 30-day window crosses January 1.
 */
export function perHabitSummaryYears(
	today: CalendarDate,
	stripDays = 30
): number[] {
	const currentYear = parseCalendarDate(today).year;
	const stripStartYear = parseCalendarDate(
		addDays(today, -(stripDays - 1))
	).year;
	return stripStartYear < currentYear
		? [currentYear - 1, currentYear]
		: [currentYear];
}
