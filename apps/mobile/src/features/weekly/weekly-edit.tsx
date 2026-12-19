import { useState, useEffect } from "react";
import { Text } from "react-native";
import type { WeeklyRoutine, WeeklyMutation } from "@habits/contracts";
import {
	weeklyEditGoal,
	weeklyMutations,
	weeklyValue,
	weeklyDraft,
} from "@habits/core";
import { useServices } from "@/data/services.ts";
import { DatePicker } from "@/ui/date-picker.tsx";
import { Button } from "@/ui/button.tsx";
import { TextField, FieldError } from "@/ui/text-field.tsx";
import { formatShortDate } from "@/lib/format.ts";
import { useWeeklyFields } from "./weekly-fields.tsx";
import type { Question } from "./weekly-card.tsx";

export function WeeklyEdit({
	routine,
	today,
	disabled,
	ask,
	onDirty,
	save,
	done,
}: {
	routine: WeeklyRoutine;
	today: string;
	disabled: boolean;
	ask: (q: Question) => void;
	onDirty: (dirty: boolean) => void;
	save: (ops: WeeklyMutation[], success: () => void) => void;
	done: () => void;
}) {
	const [original] = useState(routine);
	const [name, setName] = useState(original.name);
	const [description, setDescription] = useState(original.description);
	const [end, setEnd] = useState(original.lifecycle.end_date);
	const old = weeklyEditGoal(original);
	const form = useWeeklyFields(old);
	const [error, setError] = useState("");
	const { newId, now } = useServices();
	const dirty =
		name !== original.name ||
		description !== original.description ||
		end !== original.lifecycle.end_date ||
		JSON.stringify(form.draft) !== JSON.stringify(weeklyDraft(old));
	useEffect(() => onDirty(dirty), [onDirty, dirty]);
	function submit() {
		if (original.revision !== routine.revision) {
			setError(
				"A rotina mudou. Feche e abra novamente para conferir os valores."
			);
			return;
		}
		if (!form.validate() || !form.goal) return;
		const goal = form.goal;
		const ops = weeklyMutations(
			{
				habit_id: routine.id,
				name,
				description,
				start_date: routine.start_date,
				goal,
				lifecycle: { ...routine.lifecycle, end_date: end },
			},
			routine,
			today,
			newId,
			now()
		);
		if (!ops) {
			setError(
				"Confira o nome, a descrição e o término. A nova meta precisa estar vigente no próximo domingo."
			);
			return;
		}
		const change = ops.find((m) => m.type === "weekly.set");
		if (change)
			ask({
				title: "Alterar meta semanal?",
				body:
					weeklyValue(old.target, old) +
					" → " +
					weeklyValue(goal.target, goal) +
					" a partir de " +
					formatShortDate(change.version.effective_date) +
					". Os registros anteriores serão preservados.",
				label: "Salvar",
				accept: () => save(ops, done),
			});
		else save(ops, done);
	}
	return (
		<>
			<TextField label="Nome" value={name} onChangeText={setName} />
			{form.controls}
			<TextField
				label="Descrição"
				value={description}
				onChangeText={setDescription}
				multiline
			/>
			{!end || end >= today ? (
				<>
					{end ? (
						<DatePicker
							label="Término"
							value={end}
							min={today > routine.start_date ? today : routine.start_date}
							onChange={setEnd}
						/>
					) : null}
					<Button
						variant="secondary"
						label={end ? "Remover término" : "Definir término"}
						onPress={() =>
							setEnd(
								end
									? null
									: today > routine.start_date
										? today
										: routine.start_date
							)
						}
					/>
				</>
			) : null}
			<Text className="text-sm text-night-muted">
				Para ter dias fixos, encerre esta rotina e crie outra.
			</Text>
			<FieldError>{error}</FieldError>
			<Button label="Salvar" disabled={!dirty || disabled} onPress={submit} />
		</>
	);
}
