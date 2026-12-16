// The Hoje tab's strip of the last days (2.6.0). Dates, ratios and levels
// come from @habits/core; this only picks the days and words them.
import type { CalendarDate, Habit, SummaryDay } from "@habits/contracts";
import {
	addDays,
	completionRatio,
	type HeatmapLevel,
	heatmapLevel,
	heatmapState,
	isHeatmapPaused,
	parseCalendarDate,
	weekdayOf,
} from "@habits/core";
import type { SyncStatus } from "@/data/sync/engine.ts";
import { formatDayMonth, formatPercent, weekdayName } from "@/lib/format.ts";

/** Today and the six days before it: all inside the 30-day edit window. */
export const STRIP_DAYS = 7;

/** Sync older than 24 hours triggers the stale local data indicator. */
export const STALE_SYNC_THRESHOLD_MS = 24 * 60 * 60_000;

export interface StripDay {
	date: CalendarDate;
	/** "S" */
	initial: string;
	/** "12" */
	dayOfMonth: string;
	level: HeatmapLevel;
	state: ReturnType<typeof heatmapState>;
	/** False when `possible === 0` (distinct from a 0% scheduled day). */
	scheduled: boolean;
	isToday: boolean;
	/** "segunda-feira, 12 de outubro (hoje): 2 de 3 hábitos (67%)" */
	label: string;
}

/** The strip's first day. */
export function stripStart(today: CalendarDate): CalendarDate {
	return addDays(today, -(STRIP_DAYS - 1));
}

/** Whether the strip reaches into last year (its summary is needed too). */
export function stripNeedsPreviousYear(today: CalendarDate): boolean {
	return (
		parseCalendarDate(stripStart(today)).year < parseCalendarDate(today).year
	);
}

/** The strip's days, oldest first, from the year summaries loaded so far. */
export function stripDays(
	today: CalendarDate,
	summaries: readonly SummaryDay[],
	filteredHabit?: Habit
): StripDay[] {
	const byDate = new Map(summaries.map((day) => [day.date, day]));
	return Array.from({ length: STRIP_DAYS }, (_, index) => {
		const date = addDays(stripStart(today), index);
		const summary = byDate.get(date);
		const completed = summary?.completed ?? 0;
		const possible = summary?.possible ?? 0;
		const scheduled = possible > 0;
		const ratio = completionRatio(completed, possible);
		const name = weekdayName(weekdayOf(date));
		const isToday = date === today;
		const state = heatmapState({
			relation: isToday ? "today" : "past",
			completed,
			possible,
			paused: !!filteredHabit && isHeatmapPaused(filteredHabit, date),
		});
		const status =
			state === "paused"
				? "rotina pausada"
				: !scheduled
					? "nenhum hábito previsto"
					: `${completed} de ${possible} hábitos (${formatPercent(ratio)})`;
		return {
			date,
			initial: name.charAt(0).toUpperCase(),
			dayOfMonth: String(parseCalendarDate(date).day),
			level: heatmapLevel(ratio),
			state,
			scheduled,
			isToday,
			label: `${name}, ${formatDayMonth(date)}${isToday ? " (hoje)" : ""}: ${status}`,
		};
	});
}

/**
 * Returns a pt-BR notice when the week strip is showing potentially stale
 * local data (offline, sync error, incomplete initial sync, or old sync).
 */
export function weekStripStaleMessage(
	status: Pick<
		SyncStatus,
		"state" | "error" | "initialSyncDone" | "lastSyncedAt"
	>,
	nowMs: number
): string | null {
	if (status.state === "offline") {
		return "Sem conexão · exibindo dados locais.";
	}
	if (status.state === "error" || status.error !== null) {
		return "Erro na sincronização · dados locais podem estar desatualizados.";
	}
	if (!status.initialSyncDone) {
		if (
			status.lastSyncedAt === null ||
			nowMs - status.lastSyncedAt > STALE_SYNC_THRESHOLD_MS
		) {
			return "Sincronização inicial pendente · dados locais podem estar desatualizados.";
		}
		return "Sincronização inicial em andamento · exibindo dados locais.";
	}
	if (
		status.lastSyncedAt !== null &&
		nowMs - status.lastSyncedAt > STALE_SYNC_THRESHOLD_MS
	) {
		return "Dados locais não sincronizados recentemente.";
	}
	return null;
}
