import { type Habit, isSupportedSchedule } from "@habits/contracts";
import { latestDueDate } from "@habits/core";
import { useState } from "react";
import { ScrollView, Text, useWindowDimensions, View } from "react-native";
import { errorMessage } from "@/data/errors.ts";
import {
	useArchivedTasks,
	useNewId,
	useReuseArchivedTask,
} from "@/data/hooks.ts";
import { useToday } from "@/data/today.ts";
import { BottomSheet } from "@/ui/bottom-sheet.tsx";
import { Button } from "@/ui/button.tsx";
import { DatePicker } from "@/ui/date-picker.tsx";
import { FieldError } from "@/ui/text-field.tsx";
import { useToast } from "@/ui/toast.tsx";

/** Fetch the version only when requested, keeping the rest of editing offline. */
export function RepeatTaskSheet({
	habit,
	onClose,
	onSaved,
}: {
	habit: Habit;
	onClose: () => void;
	onSaved: () => void;
}) {
	const { height } = useWindowDimensions();
	const query = useArchivedTasks();
	const source = query.data?.find((item) => item.habit.id === habit.id);
	const reuse = useReuseArchivedTask();
	const today = useToday();
	const toast = useToast();
	const newId = useNewId();
	const [id] = useState(newId);
	const [date, setDate] = useState("");
	const deadline =
		isSupportedSchedule(habit.schedule) && habit.schedule.type === "deadline";
	const ready = !!source && !query.isFetching && !query.isError;
	const submit = () => {
		if (!ready || !source || !date || reuse.isPending) return;
		reuse.mutate(
			{
				id,
				source_id: habit.id,
				source_version: source.version,
				name: source.habit.name,
				description: source.habit.description,
				schedule: deadline
					? { type: "deadline", due_date: date }
					: { type: "once", date },
			},
			{
				onSuccess: () => {
					toast("success", "Tarefa agendada", source.habit.name);
					onSaved();
				},
			}
		);
	};
	return (
		<BottomSheet
			visible
			title="Fazer novamente"
			onClose={() => {
				if (!reuse.isPending) onClose();
			}}
		>
			<ScrollView
				style={{ maxHeight: height * 0.7, flexShrink: 1 }}
				keyboardShouldPersistTaps="handled"
			>
				<View className="gap-3">
					<Text className="text-base text-night-foreground">
						{source?.habit.name ?? habit.name}
					</Text>
					<Text className="text-sm text-night-muted">
						Cria uma nova tarefa e mantém o histórico reunido. É preciso estar
						online.
					</Text>
					<DatePicker
						label={deadline ? "Novo prazo" : "Nova data"}
						min={today}
						today={today}
						max={deadline ? latestDueDate(today) : undefined}
						value={date}
						onChange={setDate}
					/>
					{!ready ? (
						query.isFetching ? (
							<Text className="text-sm text-night-muted">
								Conferindo a tarefa…
							</Text>
						) : (
							<>
								<FieldError>
									{query.isError
										? errorMessage(query.error)
										: "Tarefa indisponível. Confira sua conexão e sincronize as alterações."}
								</FieldError>
								<Button
									variant="secondary"
									label="Tentar novamente"
									onPress={() => void query.refetch()}
								/>
							</>
						)
					) : null}
					<FieldError>
						{reuse.isError ? errorMessage(reuse.error) : undefined}
					</FieldError>
					<Button
						label="Confirmar nova data"
						disabled={!ready || date < today}
						pending={reuse.isPending}
						onPress={submit}
					/>
				</View>
			</ScrollView>
		</BottomSheet>
	);
}
