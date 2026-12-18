import type {
	CalendarDate,
	GoalHistory,
	GoalProgressEntry,
	GoalProgressMutation,
	QuantitativeGoal,
} from "@habits/contracts";
import { getDayEditState } from "./day-edit.ts";
import { goalVersionAt, supportsGoal } from "./goal.ts";
import {
	overdueOccurrence,
	type OverdueCandidate,
	type OverdueOptions,
} from "./overdue.ts";
import { completionRatio } from "./progress.ts";
import { moveFrom, moveTo } from "./reschedule-index.ts";
import { scheduleAt } from "./schedule-history.ts";
import { isHabitPossibleOn } from "./schedule.ts";

export interface GoalProgressContext {
	habit: OverdueCandidate;
	history: GoalHistory;
	today: CalendarDate;
	options: OverdueOptions;
	/** Live completions for this habit, excluding the projection being replaced. */
	otherCompletions: ReadonlySet<CalendarDate>;
}

type Entry = GoalProgressEntry;
type Mutation = GoalProgressMutation;

/** Compare normalized contract fields, independently of JSON property order. */
function sameMutation(a: Mutation, b: Mutation) {
	if (
		a.habit_id !== b.habit_id ||
		a.origin_date !== b.origin_date ||
		a.goal_version_id !== b.goal_version_id ||
		a.date !== b.date ||
		a.created_at !== b.created_at
	)
		return false;
	switch (a.type) {
		case "progress.add":
			return b.type === a.type && a.amount === b.amount;
		case "progress.reverse":
			return b.type === a.type && a.entry_id === b.entry_id;
		case "progress.correct":
			return (
				b.type === a.type &&
				a.total === b.total &&
				a.expected_revision === b.expected_revision &&
				a.expected_total === b.expected_total
			);
	}
}

// Use exact intermediate sums: an out-of-order reversal can temporarily
// exceed the safe integer range even when every end-of-day balance is safe.
type BalanceEntry = { mutation: { date: CalendarDate }; delta: number };
function balances(entries: readonly BalanceEntry[]) {
	const days = new Map<CalendarDate, bigint>();
	for (const { mutation, delta } of entries)
		days.set(mutation.date, (days.get(mutation.date) ?? 0n) + BigInt(delta));
	return days;
}

/** Each entry belongs to one occurrence. Reopening cancels the old crossing. */
export function goalProgress(
	goal: QuantitativeGoal,
	entries: readonly BalanceEntry[]
) {
	const days = balances(entries);
	let total = 0;
	let completedOn: CalendarDate | null = null;
	for (const date of [...days.keys()].sort()) {
		total = Number(BigInt(total) + days.get(date)!);
		if (!Number.isSafeInteger(total) || total < 0) return null;
		if (total < goal.target) completedOn = null;
		else completedOn ??= date;
	}
	return {
		total,
		remaining: Math.max(0, goal.target - total),
		ratio: completionRatio(total, goal.target),
		completedOn,
		revision: entries.length,
	};
}

function progressDelta(entries: readonly Entry[], mutation: Mutation) {
	switch (mutation.type) {
		case "progress.add":
			return mutation.amount;
		case "progress.correct": {
			let balance = 0n;
			for (const entry of entries)
				if (entry.mutation.date <= mutation.date)
					balance += BigInt(entry.delta);
			if (
				entries.length !== mutation.expected_revision ||
				balance !== BigInt(mutation.expected_total)
			)
				return "stale_total";
			return mutation.total - mutation.expected_total;
		}
		case "progress.reverse": {
			const original = entries.find(
				(e) => e.mutation.mutation_id === mutation.entry_id
			);
			if (
				!original ||
				original.mutation.type === "progress.reverse" ||
				original.mutation.date !== mutation.date
			)
				return "invalid_entry";
			if (
				entries.some(
					({ mutation: m }) =>
						m.type === "progress.reverse" && m.entry_id === mutation.entry_id
				)
			)
				return "already_reversed";
			return -original.delta;
		}
	}
}

function eligibleDate(context: GoalProgressContext, mutation: Mutation) {
	const { habit, options, otherCompletions } = context;
	const { date, origin_date } = mutation;
	// A move does not change the date of a previously accepted entry.
	if (mutation.type === "progress.reverse") {
		const move = moveFrom(habit, origin_date, options.reschedules);
		if (move && date < move.effective)
			return isHabitPossibleOn(habit, move.effective, options);
	}
	if (isHabitPossibleOn(habit, date, options)) {
		return (
			(moveTo(habit, date, options.reschedules)?.original ?? date) ===
			origin_date
		);
	}
	const overdue = overdueOccurrence(habit, otherCompletions, date, options);
	return (
		overdue !== null &&
		!overdue.completedToday &&
		(overdue.rescheduledFrom ?? overdue.since) === origin_date
	);
}

/**
 * Pass parsed operations and the accepted ledger for this account and occurrence.
 * Only the returned entry is appended. Retries never produce a second entry.
 */
export function applyGoalProgress(
	context: GoalProgressContext,
	entries: readonly Entry[],
	mutation: Mutation
) {
	const { habit, history, today } = context;
	const { habit_id, origin_date, goal_version_id, date } = mutation;
	if (
		habit.id !== habit_id ||
		entries.some(
			({ mutation: m }) =>
				m.habit_id !== habit_id ||
				m.origin_date !== origin_date ||
				m.goal_version_id !== goal_version_id
		)
	)
		return { status: "wrong_occurrence" } as const;
	const previous = entries.find(
		(e) => e.mutation.mutation_id === mutation.mutation_id
	);
	if (previous)
		return {
			status: sameMutation(previous.mutation, mutation)
				? "duplicate"
				: "id_conflict",
		} as const;
	const version = goalVersionAt(history, origin_date);
	if (
		!version ||
		version.id !== goal_version_id ||
		version.goal.type === "binary" ||
		!supportsGoal(scheduleAt(habit, origin_date), version.goal)
	)
		return { status: "invalid_goal" } as const;
	const state = getDayEditState(date, today);
	if (state === "future" || state === "past_locked")
		return { status: "date_locked" } as const;
	if (!eligibleDate(context, mutation))
		return { status: "unavailable" } as const;
	const delta = progressDelta(entries, mutation);
	if (typeof delta !== "number") return { status: delta } as const;
	const entry = { mutation, delta };
	const progress = goalProgress(version.goal, [...entries, entry]);
	if (!progress) return { status: "invalid_balance" } as const;
	return { status: "accepted", entry, progress } as const;
}
