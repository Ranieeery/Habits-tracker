import {
	Goal,
	type GoalHistory,
	type GoalSetMutation,
} from "@habits/contracts";
import {
	goalEditDate,
	goalValue,
	parseGoalDuration,
	parseGoalQuantity,
} from "./goal.ts";
import { type SchedulableHabit, type ScheduleOptions } from "./schedule.ts";
import { formatDayMonthYear } from "./schedule-text.ts";

export const GOAL_MODES = [
	{ type: "binary", label: "Concluído ou não" },
	{ type: "quantity", label: "Quantidade" },
	{ type: "duration", label: "Duração" },
] as const;
export const GOAL_UNITS = ["páginas", "ml", "km", "repetições"];
const decimal = (value: number) =>
	Math.floor(value / 1000) +
	(value % 1000
		? "," +
			String(value % 1000)
				.padStart(3, "0")
				.replace(/0+$/, "")
		: "");

export function goalDraft(history: GoalHistory) {
	const goal = history.at(-1)?.goal;
	const quantity = goal?.type === "quantity" ? goal : null;
	const duration = goal?.type === "duration" ? goal : null;
	return {
		type: goal?.type ?? "binary",
		quantity: quantity ? decimal(quantity.target) : "",
		unit: quantity?.unit ?? "",
		quantityStep: quantity ? decimal(quantity.step) : undefined,
		hours:
			duration && duration.target >= 60
				? String(Math.floor(duration.target / 60))
				: "",
		minutes: duration ? String(duration.target % 60) : "",
		durationStep: duration ? String(duration.step) : undefined,
	};
}
export type GoalDraft = ReturnType<typeof goalDraft>;
export type GoalField = Exclude<keyof GoalDraft, "type">;

export function goalFields(draft: GoalDraft, suggestion: string) {
	const quantity = draft.type === "quantity";
	if (draft.type === "binary") return [];
	const fields: { field: GoalField; label: string; value: string }[] = quantity
		? [
				{ field: "quantity", label: "Meta", value: draft.quantity },
				{ field: "unit", label: "Unidade", value: draft.unit },
				{
					field: "quantityStep",
					label: "Incremento por toque",
					value: draft.quantityStep ?? suggestion,
				},
			]
		: [
				{ field: "hours", label: "Horas", value: draft.hours },
				{ field: "minutes", label: "Minutos", value: draft.minutes },
				{
					field: "durationStep",
					label: "Incremento por toque (minutos)",
					value: draft.durationStep ?? suggestion,
				},
			];
	return fields;
}
function goalSummary(goal: Goal) {
	if (goal.type === "binary") return "Concluído ou não";
	return (
		goalValue(goal.target, goal) +
		" por ocorrência · +" +
		goalValue(goal.step, goal) +
		" por toque"
	);
}

export function goalForm(
	draft: GoalDraft,
	history: GoalHistory,
	habit: SchedulableHabit | null,
	today: string,
	touched: ReadonlySet<string>,
	options: ScheduleOptions
) {
	const { type } = draft;
	const isQuantity = type === "quantity";
	const target = isQuantity
		? parseGoalQuantity(draft.quantity)
		: parseGoalDuration(draft.hours, draft.minutes);
	const suggestion = isQuantity
		? decimal(Math.min(target || 1000, 1000))
		: String(Math.min(target || 15, 15));
	const step = isQuantity
		? parseGoalQuantity(draft.quantityStep ?? suggestion)
		: parseGoalDuration("", draft.durationStep ?? suggestion);
	const problem = (field: GoalField | "type", error: string) => ({
		field,
		error,
		suggestion,
		summary: "",
		change: null,
	});
	if (type !== "binary") {
		if (!target) {
			if (isQuantity)
				return problem(
					"quantity",
					"Informe uma meta positiva, com até três casas decimais."
				);
			if (!/^\d*$/.test(draft.hours.trim()))
				return problem("hours", "Use apenas horas inteiras.");
			return problem(
				"minutes",
				"Informe uma duração positiva em minutos inteiros. Com horas, use de 0 a 59 minutos."
			);
		}
		if (isQuantity && (!draft.unit.trim() || draft.unit.trim().length > 40))
			return problem("unit", "Informe uma unidade de até 40 caracteres.");
		if (!step || step > target)
			return problem(
				isQuantity ? "quantityStep" : "durationStep",
				"O incremento deve ser positivo e não pode ultrapassar a meta."
			);
	}
	const result = Goal.safeParse(
		type === "binary"
			? { type }
			: { type, target, step, ...(isQuantity && { unit: draft.unit }) }
	);
	if (!result.success) return problem("type", "Confira os valores da meta.");
	const goal = result.data;
	const last = history.at(-1);
	const previous = last?.goal ?? { type: "binary" };
	const summary = goalSummary(goal);
	if (JSON.stringify(goal) === JSON.stringify(Goal.parse(previous)) || !habit)
		return {
			summary,
			suggestion,
			change: null,
			error: undefined,
			field: undefined,
		};
	const effective_date = goalEditDate(habit, today, touched, options);
	if (!effective_date || (last && last.effective_date > effective_date))
		return problem(
			"type",
			"Não há próxima ocorrência disponível para alterar a meta."
		);
	return {
		error: undefined,
		field: undefined,
		summary:
			(habit.id ? "Antes: " + goalSummary(previous) + ". " : "") +
			"A partir de " +
			formatDayMonthYear(effective_date) +
			": " +
			summary,
		suggestion,
		change: { goal, effective_date, expected_version_id: last?.id ?? null },
	};
}

export function goalSet(
	change: NonNullable<ReturnType<typeof goalForm>["change"]>,
	habit_id: string,
	{ newId, now }: { newId: () => string; now: () => number }
): GoalSetMutation {
	const { expected_version_id, ...version } = change;
	return {
		type: "goal.set",
		habit_id,
		expected_version_id,
		mutation_id: newId(),
		created_at: now(),
		version: { ...version, id: newId() },
	};
}

export type SaveFormGoal = (id: string, finish: () => void) => void;
export function finishHabitSave(
	saveGoal: SaveFormGoal | undefined,
	id: string,
	finish: () => void
) {
	if (saveGoal) saveGoal(id, finish);
	else finish();
}
