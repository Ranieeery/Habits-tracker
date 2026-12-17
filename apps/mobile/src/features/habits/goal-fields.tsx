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
import { useRef, useState } from "react";
import { View, Text, type TextInput, AccessibilityInfo } from "react-native";
import { Choice } from "@/ui/choice.tsx";
import { TextField, FieldError } from "@/ui/text-field.tsx";
import { useServices } from "@/data/services.ts";
import { useGoalProgress, useRecordGoal } from "@/data/hooks.ts";

export function useGoalFields(
	habit: SchedulableHabit | null,
	today: string,
	options: ScheduleOptions,
	scheduleChanged: boolean,
	task: boolean,
	onChange: () => void
) {
	const services = useServices();
	const inputs = useRef<Record<string, TextInput | null>>({});
	const { data, isPending } = useGoalProgress(habit?.id ?? "");
	const write = useRecordGoal();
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
		if (message) {
			if (model.field) inputs.current[model.field]?.focus();
			AccessibilityInfo.announceForAccessibility(message);
		}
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
						write.mutate(
							{ mutation, user: data.user },
							{
								onSettled: () => {
									sending = false;
								},
								onSuccess: () => {
									setRetry(null);
									finish();
								},
							}
						);
					};
					send();
				}
			: undefined;
	const notice = isPending
		? "Carregando acompanhamento…"
		: "Sincronize com uma versão compatível para configurar metas.";
	const controls =
		task && !locked ? null : !available && !edited ? (
			<Text className="text-sm text-night-muted">{notice}</Text>
		) : task ? (
			<FieldError>{problem}</FieldError>
		) : (
			<View className="gap-2">
				<Text className="text-sm font-semibold text-night-foreground">
					Acompanhamento
				</Text>
				<View className="flex-row flex-wrap gap-2">
					{GOAL_MODES.map(({ type, label }) => (
						<Choice
							key={type}
							role="radio"
							selected={draft.type === type}
							label={label}
							onPress={() => update({ type })}
						/>
					))}
				</View>
				{fields.map(({ field, label, value }) => (
					<View key={field} className="gap-2">
						<TextField
							label={label}
							value={value}
							onChangeText={(text) => update({ [field]: text })}
							ref={(input) => {
								inputs.current[field] = input;
							}}
							keyboardType={
								field === "unit"
									? "default"
									: draft.type === "quantity"
										? "decimal-pad"
										: "number-pad"
							}
							error={show && model.field === field ? model.error : undefined}
						/>
						{field === "unit" ? (
							<View className="flex-row flex-wrap gap-2">
								{GOAL_UNITS.map((unit) => (
									<Choice
										key={unit}
										label={unit}
										role="radio"
										selected={value === unit}
										onPress={() => update({ unit })}
									/>
								))}
							</View>
						) : null}
					</View>
				))}
				<FieldError>{problem}</FieldError>
			</View>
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
