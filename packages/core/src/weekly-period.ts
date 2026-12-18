import type {
	CalendarDate,
	Habit,
	WeeklyGoal,
	WeeklyGoalSetMutation,
	WeeklyGoalVersion,
} from "@habits/contracts";
import { addDays, eachDay, isCalendarDate, startOfWeek } from "./dates.ts";
import { outsidePeriod } from "./lifecycle.ts";

type Period = Pick<Habit, "start_date" | "lifecycle">;
type WeeklyRoutine = Period & Pick<Habit, "id" | "archived_at" | "deleted_at">;
type History = readonly WeeklyGoalVersion[];

export interface WeeklyPeriod {
	start: CalendarDate;
	end: CalendarDate;
	activeDates: CalendarDate[];
	kind: "full" | "partial" | "inactive";
}

/** Calendar eligibility is independent of entries and whole-week excuses. */
export function weeklyPeriod(habit: Period, date: CalendarDate): WeeklyPeriod {
	const start = startOfWeek(date);
	const end = addDays(start, 6);
	if (!isCalendarDate(start) || !isCalendarDate(end))
		throw new RangeError("Week outside the calendar");
	const activeDates = eachDay(start, end).filter(
		(day) => day >= habit.start_date && !outsidePeriod(habit, day)
	);
	return {
		start,
		end,
		activeDates,
		kind:
			activeDates.length === 7
				? "full"
				: activeDates.length
					? "partial"
					: "inactive",
	};
}

/** The first version also covers the Sunday of a partial starting week.
 * Use weeklyPeriod to decide whether a specific day is eligible. */
export function weeklyVersionAt(
	history: History,
	date: CalendarDate
): WeeklyGoalVersion | undefined {
	const start = startOfWeek(date);
	for (let i = history.length - 1; i >= 0; i--) {
		const version = history[i]!;
		if (version.effective_date <= start)
			return startOfWeek(version.effective_date) === version.effective_date
				? version
				: undefined;
	}
	return undefined;
}

/** A change takes effect next Sunday even if the routine is paused that day. */
export function weeklyGoalEditDate(
	habit: WeeklyRoutine,
	history: History,
	today: CalendarDate
): CalendarDate | null {
	if (
		habit.archived_at !== null ||
		habit.deleted_at !== null ||
		habit.lifecycle?.cancelled
	)
		return null;
	const initial = startOfWeek(habit.start_date);
	const next = history.length ? addDays(startOfWeek(today), 7) : initial;
	if (!isCalendarDate(next) || !isCalendarDate(initial)) return null;
	const effective = next < initial ? initial : next;
	if (!isCalendarDate(addDays(effective, 6))) return null;
	const end = habit.lifecycle?.end_date;
	if (end && (end < effective || end < habit.start_date)) return null;
	return effective;
}

/** Apply an already parsed proposal. An edit queued before the week rolls over
 * cannot replace the now-current version. A time zone change can also put a
 * previously touched Sunday back in the future, even under an older rule.
 * Include reversed entries in touchedWeeks. Storage checks replay IDs. */
export function applyWeeklyGoalEdit(
	habit: WeeklyRoutine,
	history: History,
	mutation: WeeklyGoalSetMutation,
	today: CalendarDate,
	touchedWeeks: ReadonlySet<CalendarDate>
): WeeklyGoalVersion[] | null {
	const { version, habit_id, expected_version_id } = mutation;
	const last = history.at(-1);
	if (
		habit_id !== habit.id ||
		(last?.id ?? null) !== expected_version_id ||
		history.some((v) => v.id === version.id) ||
		(last && last.effective_date > version.effective_date) ||
		touchedWeeks.has(version.effective_date) ||
		weeklyGoalEditDate(habit, history, today) !== version.effective_date
	)
		return null;
	const previous = last?.goal;
	const proposed = version.goal;
	if (
		previous &&
		previous.type === proposed.type &&
		previous.target === proposed.target &&
		(previous.type !== "quantity" ||
			(proposed.type === "quantity" && previous.unit === proposed.unit))
	)
		return null;
	const prior =
		last?.effective_date === version.effective_date
			? history.slice(0, -1)
			: history;
	return [...prior, version];
}

/** Store a quick-step preference against the version ID, separately from history.
 * A new version starts with its own default, in its own unit. */
export function weeklyQuickStep(
	goal: WeeklyGoal,
	override?: number
): number | null {
	const fixed = goal.type === "days" || goal.type === "sessions";
	const step = override ?? ("step" in goal ? goal.step : 1);
	return Number.isSafeInteger(step) &&
		step > 0 &&
		step <= goal.target &&
		(!fixed || step === 1)
		? step
		: null;
}
