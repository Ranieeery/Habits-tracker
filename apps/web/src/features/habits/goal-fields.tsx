import type { GoalHistory } from "@habits/contracts";
import {
	goalDraft,
	goalForm,
	goalFields,
	goalSet,
	GOAL_MODES,
	GOAL_UNITS,
	formatDayMonthYear,
	type GoalDraft,
	type SaveFormGoal,
	type SchedulableHabit,
	type ScheduleOptions,
} from "@habits/core";
import { useId, useState } from "react";
import { FieldError } from "@/components/states.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select } from "@/components/ui/select.tsx";
import { useServices } from "@/lib/services.ts";
import { useHabitGoals, useWriteGoal } from "@/lib/goals.ts";

export function useGoalFields(
	habit: SchedulableHabit | null,
	today: string,
	options: ScheduleOptions,
	scheduleChanged: boolean,
	task: boolean,
	onChange: () => void
) {
	const services = useServices();
	const id = useId();
	const data = useHabitGoals(habit?.id ?? "", true);
	const { isPending } = data;
	const write = useWriteGoal();
	const [edited, setEdited] = useState<{
		history: GoalHistory;
		draft: GoalDraft;
	} | null>(null);
	const [show, setShow] = useState(false);
	const [retry, setRetry] = useState<(() => void) | null>(null);
	const history = edited?.history ?? data?.history ?? [];
	const baseline = goalDraft(history);
	const draft = edited?.draft ?? baseline;
	const update = (patch: Partial<GoalDraft>) => {
		onChange();
		setEdited({ history, draft: { ...draft, ...patch } });
	};
	const model = goalForm(
		draft,
		history,
		habit,
		today,
		new Set(data?.touchedOrigins),
		options
	);
	const fields = goalFields(draft, model.suggestion);
	const locked =
		scheduleChanged && history.some((v) => v.goal.type !== "binary");
	const problem =
		edited && !task && !data?.supported
			? "Sincronize para salvar a meta."
			: locked
				? "A repetição não pode mudar enquanto houver histórico de metas. Vigências: " +
					history.map((v) => formatDayMonthYear(v.effective_date)).join(", ") +
					"."
				: !task && model.field === "type"
					? model.error
					: undefined;
	const available = data?.supported && !isPending;
	const dirty = JSON.stringify(draft) !== JSON.stringify(baseline);
	function validate() {
		setShow(true);
		const message =
			problem ??
			(!task
				? (model.error ??
					(dirty && !available ? "Sincronize para salvar a meta." : undefined))
				: undefined);

		return !message;
	}
	// After the habit is saved, retry only the same goal mutation, including its id.
	const change = task ? null : model.change;
	const saveGoal: SaveFormGoal | undefined =
		change && available
			? (habitId, finish) => {
					const mutation = goalSet(change, habitId, services);
					let sending = false;
					const send = () => {
						if (sending) return;
						sending = true;
						setRetry(() => send);
						write.mutate(mutation, {
							onSettled: () => {
								sending = false;
							},
							onSuccess: () => {
								setRetry(null);
								finish();
							},
						});
					};
					send();
				}
			: undefined;
	const notice = isPending
		? "Carregando acompanhamento…"
		: "Sincronize com uma versão compatível para configurar metas.";
	const controls =
		task && !locked ? null : !available && !edited ? (
			<p className="text-sm text-night-muted">{notice}</p>
		) : task ? (
			<FieldError id={id + "lock"}>{problem}</FieldError>
		) : (
			<fieldset className="grid min-w-0 gap-2">
				<Label htmlFor={id}>Acompanhamento</Label>
				<Select
					id={id}
					value={draft.type}
					onChange={(e) =>
						update({ type: e.target.value as GoalDraft["type"] })
					}
				>
					{GOAL_MODES.map(({ type, label }) => (
						<option key={type} value={type}>
							{label}
						</option>
					))}
				</Select>
				{fields.map(({ field, label, value }) => (
					<div className="grid gap-2" key={field}>
						<Label htmlFor={id + field}>{label}</Label>
						<Input
							id={id + field}
							value={value}
							onChange={(e) => update({ [field]: e.target.value })}
							aria-invalid={show && model.field === field}
							aria-describedby={
								show && model.field === field ? id + "error" : undefined
							}
							inputMode={
								field === "unit"
									? "text"
									: draft.type === "quantity"
										? "decimal"
										: "numeric"
							}
						/>
						{field === "unit" && (
							<div className="flex flex-wrap gap-2">
								{GOAL_UNITS.map((unit) => (
									<button
										key={unit}
										type="button"
										className="min-h-touch min-w-touch rounded-md border border-night-border-control px-3 text-sm hover:bg-night-surface-raised"
										aria-pressed={value === unit}
										onClick={() => update({ unit })}
									>
										{unit}
									</button>
								))}
							</div>
						)}
						{show && model.field === field && (
							<FieldError id={id + "error"}>{model.error}</FieldError>
						)}
					</div>
				))}
				<FieldError id={id + "problem"}>{problem}</FieldError>
			</fieldset>
		);
	return {
		controls,
		summary:
			(!task && available && draft.type !== "binary") || change
				? model.summary
				: null,
		dirty,
		validate,
		saveGoal,
		retry,
		busy: write.isPending,
	};
}
