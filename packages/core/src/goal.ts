import {
	GOAL_QUANTITY_SCALE,
	isSupportedSchedule,
	type CalendarDate,
	type Habit,
	type Completion,
	type HabitReschedule,
	type Goal,
	type QuantitativeGoal,
	type GoalVersion,
	type GoalSetMutation,
	type StoredSchedule,
} from "@habits/contracts";
import { addDays } from "./dates.ts";
import { moveTo, rescheduleIndex } from "./reschedule-index.ts";
import {
	nextOccurrence,
	type SchedulableHabit,
	type ScheduleOptions,
} from "./schedule.ts";

/** Parse ungrouped pt-BR decimals without a floating point multiplication. Zero is valid for corrections. */
export function parseGoalQuantity(input: string): number | null {
	const match = /^(\d+)(?:,(\d{1,3}))?$/.exec(input.trim());
	if (!match) return null;
	const value =
		Number(match[1]) * GOAL_QUANTITY_SCALE +
		Number((match[2] ?? "").padEnd(3, "0"));
	return Number.isSafeInteger(value) ? value : null;
}

/** A blank hours field permits a total duration in minutes. */
export function parseGoalDuration(
	hours: string,
	minutes: string
): number | null {
	const h = hours.trim(),
		m = minutes.trim();
	if (
		(!h && !m) ||
		!/^\d*$/.test(h) ||
		!/^\d*$/.test(m) ||
		(h && Number(m) > 59)
	)
		return null;
	const value = Number(h) * 60 + Number(m);
	return Number.isSafeInteger(value) ? value : null;
}

export function supportsGoal(schedule: StoredSchedule, goal: Goal): boolean {
	return (
		isSupportedSchedule(schedule) &&
		(goal.type === "binary" ||
			(schedule.type !== "once" && schedule.type !== "deadline"))
	);
}

/** Look up by original date even when a reminder or recovery occurs later. */
export function goalVersionAt(
	history: readonly GoalVersion[] | undefined,
	originDate: CalendarDate
): GoalVersion | undefined {
	if (history)
		for (let i = history.length - 1; i >= 0; i--) {
			const version = history[i]!;
			if (version.effective_date <= originDate) return version;
		}
	return undefined;
}

export function goalAt(
	history: readonly GoalVersion[] | undefined,
	originDate: CalendarDate
): Goal {
	return goalVersionAt(history, originDate)?.goal ?? { type: "binary" };
}

/**
 * First editable nominal occurrence. Include all previously touched origins,
 * even after undo, voiding, clearing a completion or reverting an exception.
 * An earlier postponed occurrence keeps the goal of its original date.
 */
export function goalEditDate(
	habit: SchedulableHabit,
	today: CalendarDate,
	touchedOrigins: ReadonlySet<CalendarDate>,
	options: ScheduleOptions
): CalendarDate | null {
	if (
		!isSupportedSchedule(habit.schedule) ||
		habit.schedule.type === "once" ||
		habit.schedule.type === "deadline" ||
		habit.archived_at !== null ||
		habit.deleted_at !== null
	)
		return null;
	let from = today < habit.start_date ? habit.start_date : today;
	const pauses = habit.lifecycle?.pauses ?? [];
	while (true) {
		const next = nextOccurrence(habit, from, options);
		if (!next) {
			// A pause can outlast the preview horizon, especially for annual routines.
			const pause = pauses.find((p) => p.resume_date > from);
			if (!pause) return null;
			from = pause.resume_date;
			continue;
		}
		const origin = moveTo(habit, next, options.reschedules)?.original ?? next;
		if (origin >= today && !touchedOrigins.has(origin)) return origin;
		if (next === "9999-12-31") return null;
		from = addDays(next, 1);
	}
}

/** Recheck the preview against the current schedule and accepted writes.
 * Never silently shift a stale edit to a different occurrence. */
export function applyGoalEdit(
	habit: SchedulableHabit,
	history: readonly GoalVersion[],
	mutation: GoalSetMutation,
	today: CalendarDate,
	touchedOrigins: ReadonlySet<CalendarDate>,
	options: ScheduleOptions
): GoalVersion[] | null {
	const { version, habit_id, expected_version_id } = mutation;
	const last = history.at(-1);
	if (
		habit.id !== habit_id ||
		(last?.id ?? null) !== expected_version_id ||
		history.some((v) => v.id === version.id) ||
		(last && last.effective_date > version.effective_date) ||
		goalEditDate(habit, today, touchedOrigins, options) !==
			version.effective_date
	)
		return null;
	// An untouched occurrence can still be edited before its first entry.
	const prior =
		last?.effective_date === version.effective_date
			? history.slice(0, -1)
			: history;
	return [...prior, version];
}

export function goalValue(total: number, goal: QuantitativeGoal | null) {
	if (!goal) return "valor indisponível";
	if (goal.type === "duration") return total + " min";
	const fraction = String(total % GOAL_QUANTITY_SCALE)
		.padStart(3, "0")
		.replace(/0+$/, "");
	return (
		Math.floor(total / GOAL_QUANTITY_SCALE).toLocaleString("pt-BR") +
		(fraction ? "," + fraction : "") +
		" " +
		goal.unit
	);
}

/** A cleared completion still reserves the original version of its occurrence. */
export function goalTouchedOrigins(
	habit: Habit | undefined,
	facts: Iterable<Completion>,
	moves: Iterable<HabitReschedule>
) {
	if (!habit) return [];
	const completions = Array.from(facts).filter(
		(row) => row.habit_id === habit.id
	);
	const index = rescheduleIndex(moves, completions);
	return [...completions, ...(habit.exceptions ?? [])].map(
		(row) => moveTo(habit, row.date, index)?.original ?? row.date
	);
}
