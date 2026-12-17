import type { Habit } from "@habits/contracts";
import { addDays, formatDayMonthYear } from "@habits/core";
import { useRef, useState } from "react";
import { ScrollView, Text, useWindowDimensions, View } from "react-native";
import { useUpdateHabit } from "@/data/hooks.ts";
import { useToday } from "@/data/today.ts";
import { BottomSheet } from "@/ui/bottom-sheet.tsx";
import { Button } from "@/ui/button.tsx";
import { Choice } from "@/ui/choice.tsx";
import { DatePicker } from "@/ui/date-picker.tsx";
import { FieldError } from "@/ui/text-field.tsx";
import { useToast } from "@/ui/toast.tsx";
import { savePauses } from "./lifecycle-model.ts";

/** Snapshot the selection on open. A successful write removes its row from the active list. */
export function PauseSheet({
	habits,
	vacation = false,
	onClose,
	onSaved,
}: {
	habits: Habit[];
	vacation?: boolean;
	onClose: () => void;
	onSaved: () => void;
}) {
	const { height } = useWindowDimensions();
	const today = useToday();
	const tomorrow = addDays(today, 1);
	const [resume, setResume] = useState(tomorrow);
	const [available, setAvailable] = useState(habits);
	const [selected, setSelected] = useState(habits);
	const update = useUpdateHabit();
	const toast = useToast();
	const lock = useRef(false);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string>();
	const days = resume >= tomorrow;
	const ending = selected.filter(
		(h) => h.lifecycle?.end_date && h.lifecycle.end_date < resume
	);
	const submit = async () => {
		if (lock.current || !days || !selected.length) return;
		lock.current = true;
		setBusy(true);
		setError(undefined);
		const failed = await savePauses(
			selected,
			today,
			resume,
			update.mutateAsync
		);
		lock.current = false;
		setBusy(false);
		if (failed.length) {
			setSelected(failed);
			setAvailable(
				available.filter((h) => !selected.includes(h) || failed.includes(h))
			);
			setError(
				`Não foi possível pausar: ${failed.map((h) => h.name).join(", ")}. Confira as rotinas e tente novamente.`
			);
			return;
		}
		toast(
			"success",
			selected.length === 1
				? "Rotina pausada"
				: `${selected.length} rotinas pausadas`,
			ending.length
				? "As datas de término foram mantidas."
				: `Retomada em ${formatDayMonthYear(resume)}.`
		);
		onSaved();
	};
	return (
		<BottomSheet
			visible
			title={vacation ? "Modo férias" : "Pausar rotina"}
			onClose={() => {
				if (!lock.current) onClose();
			}}
		>
			<ScrollView
				style={{ maxHeight: height * 0.7, flexShrink: 1 }}
				keyboardShouldPersistTaps="handled"
			>
				<View pointerEvents={busy ? "none" : "auto"} className="gap-4">
					<Text className="text-sm text-night-muted">
						{vacation ? "Escolha quais rotinas pausar." : habits[0]?.name} A
						pausa começa hoje. As pendências de hoje e os atrasos das rotinas
						pausadas saem da lista. O progresso fica salvo. Os dias de pausa não
						contam como faltas.
					</Text>
					{vacation ? (
						<View className="gap-2">
							<Button
								variant="ghost"
								disabled={busy}
								label={
									selected.length === available.length
										? "Desmarcar todas"
										: "Selecionar todas"
								}
								onPress={() =>
									setSelected(
										selected.length === available.length ? [] : available
									)
								}
							/>
							{available.map((h) => (
								<Choice
									key={h.id}
									label={h.name}
									selected={selected.includes(h)}
									disabled={busy}
									onPress={() =>
										setSelected((prev) =>
											prev.includes(h)
												? prev.filter((item) => item !== h)
												: [...prev, h]
										)
									}
								/>
							))}
						</View>
					) : null}
					<DatePicker
						label="Retomar em"
						min={tomorrow}
						value={resume}
						onChange={setResume}
						error={days ? undefined : "Escolha uma data a partir de amanhã."}
					/>
					{ending.length ? (
						<Text
							accessibilityLiveRegion="polite"
							className="text-sm text-night-warning"
						>
							Terminam antes da retomada: {ending.map((h) => h.name).join(", ")}
							. Para continuar depois, prorrogue o término.
						</Text>
					) : null}
					<FieldError>{error}</FieldError>
					<Button
						label={
							vacation
								? `Pausar selecionadas (${selected.length})`
								: "Confirmar pausa"
						}
						disabled={!days || !selected.length}
						pending={busy}
						onPress={() => void submit()}
					/>
				</View>
			</ScrollView>
		</BottomSheet>
	);
}
