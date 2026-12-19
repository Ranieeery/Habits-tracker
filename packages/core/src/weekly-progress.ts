import type {
	CalendarDate,
	Habit,
	WeeklyGoal,
	WeeklyGoalVersion,
	WeeklyProgressEntry as Entry,
	WeeklyProgressMutation as Mutation,
} from "@habits/contracts";
import { addDays, isCalendarDate, startOfWeek } from "./dates.ts";
import { getDayEditState } from "./day-edit.ts";
import { weeklyPeriod, weeklyVersionAt } from "./weekly-period.ts";
import { weeklySummary } from "./weekly-summary.ts";

export interface WeeklyProgressContext {
	habit: Pick<
		Habit,
		"id" | "start_date" | "lifecycle" | "archived_at" | "deleted_at"
	>;
	history: readonly WeeklyGoalVersion[];
	today: CalendarDate;
}

function emptyWeek() {
	return {
		balances: new Map<CalendarDate, number>(),
		lastChange: new Map<CalendarDate, { revision: number; id: string }>(),
		accepted: new Map<string, Entry>(),
		reversed: new Set<string>(),
		total: 0,
		excused: false,
	};
}
type Week = ReturnType<typeof emptyWeek>;

function change(week: Week, goal: WeeklyGoal, m: Mutation) {
	const revision = week.accepted.size;
	if (m.type === "weekly.excuse") {
		if (m.expected_revision !== revision) return "stale_week";
		if (m.excused === week.excused) return "unchanged";
		if (m.excused && week.total >= goal.target) return "already_met";
		return 0;
	}
	if (week.excused) return "excused";
	const subtotal = week.balances.get(m.date) ?? 0;
	const last = week.lastChange.get(m.date);
	switch (m.type) {
		case "weekly.mark":
			if (goal.type !== "days") return "invalid_mode";
			if (m.expected_revision > revision) return "stale_day";
			if (m.marked === (subtotal === 1)) return "unchanged";
			if (last && last.revision > m.expected_revision) return "stale_day";
			return m.marked ? 1 : -1;
		case "weekly.add":
			if (goal.type === "days" || (goal.type === "sessions" && m.amount !== 1))
				return "invalid_mode";
			return m.amount;
		case "weekly.correct":
			if (goal.type === "days") return "invalid_mode";
			if (m.expected_revision !== revision || subtotal !== m.expected_total)
				return "stale_total";
			return m.total === subtotal ? "unchanged" : m.total - subtotal;
		case "weekly.reverse": {
			const original = week.accepted.get(m.entry_id);
			if (
				!original ||
				original.mutation.type === "weekly.excuse" ||
				original.mutation.type === "weekly.reverse" ||
				original.mutation.date !== m.date
			)
				return "invalid_entry";
			if (week.reversed.has(m.entry_id)) return "already_reversed";
			if (goal.type === "days" && last?.id !== m.entry_id) return "stale_day";
			return -original.delta;
		}
	}
}

// All deltas are frozen at acceptance. Reject unsafe intermediate balances
// rather than allowing a later correction to hide an invalid day.
function append(week: Week, entry: Entry) {
	const { mutation: m, delta } = entry;
	if (m.type === "weekly.excuse") week.excused = m.excused;
	else {
		const subtotal = (week.balances.get(m.date) ?? 0) + delta;
		const total = week.total + delta;
		if (
			subtotal < 0 ||
			!Number.isSafeInteger(subtotal) ||
			!Number.isSafeInteger(total)
		)
			return false;
		week.balances.set(m.date, subtotal);
		week.total = total;
		week.lastChange.set(m.date, {
			revision: week.accepted.size + 1,
			id: m.mutation_id,
		});
		if (m.type === "weekly.reverse") week.reversed.add(m.entry_id);
	}
	week.accepted.set(m.mutation_id, entry);
	return true;
}

function replay(
	goal: WeeklyGoal,
	habitId: string,
	start: CalendarDate,
	versionId: string,
	entries: readonly Entry[]
) {
	const week = emptyWeek();
	for (const entry of entries) {
		const m = entry.mutation;
		if (
			m.habit_id !== habitId ||
			m.week_start !== start ||
			m.goal_version_id !== versionId ||
			(m.type !== "weekly.excuse" && startOfWeek(m.date) !== start) ||
			week.accepted.has(m.mutation_id) ||
			change(week, goal, m) !== entry.delta ||
			!append(week, entry)
		)
			return null;
	}
	return week;
}

