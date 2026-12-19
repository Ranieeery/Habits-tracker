import { previousVersion } from "./schedule-history.ts";
import type {
	CalendarDate,
	Habit,
	RoutineLifecycle,
	UpdateHabitRequest,
	WeeklyRoutine,
} from "@habits/contracts";
import { addDays, diffInDays, isCalendarDate } from "./dates.ts";
import { habitClassification } from "./organization.ts";
import { isDeadlineSettled } from "./deadline.ts";
import { isSupportedSchedule } from "@habits/contracts";

/** Date eligibility only. Clients also check classification and merge membership. */
export function canRepeatTask(
	habit: Habit,
	today: CalendarDate,
	first: CalendarDate | undefined,
	completedToday = false
): boolean {
	if (habit.archived_at !== null) return true;
	const { schedule } = habit;
	if (!isSupportedSchedule(schedule)) return false;
	if (schedule.type === "once")
		return schedule.date < today || (schedule.date === today && completedToday);
	return isDeadlineSettled(habit, first, today);
}

type Period = Pick<Habit, "start_date" | "lifecycle">;
type ScheduledRoutine = Period & Pick<Habit, "id" | "schedule">;
type Routine = ScheduledRoutine | WeeklyRoutine;
type Pause = RoutineLifecycle["pauses"][number];

/** A duration counts local calendar days, including the start, not occurrences. */
export function resolveRoutineEnd(
	start: CalendarDate,
	end: CalendarDate | { days: number } | null
): CalendarDate | null {
	if (!isCalendarDate(start)) throw new RangeError("Invalid routine start");
	if (end === null) return null;
	if (typeof end === "string") {
		if (!isCalendarDate(end) || end < start) {
			throw new RangeError("Invalid routine end");
		}
		return end;
	}
	const { days } = end;
	if (
		!Number.isInteger(days) ||
		days < 1 ||
		days - 1 > diffInDays(start, "9999-12-31")
	) {
		throw new RangeError("Invalid routine duration");
	}
	return addDays(start, days - 1);
}

export function isValidLifecycle(
	habit: ScheduledRoutine & Partial<Pick<Habit, "archived_at">>
): boolean {
	const life = habit.lifecycle;
	if (life?.cancelled)
		return (
			habit.archived_at != null &&
			habitClassification(habit) === "task" &&
			life.end_date === null &&
			life.pauses.length === 0
		);
	if (!life || (life.end_date === null && life.pauses.length === 0))
		return true;
	return (
		habitClassification(habit) === "routine" &&
		(life.end_date === null || life.end_date >= habit.start_date) &&
		life.pauses.every((p) => p.start_date >= habit.start_date)
	);
}

/** A stale device must not overwrite a pause or an end saved elsewhere. */
export function lifecycleConflict(
	habit: Habit,
	changes: UpdateHabitRequest
): boolean {
	return (
		changes.expected_lifecycle !== undefined &&
		JSON.stringify(changes.expected_lifecycle) !==
			JSON.stringify(habit.lifecycle ?? null)
	);
}

export function outsidePeriod(
	habit: Pick<Habit, "lifecycle" | "schedule_history">,
	date: CalendarDate
): boolean {
	const prior = previousVersion(habit, date);
	const life = prior ? prior.lifecycle : habit.lifecycle;
	return (
		!!life &&
		((life.end_date !== null && date > life.end_date) ||
			life.pauses.some((p) => p.start_date <= date && date < p.resume_date))
	);
}

export function routineStatus(habit: Routine, today: CalendarDate) {
	if ("schedule" in habit && habitClassification(habit) !== "routine")
		return null;
	if (today < habit.start_date) return "scheduled" as const;
	if (habit.lifecycle?.end_date && today > habit.lifecycle.end_date)
		return "ended" as const;
	return outsidePeriod(habit, today)
		? ("paused" as const)
		: ("active" as const);
}

/** Join overlapping gaps when an ended routine was also on vacation. */
function withPause(pauses: Pause[], gap: Pause): Pause[] {
	const merged: Pause[] = [];
	for (const p of [...pauses, gap].sort((a, b) =>
		a.start_date.localeCompare(b.start_date)
	)) {
		const last = merged.at(-1);
		if (!last || last.resume_date < p.start_date) merged.push({ ...p });
		else if (last.resume_date < p.resume_date) last.resume_date = p.resume_date;
	}
	return merged;
}

export function setRoutineEnd(
	habit: Period,
	end: CalendarDate | { days: number } | null,
	today: CalendarDate
): RoutineLifecycle {
	const end_date = resolveRoutineEnd(habit.start_date, end);
	const old = habit.lifecycle?.end_date;
	let pauses = habit.lifecycle?.pauses ?? [];
	if (old && old < today && (!end_date || end_date > old)) {
		const start_date = addDays(old, 1);
		if (start_date < today)
			pauses = withPause(pauses, { start_date, resume_date: today });
	}
	return { end_date, pauses };
}

export function pauseRoutine(
	habit: Routine,
	today: CalendarDate,
	resumeDate: CalendarDate
): RoutineLifecycle {
	if (
		routineStatus(habit, today) !== "active" ||
		!isCalendarDate(resumeDate) ||
		resumeDate <= today
	)
		throw new RangeError("Invalid pause");
	return {
		end_date: habit.lifecycle?.end_date ?? null,
		pauses: withPause(habit.lifecycle?.pauses ?? [], {
			start_date: today,
			resume_date: resumeDate,
		}),
	};
}

export function resumeRoutine(
	habit: Routine,
	today: CalendarDate
): RoutineLifecycle {
	const status = routineStatus(habit, today);
	if (status !== "paused" && status !== "ended")
		throw new RangeError("Routine is not paused or ended");
	const life = setRoutineEnd(
		habit,
		status === "ended" ? null : (habit.lifecycle?.end_date ?? null),
		today
	);
	return {
		...life,
		pauses: life.pauses.flatMap((p) => {
			if (p.start_date > today || p.resume_date <= today) return [p];
			return p.start_date === today ? [] : [{ ...p, resume_date: today }];
		}),
	};
}
