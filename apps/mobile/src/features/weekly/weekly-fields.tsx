import type { WeeklyGoal } from "@habits/contracts";
import {
	weeklyInput,
	weeklyDraft,
	parseWeeklyDraft,
	weeklyValue,
	startOfWeek,
	addDays,
	type WeeklyDraft,
} from "@habits/core";
import { useState, useRef } from "react";
import { Text, View, type TextInput } from "react-native";
import { Choice } from "@/ui/choice.tsx";
import { TextField, FieldError } from "@/ui/text-field.tsx";
import { formatShortDate } from "@/lib/format.ts";

const modes = {
	days: "Dias diferentes",
	sessions: "Sessões",
	quantity: "Quantidade",
	duration: "Duração",
};
export function useWeeklyFields(initial?: WeeklyGoal) {
	const [draft, setDraft] = useState(() => weeklyDraft(initial));
	const cache = useRef<Partial<Record<WeeklyGoal["type"], WeeklyDraft>>>({});
	const [invalid, setInvalid] = useState(false);
	const target = useRef<TextInput>(null);
	const step = useRef<TextInput>(null);
	const unit = useRef<TextInput>(null);
	const destination =
		!weeklyInput(draft, draft.target, draft.hours) ||
		draft.type === "days" ||
		draft.type === "sessions"
			? target
			: draft.type === "quantity" &&
				  (!draft.unit.trim() || draft.unit.trim().length > 40)
				? unit
				: step;
	const goal = parseWeeklyDraft(draft);
	const field = (key: Exclude<keyof WeeklyDraft, "type">, label: string) => (
		<TextField
			label={label}
			ref={
				key === "target"
					? target
					: key === "step"
						? step
						: key === "unit"
							? unit
							: undefined
			}
			value={draft[key]}
			keyboardType={key === "unit" ? "default" : "decimal-pad"}
			onChangeText={(text) => setDraft({ ...draft, [key]: text })}
		/>
	);
	const controls = (
		<View className="gap-3">
			<Text className="text-base font-semibold text-night-foreground">
				O que contar?
			</Text>
			<View className="flex-row flex-wrap gap-2" accessibilityRole="radiogroup">
				{(Object.keys(modes) as WeeklyGoal["type"][]).map((type) => (
					<Choice
						role="radio"
						selected={type === draft.type}
						label={modes[type]}
						key={type}
						onPress={() => {
							cache.current[draft.type] = draft;
							setDraft(
								cache.current[type] ?? {
									...weeklyDraft(),
									type,
									target: type === "duration" ? "30" : "3",
									step: type === "duration" ? "15" : "1",
									hours: "",
									stepHours: "",
									unit: "",
								}
							);
							setInvalid(false);
						}}
					/>
				))}
			</View>
			{draft.type === "duration" && field("hours", "Horas")}
			{field(
				"target",
				draft.type === "duration"
					? "Minutos"
					: draft.type === "days"
						? "Dias por semana (1 a 7)"
						: "Meta semanal"
			)}
			{draft.type === "quantity" && field("unit", "Unidade")}
			{draft.type === "duration" && field("stepHours", "Incremento em horas")}
			{(draft.type === "quantity" || draft.type === "duration") &&
				field(
					"step",
					draft.type === "duration"
						? "Incremento em minutos"
						: "Incremento rápido"
				)}
			<Text className="text-sm text-night-muted">
				{draft.type === "days"
					? "Você escolhe os dias. Cada data conta uma vez."
					: draft.type === "sessions"
						? "Várias sessões podem contar no mesmo dia."
						: "O incremento precisa ser positivo e não pode ultrapassar a meta."}
			</Text>
			<FieldError>
				{invalid && !goal
					? destination === unit
						? "Informe a unidade com até 40 caracteres."
						: destination === step
							? "Revise o incremento. Ele precisa estar entre zero e a meta, sem incluir zero."
							: "Revise a meta semanal."
					: undefined}
			</FieldError>
		</View>
	);
	return {
		draft,
		controls,
		goal,
		validate() {
			if (!goal) {
				setInvalid(true);
				setTimeout(() => destination.current?.focus(), 100);
			}
			return !!goal;
		},
	};
}
export function WeeklyPreview({
	start,
	end,
	goal,
}: {
	start: string;
	end?: string | null;
	goal: WeeklyGoal | null;
}) {
	const sunday = startOfWeek(start),
		sat = addDays(sunday, 6);
	const partial = sunday !== start || (!!end && end < sat);
	const first = start === sunday ? sunday : addDays(sunday, 7);
	return (
		<View className="gap-1">
			<Text className="text-base font-semibold text-night-foreground">
				{goal
					? weeklyValue(goal.target, goal) + " por semana"
					: "Complete a meta semanal"}
			</Text>
			<Text className="text-sm text-night-muted">
				{formatShortDate(start)} a{" "}
				{formatShortDate(end && end < sat ? end : sat)} ·{" "}
				{partial ? "Semana parcial, fora da taxa" : "Semana completa"}
			</Text>
			{partial ? (
				<Text className="text-sm text-night-muted">
					{end && end < addDays(first, 6)
						? "Sem semana completa no período."
						: "Primeira semana completa em " + formatShortDate(first)}
				</Text>
			) : null}
		</View>
	);
}