/** One ordered, parsed ledger per account, routine and Sunday. Replaying
 * accepted entries never reapplies today's edit window or later pauses. */
export function weeklyProgress(
	context: WeeklyProgressContext,
	date: CalendarDate,
	entries: readonly Entry[]
) {
	const { habit, history, today } = context;
	const version = weeklyVersionAt(history, date);
	if (!version) return null;
	const start = startOfWeek(date);
	const week = replay(version.goal, habit.id, start, version.id, entries);
	if (!week) return null;
	return {
		revision: entries.length,
		version,
		summary: weeklySummary({
			habit,
			date,
			today,
			goal: version.goal,
			balances: week.balances,
			excused: week.excused,
		}),
	};
}

/** Confirmation prompts for the client preview. They are not persisted flags.
 * Unlocking a past day is independent of confirming the effects of a change. */
function weeklyReview(
	week: Week,
	goal: WeeklyGoal,
	m: Mutation,
	delta: number,
	closed: boolean
) {
	const prompts: (
		"extra_session" | "zero_day" | "reopen" | "closed_result" | "excuse"
	)[] = [];
	if (m.type === "weekly.excuse") {
		if (m.excused) prompts.push("excuse");
		else if (closed) prompts.push("closed_result");
		return prompts;
	}
	const before = week.balances.get(m.date) ?? 0;
	if (goal.type === "sessions" && m.type === "weekly.add" && before > 0)
		prompts.push("extra_session");
	if (m.type === "weekly.correct" && m.total === 0) prompts.push("zero_day");
	const wasMet = week.total >= goal.target;
	const met = week.total + delta >= goal.target;
	if (wasMet && !met) prompts.push("reopen");
	if (closed && wasMet !== met) prompts.push("closed_result");
	return prompts;
}

// Contract inputs are flat and strict, so JSON property order is irrelevant.
function sameRequest(a: Mutation, b: Mutation) {
	const fields: Readonly<Record<string, unknown>> = b;
	return (
		Object.keys(a).length === Object.keys(b).length &&
		Object.entries(a).every(([key, value]) => fields[key] === value)
	);
}

/** No completion row is created. The caller persists only accepted entries,
 * scopes mutation IDs to the account and acknowledges duplicates unchanged. */
export function applyWeeklyProgress(
	context: WeeklyProgressContext,
	entries: readonly Entry[],
	m: Mutation
) {
	const { habit, history, today } = context;
	const start = m.week_start;
	if (
		habit.id !== m.habit_id ||
		startOfWeek(start) !== start ||
		!isCalendarDate(addDays(start, 6)) ||
		(m.type !== "weekly.excuse" && startOfWeek(m.date) !== start)
	)
		return { status: "wrong_week" } as const;
	const version = weeklyVersionAt(history, start);
	if (!version || version.id !== m.goal_version_id)
		return { status: "invalid_goal" } as const;
	const week = replay(version.goal, habit.id, start, version.id, entries);
	if (!week) return { status: "invalid_history" } as const;
	const prior = week.accepted.get(m.mutation_id);
	if (prior)
		return {
			status: sameRequest(prior.mutation, m) ? "duplicate" : "id_conflict",
		} as const;
	if (
		habit.archived_at !== null ||
		habit.deleted_at !== null ||
		habit.lifecycle?.cancelled
	)
		return { status: "unavailable" } as const;
	const period = weeklyPeriod(habit, start);
	if (m.type === "weekly.excuse") {
		if (
			today < start ||
			(m.excused && today > period.end) ||
			getDayEditState(period.end, today) === "past_locked"
		)
			return { status: "date_locked" } as const;
		if (m.excused && !period.activeDates.includes(today))
			return { status: "unavailable" } as const;
	} else {
		const state = getDayEditState(m.date, today);
		if (state === "future" || state === "past_locked")
			return { status: "date_locked" } as const;
		if (!period.activeDates.includes(m.date))
			return { status: "unavailable" } as const;
	}
	const delta = change(week, version.goal, m);
	if (typeof delta !== "number") return { status: delta } as const;
	const review = weeklyReview(week, version.goal, m, delta, period.end < today);
	const entry = { mutation: m, delta };
	if (!append(week, entry)) return { status: "invalid_balance" } as const;
	return {
		status: "accepted",
		entry,
		review,
		revision: week.accepted.size,
		summary: weeklySummary({
			habit,
			date: start,
			today,
			goal: version.goal,
			balances: week.balances,
			excused: week.excused,
		}),
	} as const;
}
