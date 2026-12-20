import type {
	DayResponse,
	WeeklyProgressEntry,
	WeeklyRoutine,
} from "@habits/contracts";
import { dayItems } from "./overdue.ts";
import { weeklyView } from "./weekly-view.ts";
import { todayIn } from "./window.ts";

/** First instant of the next local date, including short and long DST days.
 * Search whole seconds because IANA offsets and transitions have second precision. */
export function widgetExpiry(timeZone: string, now: number): number {
	const today = todayIn(timeZone, now);
	let lo = Math.floor(now / 1000);
	let hi = lo + 48 * 60 * 60;
	while (hi - lo > 1) {
		const mid = Math.floor((hi + lo) / 2);
		if (todayIn(timeZone, mid * 1000) === today) lo = mid;
		else hi = mid;
	}
	return hi * 1000;
}

export interface WidgetSummary {
	daily: number;
	overdue: number;
	weekly: number;
	/** Only the daily section determines the headline. */
	state: "empty" | "complete" | "resolved" | "pending";
}

/** Input is the same account-local, merged day and projected ledger as Hoje.
 * Only counts leave this boundary, even for habits with sensitive names. */
export function widgetSummary(
	day: DayResponse,
	routines: readonly WeeklyRoutine[],
	entries: readonly WeeklyProgressEntry[],
	blocked: readonly string[] = []
): WidgetSummary {
	const { items, progress, exceptions } = dayItems(day);
	let daily = 0;
	let overdue = 0;
	for (const row of items) {
		if (row.done || row.completedOn || row.mergedHistory) continue;
		if (row.overdueSince) overdue++;
		else if (!row.dueDate || row.dueDate === day.date) daily++;
	}

	// Avoid scanning the whole ledger once per routine.
	const grouped = new Map<string, WeeklyProgressEntry[]>();
	for (const entry of entries) {
		const id = entry.mutation.habit_id;
		const group = grouped.get(id) ?? [];
		group.push(entry);
		grouped.set(id, group);
	}
	const conflicts = new Set(blocked);
	let weekly = 0;
	for (const routine of routines) {
		if (
			routine.archived_at !== null ||
			routine.deleted_at !== null ||
			conflicts.has(routine.id)
		)
			continue;
		const view = weeklyView(
			routine,
			grouped.get(routine.id) ?? [],
			day.date,
			day.date
		);
		if (!view?.summary.canRegisterToday || !view.summary.remaining) continue;
		// A second mark would undo today's credit. Sessions can repeat.
		if (
			view.version.goal.type === "days" &&
			view.summary.days.some((d) => d.date === day.date && d.total > 0)
		)
			continue;
		weekly++;
	}

	let state: WidgetSummary["state"] = "resolved";
	if (daily) state = "pending";
	else if (!exceptions?.length) {
		if (!progress.possible) state = "empty";
		else if (progress.completed === progress.possible) state = "complete";
	}
	return { daily, overdue, weekly, state };
}
