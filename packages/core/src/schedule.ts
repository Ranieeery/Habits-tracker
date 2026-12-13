import { exceptionAt } from "./exception.ts";
import { scheduleAt } from "./schedule-history.ts";
import {
	type Habit,
	isSupportedSchedule,
	type StoredSchedule,
} from "@habits/contracts";
import {
	addDays,
	type CalendarDate,
	diffInDays,
	localDateAt,
} from "./dates.ts";
import { outsidePeriod } from "./lifecycle.ts";
import { moveFrom, moveTo, type RescheduleIndex } from "./reschedule-index.ts";
import { matchesSchedule } from "./schedule-match.ts";
import { BACKFILL_DAYS } from "./window.ts";

export { matchesSchedule } from "./schedule-match.ts";

/**
 * The habit fields schedule evaluation needs (API rows and local DB rows);
 * the id finds its postponed occurrences (2.16.0).
 */
export type SchedulableHabit = Pick<
	Habit,
	| "id"
	| "schedule"
	| "schedule_history"
	| "exceptions"
	| "start_date"
	| "lifecycle"
	| "archived_at"
	| "deleted_at"
>;

export interface TimeZoneOptions {
	/** IANA time zone of the user, used to turn instants into local dates. */
	timeZone: string;
}

/**
 * What every rule that decides whether a habit is possible on a date needs:
 * the time zone and, since 2.16.0, the user's postponed occurrences. Required
 * on purpose, so no caller can leave them out; `NO_RESCHEDULES` only where
 * none can exist (a habit being created) and in tests.
 */
export interface ScheduleOptions extends TimeZoneOptions {
	reschedules: RescheduleIndex;
}

/**
 * Whether the habit counts on `date`: not deleted, started on or before it,
 * within the routine period, not archived before it, and scheduled for it.
 * A routine counts on its archive day. Cancelling a task takes effect immediately.
 *
 * 2.16.0: a postponed occurrence (single date, days of the month) is not
 * possible on its nominal date (no failure there) and is possible on its
 * effective date instead, unless a completion between the two fulfilled it
 * early. The archive cutoff applies to the effective date.
 */
export function isHabitPossibleOn(
	habit: SchedulableHabit,
	date: CalendarDate,
	{ timeZone, reschedules }: ScheduleOptions
): boolean {
	if (habit.deleted_at !== null || exceptionAt(habit, date)) return false;
	if (date < habit.start_date) return false;
	if (outsidePeriod(habit, date)) return false;
	if (habit.archived_at !== null) {
		const archived = localDateAt(habit.archived_at, timeZone);
		if (date > archived || (date === archived && habit.lifecycle?.cancelled))
			return false;
	}
	if (reschedules.byHabit.has(habit.id)) {
		if (moveFrom(habit, date, reschedules)) return false;
		const moved = moveTo(habit, date, reschedules);
		if (moved) return !moved.settledEarly;
	}
	return matchesSchedule(scheduleAt(habit, date), date);
}

/**
 * Whether a habit counts on `date` for progress (heatmap, day view, streaks):
 * possible that day, or completed that day even if its schedule no longer
 * includes it (the schedule was edited, or a completion was synced for a day
 * the habit does not repeat on). A completion is never lost from the heatmap
 * and the ratio never passes 100%. Deleted habits never count.
 */
export function isHabitCountedOn(
	habit: SchedulableHabit,
	date: CalendarDate,
	completed: boolean,
	options: ScheduleOptions,
	first?: CalendarDate | null
): boolean {
	return countOn(habit, date, completed, options, first).counted;
}

export interface DayCount {
	/** In the day's denominator. */
	counted: boolean;
	/** Counted as done (only when `counted`). */
	done: boolean;
}

/**
 * How a habit counts on `date`, given whether it has a live completion that
 * day. A deadline task (2.13.0) counts only through its first live completion
 * (`first`, `firstCompletions`): done on that day, and a failure on its due
 * date when it was not done before it. Other completions of it are ignored,
 * and an open task never counts before its due date. When `first` is not
 * given, the completion of this day stands for it (enough for one day's
 * view without older history). Other habits: `completed` or possible.
 */
export function countOn(
	habit: SchedulableHabit,
	date: CalendarDate,
	completed: boolean,
	options: ScheduleOptions,
	first?: CalendarDate | null
): DayCount {
	if (habit.deleted_at !== null) return { counted: false, done: false };
	if (!completed && exceptionAt(habit, date)?.kind === "missed")
		return { counted: true, done: false };
	const schedule = scheduleAt(habit, date);
	if (isSupportedSchedule(schedule) && schedule.type === "deadline") {
		const firstDone = first === undefined ? (completed ? date : null) : first;
		if (firstDone === date) return { counted: true, done: true };
		const missed =
			(date === schedule.due_date ||
				!!moveTo(habit, date, options.reschedules)) &&
			(firstDone === null || firstDone > date) &&
			isHabitPossibleOn(habit, date, options);
		return { counted: missed, done: false };
	}
	if (completed) return { counted: true, done: true };
	return { counted: isHabitPossibleOn(habit, date, options), done: false };
}

