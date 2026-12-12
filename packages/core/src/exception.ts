import type {
	CalendarDate,
	ExceptionChange,
	Habit,
	OccurrenceException,
} from "@habits/contracts";
import type { DayItem } from "./overdue.ts";
import { isHabitPossibleOn, type ScheduleOptions } from "./schedule.ts";
import { deadlinePeriodKey } from "./schedule-history.ts";
import { isWithinWriteWindow } from "./window.ts";

export function exceptionAt(
	habit: Pick<Habit, "exceptions">,
	date: CalendarDate
): OccurrenceException | undefined {
	return habit.exceptions?.find((row) => row.date === date);
}

/** Target the actual missed occurrence, never the day it surfaced as overdue. */
export function exceptionDate(
	item: DayItem,
	date: CalendarDate
): CalendarDate | null {
	if (
		item.done ||
		item.completedOn ||
		item.mergedHistory ||
		item.habit.archived_at !== null ||
		item.habit.deleted_at !== null ||
		(item.dueDate && item.dueDate !== date)
	)
		return null;
	const target = item.overdueSince ?? date;
	return exceptionAt(item.habit, target) || !isWithinWriteWindow(target, date)
		? null
		: target;
}

/** Apply one date only. An undo must match the exact decision the client saw. */
export function changeException(
	habit: Habit,
	change: ExceptionChange,
	today: CalendarDate,
	options: ScheduleOptions,
	completedDates: Iterable<CalendarDate>,
	now: number
): Habit | null {
	const { date, exception, expected } = change;
	if (
		habit.deleted_at !== null ||
		habit.archived_at !== null ||
		date > today ||
		!isWithinWriteWindow(date, today)
	)
		return null;
	const current = exceptionAt(habit, date) ?? null;
	if (
		current?.kind !== expected?.kind ||
		current?.reason !== expected?.reason ||
		(exception === null) !== (current !== null) ||
		(exception ?? expected)?.date !== date
	)
		return null;
	if (exception) {
		if (!isHabitPossibleOn(habit, date, options)) return null;
		const period = deadlinePeriodKey(habit, date);
		for (const done of completedDates)
			if (
				done === date ||
				(period !== null && deadlinePeriodKey(habit, done) === period)
			)
				return null;
	}
	const exceptions = (habit.exceptions ?? []).filter(
		(row) => row.date !== date
	);
	if (exception) exceptions.push(exception);
	return {
		...habit,
		exceptions: exceptions.sort((a, b) => a.date.localeCompare(b.date)),
		updated_at: now,
	};
}
