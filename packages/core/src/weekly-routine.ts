import type {
	CalendarDate,
	RoutineLifecycle,
	WeeklyCreateMutation,
	WeeklyUpdateMutation,
	WeeklyRoutine,
} from "@habits/contracts";
import {
	applyWeeklyGoalEdit,
	weeklyQuickStep,
	weeklyVersionAt,
} from "./weekly-period.ts";
import { addDays, startOfWeek, isCalendarDate } from "./dates.ts";
import { getDayEditState } from "./day-edit.ts";

export function weeklyRange(from: CalendarDate, to: CalendarDate) {
	const first = startOfWeek(from),
		last = startOfWeek(to);
	return from <= to &&
		isCalendarDate(first) &&
		isCalendarDate(last) &&
		isCalendarDate(addDays(last, 6))
		? { from: first, to: last, end: addDays(last, 6) }
		: null;
}

function validPeriod(start: string, life: RoutineLifecycle) {
	return (
		!life.cancelled &&
		(!life.end_date || life.end_date >= start) &&
		life.pauses.every((p) => p.start_date >= start)
	);
}

/** Compare past inactive intervals without iterating over every calendar day.
 * Resuming after an end must preserve the intervening dates as a pause. */
function inactiveBefore(life: RoutineLifecycle, today: CalendarDate) {
	const end = life.end_date;
	const spans = life.pauses.map((p) => ({ ...p }));
	if (end && end < today)
		spans.push({ start_date: addDays(end, 1), resume_date: today });
	spans.sort((a, b) => a.start_date.localeCompare(b.start_date));
	const merged: RoutineLifecycle["pauses"] = [];
	for (const span of spans) {
		if (span.start_date >= today) continue;
		if (span.resume_date > today) span.resume_date = today;
		const last = merged.at(-1);
		if (last && last.resume_date >= span.start_date) {
			if (last.resume_date < span.resume_date)
				last.resume_date = span.resume_date;
		} else merged.push(span);
	}
	return JSON.stringify(merged);
}

export function createWeeklyRoutine(
	m: WeeklyCreateMutation,
	today: CalendarDate,
	now: number
): WeeklyRoutine | null {
	const lifecycle = m.lifecycle ?? { end_date: null, pauses: [] };
	if (
		!validPeriod(m.start_date, lifecycle) ||
		getDayEditState(m.start_date, today) === "past_locked"
	)
		return null;
	const routine = {
		id: m.habit_id,
		name: m.name,
		description: m.description ?? "",
		sort_key: m.sort_key ?? "",
		start_date: m.start_date,
		lifecycle,
		created_at: now,
		updated_at: now,
		archived_at: null,
		deleted_at: null,
		revision: 1,
		quick_step: null,
	};
	const history = applyWeeklyGoalEdit(
		routine,
		[],
		{
			type: "weekly.set",
			habit_id: m.habit_id,
			mutation_id: m.mutation_id,
			created_at: m.created_at,
			version: m.version,
			expected_version_id: null,
		},
		today,
		new Set()
	);
	return history ? { ...routine, history } : null;
}

export function updateWeeklyRoutine(
	routine: WeeklyRoutine,
	m: WeeklyUpdateMutation,
	today: CalendarDate
): WeeklyRoutine | null {
	if (m.habit_id !== routine.id || m.expected_revision !== routine.revision)
		return null;
	const { quick_step, lifecycle, ...metadata } = m.changes;
	const next = { ...routine, ...metadata };
	if (lifecycle) {
		if (
			!validPeriod(routine.start_date, lifecycle) ||
			inactiveBefore(routine.lifecycle, today) !==
				inactiveBefore(lifecycle, today)
		)
			return null;
		next.lifecycle = lifecycle;
	}
	if (quick_step !== undefined) {
		const version =
			weeklyVersionAt(routine.history, today) ?? routine.history[0];
		if (
			!version ||
			(quick_step !== null &&
				weeklyQuickStep(version.goal, quick_step) === null)
		)
			return null;
		next.quick_step = quick_step;
		if (quick_step === null) delete next.quick_step_version_id;
		else next.quick_step_version_id = version.id;
	}
	return next;
}