/** Days `nextOccurrence` looks ahead (every schedule repeats within a year). */
export const MAX_LOOKAHEAD_DAYS = 400;

/** Longest range `occurrencesBetween` accepts, in days. */
export const MAX_OCCURRENCE_RANGE_DAYS = 366;

/**
 * The first date on or after `from` the habit is possible, or null when there
 * is none within `MAX_LOOKAHEAD_DAYS` (a past single date, an archived or
 * deleted habit, an unsupported schedule).
 */
export function nextOccurrence(
	habit: SchedulableHabit,
	from: CalendarDate,
	options: ScheduleOptions
): CalendarDate | null {
	if (habit.deleted_at !== null || !isSupportedSchedule(habit.schedule)) {
		return null;
	}
	const start = from < habit.start_date ? habit.start_date : from;
	if (diffInDays(from, start) > MAX_LOOKAHEAD_DAYS) return null;
	const end = habit.lifecycle?.end_date ?? null;
	const limit =
		end === null
			? MAX_LOOKAHEAD_DAYS
			: Math.min(MAX_LOOKAHEAD_DAYS, diffInDays(start, end));
	for (let offset = 0; offset <= limit; offset++) {
		const date = addDays(start, offset);
		if (isHabitPossibleOn(habit, date, options)) return date;
	}
	return null;
}

/**
 * Every date in `[from, to]` the habit is possible. The range is limited to
 * `MAX_OCCURRENCE_RANGE_DAYS` (RangeError otherwise).
 */
export function occurrencesBetween(
	habit: SchedulableHabit,
	from: CalendarDate,
	to: CalendarDate,
	options: ScheduleOptions
): CalendarDate[] {
	const span = diffInDays(from, to);
	if (span > MAX_OCCURRENCE_RANGE_DAYS) {
		throw new RangeError(
			`Range longer than ${MAX_OCCURRENCE_RANGE_DAYS} days: ${from}..${to}`
		);
	}
	const dates: CalendarDate[] = [];
	for (let offset = 0; offset <= span; offset++) {
		const date = addDays(from, offset);
		if (isHabitPossibleOn(habit, date, options)) dates.push(date);
	}
	return dates;
}

/** Why the dates of a new or edited habit are refused. */
export type HabitDatesProblem =
	/** `start_date` (or a single date) before the earliest allowed date. */
	| "date_out_of_range"
	/** A single date before the habit's start: it would never happen. */
	| "date_before_start"
	/** A due date more than `MAX_DEADLINE_DAYS` after today (2.13.0). */
	| "due_date_too_far"
	/** Moving a due date that already went by (2.13.0: it is locked). */
	| "deadline_passed";

/**
 * The earliest `start_date` a new habit may have. Weekday habits keep the
 * backfill window (as before 2.2.0); the other schedules start today or
 * later, except for offline creations synced later (`offline`), which get
 * the same backfill window so a habit created yesterday for "today" is not
 * refused.
 */
export function earliestStartDate(
	schedule: StoredSchedule,
	today: CalendarDate,
	{ offline = false }: { offline?: boolean } = {}
): CalendarDate {
	if (offline || schedule.type === "weekdays") {
		return addDays(today, -BACKFILL_DAYS);
	}
	return today;
}

/**
 * Checks the dates of a habit against `earliest` (from `earliestStartDate`):
 * `start_date` (on creation) and a single date (creation and edits).
 */
export function checkHabitDates(
	habit: { schedule: StoredSchedule; start_date: CalendarDate },
	earliest: CalendarDate,
	{
		checkStart = true,
		today,
		previous,
	}: {
		checkStart?: boolean;
		/** The user's today: a due date at most `MAX_DEADLINE_DAYS` after it. */
		today?: CalendarDate;
		/** The schedule before an edit: a past due date cannot move. */
		previous?: StoredSchedule;
	} = {}
): HabitDatesProblem | null {
	if (checkStart && habit.start_date < earliest) return "date_out_of_range";
	if (!isSupportedSchedule(habit.schedule)) return null;
	const { schedule } = habit;
	if (schedule.type === "once") {
		if (schedule.date < earliest) return "date_out_of_range";
		if (schedule.date < habit.start_date) return "date_before_start";
	}
	if (schedule.type === "deadline") {
		const before =
			previous && isSupportedSchedule(previous) && previous.type === "deadline"
				? previous.due_date
				: null;
		if (before !== null && today !== undefined && before < today) {
			// Locked once it went by: keeping it is fine, moving it is not.
			return schedule.due_date === before ? null : "deadline_passed";
		}
		if (schedule.due_date < earliest) return "date_out_of_range";
		if (schedule.due_date < habit.start_date) return "date_before_start";
		if (
			today !== undefined &&
			diffInDays(today, schedule.due_date) > MAX_DEADLINE_DAYS
		) {
			return "due_date_too_far";
		}
	}
	return null;
}

/** Latest due date of a task, in days after today (2 years; 2.13.0). */
export const MAX_DEADLINE_DAYS = 730;
