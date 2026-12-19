import type { CalendarDate, Habit, WeeklyGoal } from "@habits/contracts";
import { eachDay } from "./dates.ts";
import { completionRatio } from "./progress.ts";
import { weeklyPeriod } from "./weekly-period.ts";

export interface WeeklySummaryInput {
	habit: Pick<Habit, "id" | "start_date" | "lifecycle">;
	date: CalendarDate;
	today: CalendarDate;
	goal: WeeklyGoal;
	/** Accepted daily balances in the version's integer units, for this habit only. */
	balances: ReadonlyMap<CalendarDate, number>;
	excused: boolean;
}

/** Weekly credit is independent of daily completions. Pauses restrict new
 * registrations but do not erase already accepted balances. */
export function weeklySummary({
	habit,
	date,
	today,
	goal,
	balances,
	excused,
}: WeeklySummaryInput) {
	const { start, end, activeDates, kind } = weeklyPeriod(habit, date);
	const phase =
		today < start
			? ("future" as const)
			: today > end
				? ("closed" as const)
				: ("open" as const);
	const distinct = goal.type === "days";
	const days = eachDay(start, end).map((day) => {
		const amount = balances.get(day) ?? 0;
		if (!Number.isSafeInteger(amount) || amount < 0)
			throw new RangeError("Invalid daily balance");
		return {
			date: day,
			active: activeDates.includes(day),
			total: distinct && amount > 0 ? 1 : amount,
		};
	});
	let total = 0;
	let completedOn: CalendarDate | null = null;
	let opportunities = 0;
	for (const day of days) {
		total += day.total;
		if (!Number.isSafeInteger(total))
			throw new RangeError("Weekly total exceeds safe integer range");
		if (total >= goal.target) completedOn ??= day.date;
		if (day.active && day.date >= today && (!distinct || day.total === 0))
			opportunities++;
	}
	const remaining = Math.max(goal.target - total, 0);
	const infeasible =
		distinct &&
		phase === "open" &&
		!excused &&
		kind !== "inactive" &&
		remaining > opportunities;
	const canRegisterToday =
		phase === "open" && !excused && activeDates.includes(today);
	const reminderEligible =
		canRegisterToday &&
		remaining > 0 &&
		!infeasible &&
		(!distinct || !balances.get(today)) &&
		(today === end || (distinct && opportunities === remaining));
	const outcome =
		phase === "closed" && kind === "full" && !excused
			? completedOn === null
				? ("missed" as const)
				: ("met" as const)
			: null;
	return {
		habitId: habit.id,
		start,
		end,
		kind,
		phase,
		excused,
		days,
		total,
		remaining,
		ratio: completionRatio(total, goal.target),
		completedOn,
		opportunities,
		infeasible,
		canRegisterToday,
		reminderEligible,
		outcome,
	};
}

export type WeeklySummary = ReturnType<typeof weeklySummary>;

/** Report by the closing Saturday, inclusive. Within one account the last
 * snapshot for each habit and week replaces any earlier one, including on undo. */
export function weeklyRate(
	summaries: Iterable<WeeklySummary>,
	from: CalendarDate,
	to: CalendarDate
) {
	const results = new Map<string, WeeklySummary["outcome"]>();
	for (const week of summaries) {
		if (week.end >= from && week.end <= to)
			results.set(week.habitId + "|" + week.start, week.outcome);
	}
	let completed = 0,
		possible = 0;
	for (const result of results.values()) {
		if (result === null) continue;
		possible++;
		if (result === "met") completed++;
	}
	return {
		completed,
		possible,
		ratio: possible ? completionRatio(completed, possible) : null,
	};
}
