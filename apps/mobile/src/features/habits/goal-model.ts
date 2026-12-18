import type {
	GoalProgressEntry,
	GoalProgressMutation,
	QuantitativeGoal,
} from "@habits/contracts";
import {
	goalProgress,
	goalValue,
	parseGoalDuration,
	parseGoalQuantity,
} from "@habits/core";

export function signedValue(delta: number, goal: QuantitativeGoal) {
	return (delta < 0 ? "−" : "+") + goalValue(Math.abs(delta), goal);
}

export function goalInput(
	goal: QuantitativeGoal,
	hours: string,
	value: string
) {
	return goal.type === "quantity"
		? parseGoalQuantity(value)
		: parseGoalDuration(hours, value);
}

export function goalPreview(
	goal: QuantitativeGoal,
	entries: GoalProgressEntry[],
	date: string,
	amount: number | null,
	correct: boolean
) {
	const balance = goalProgress(
		goal,
		entries.filter((e) => e.mutation.date <= date)
	);
	const before = goalProgress(goal, entries);
	if (amount === null || !balance || !before) return null;
	const delta = correct ? amount - balance.total : amount;
	if (!delta || amount < 0) return null;
	// Preview with the same chronological balances as the ledger, including later recoveries.
	const after = goalProgress(goal, [...entries, { mutation: { date }, delta }]);
	if (!after) return null;
	const action = correct
		? {
				type: "progress.correct" as const,
				expected_revision: before.revision,
				expected_total: balance.total,
				total: amount,
			}
		: { type: "progress.add" as const, amount };
	const changedDate =
		before.completedOn &&
		after.completedOn &&
		before.completedOn !== after.completedOn;
	const warning = changedDate
		? "A conclusão passará de " +
			displayDate(before.completedOn!) +
			" para " +
			displayDate(after.completedOn!) +
			"."
		: before.completedOn && !after.completedOn
			? "A ocorrência deixará de contar como concluída."
			: !amount
				? "O total deste dia ficará zerado."
				: null;
	return { action, delta, after, warning, dayTotal: balance.total + delta };
}

export function displayDate(date: string) {
	return date.split("-").reverse().join("/");
}

export function reverseEntry(
	m: GoalProgressMutation,
	id: string,
	now: number
): GoalProgressMutation {
	return {
		type: "progress.reverse",
		entry_id: m.mutation_id,
		mutation_id: id,
		created_at: now,
		habit_id: m.habit_id,
		origin_date: m.origin_date,
		goal_version_id: m.goal_version_id,
		date: m.date,
	};
}
