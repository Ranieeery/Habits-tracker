import type { CalendarDate, Habit, Schedule } from "@habits/contracts";
import { eachDay, addDays } from "./dates.ts";
import { isHabitPossibleOn, type ScheduleOptions } from "./schedule.ts";
import { formatDayMonthYear } from "./schedule-text.ts";

/** Compares obligations only. A completion is preserved even on a removed date. */
export function scheduleImpact(
	habit: Pick<
		Habit,
		"schedule" | "start_date" | "schedule_history" | "lifecycle"
	> &
		Partial<Pick<Habit, "id" | "archived_at" | "deleted_at">>,
	next: Schedule,
	today: CalendarDate,
	options: ScheduleOptions,
	lifecycle = habit.lifecycle
) {
	const previous = { id: "", archived_at: null, deleted_at: null, ...habit };
	const corrected = {
		...previous,
		schedule: next,
		lifecycle,
		schedule_history: [],
	};
	const result = {
		before: 0,
		after: 0,
		added: 0,
		removed: 0,
		examples: [] as CalendarDate[],
	};
	if (habit.start_date >= today) return result;
	for (const date of eachDay(habit.start_date, addDays(today, -1))) {
		const before = isHabitPossibleOn(previous, date, options);
		const after = isHabitPossibleOn(corrected, date, options);
		if (before) result.before++;
		if (after) result.after++;
		if (before === after) continue;
		if (before) result.removed++;
		else result.added++;
		if (result.examples.length < 3) result.examples.push(date);
	}
	return result;
}
export function scheduleImpactText(
	impact: ReturnType<typeof scheduleImpact>
): string {
	const { before, after, added, removed, examples } = impact;
	if (!added && !removed)
		return "A correção mantém os mesmos dias previstos até ontem. As conclusões serão preservadas.";
	return `Dias previstos até ontem: ${before} → ${after}. Entram ${added} e saem ${removed}. Datas afetadas: ${examples.map(formatDayMonthYear).join(", ")}${added + removed > examples.length ? " e outras" : ""}. As conclusões serão preservadas.`;
}
