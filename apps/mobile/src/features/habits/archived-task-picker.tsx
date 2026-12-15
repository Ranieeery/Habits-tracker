import { type ArchivedTask, isSupportedSchedule } from "@habits/contracts";
import { formatDayMonthYear, matchesHabitName } from "@habits/core";
import { ActivityIndicator, ScrollView, Text, View } from "react-native";
import { DataError } from "@/data/errors.ts";
import { useArchivedTasks } from "@/data/hooks.ts";
import { usePalette } from "@/ui/theme.tsx";
import { Button } from "@/ui/button.tsx";
import { PressableScale } from "@/ui/pressable-scale.tsx";

function archivedTaskDate(task: ArchivedTask): string {
	const { schedule, start_date } = task.habit;
	if (isSupportedSchedule(schedule)) {
		if (schedule.type === "once") return schedule.date;
		if (schedule.type === "deadline") return schedule.due_date;
	}
	return start_date;
}

/**
 * Online-only picker of past and archived tasks for reuse when creating a new
 * task. Filters accent-insensitively with `matchesHabitName` and renders each
 * match's name, scheduled/start date, and "Passada" or "Arquivada" state.
 */
export function ArchivedTaskPicker({
	search,
	onChoose,
}: {
	search: string;
	onChoose: (task: ArchivedTask) => void;
}) {
	const palette = usePalette();
	const query = useArchivedTasks();
	const offline =
		(query.isPending && query.fetchStatus === "paused") ||
		(query.error instanceof DataError && query.error.kind === "offline");
	const filtered = query.data?.filter(({ habit }) =>
		matchesHabitName(habit.name, search)
	);

	return (
		<View className="gap-2">
			{query.isPending && query.fetchStatus !== "paused" ? (
				<View
					accessible
					accessibilityRole="progressbar"
					accessibilityLabel="Buscando tarefas anteriores"
					className="flex-row items-center gap-2 py-2"
				>
					<ActivityIndicator color={palette.accent.DEFAULT} size="small" />
					<Text className="text-sm text-night-muted">
						Buscando tarefas anteriores…
					</Text>
				</View>
			) : null}

			{offline || query.isError ? (
				<View
					accessibilityRole="alert"
					className="gap-2 rounded-xl border border-night-danger bg-night-danger-surface p-3"
				>
					<Text className="text-sm text-night-foreground">
						{offline
							? "Conecte-se à internet para buscar tarefas anteriores."
							: "Não foi possível buscar as tarefas anteriores."}
					</Text>
					<Button
						variant="secondary"
						label="Tentar novamente"
						onPress={() => void query.refetch()}
					/>
				</View>
			) : null}

			{filtered?.length === 0 ? (
				<Text
					accessibilityLiveRegion="polite"
					className="py-1 text-sm text-night-muted"
				>
					Nenhuma tarefa anterior encontrada.
				</Text>
			) : null}

			{filtered && filtered.length > 0 ? (
				<ScrollView
					nestedScrollEnabled
					keyboardShouldPersistTaps="handled"
					style={{ maxHeight: 224 }}
					className="rounded-xl border border-night-border bg-night-bg p-1"
				>
					{filtered.map((task, index) => {
						const { habit } = task;
						const dateText = formatDayMonthYear(archivedTaskDate(task));
						const status = habit.lifecycle?.cancelled
							? "Cancelada"
							: habit.archived_at !== null
								? "Arquivada"
								: "Passada";
						return (
							<PressableScale
								key={habit.id}
								accessibilityRole="button"
								accessibilityLabel={`${habit.name}, ${dateText}, ${status}`}
								onPress={() => onChoose(task)}
								className={`min-h-touch justify-center gap-1 rounded-lg px-3 py-2.5 active:bg-night-surface-raised ${index > 0 ? "border-t border-night-border" : ""}`}
							>
								<Text className="text-base font-medium text-night-foreground">
									{habit.name}
								</Text>
								<View className="flex-row flex-wrap items-center gap-2">
									<Text
										style={{ fontVariant: ["tabular-nums"] }}
										className="text-xs text-night-muted"
									>
										{dateText}
									</Text>
									<Text className="rounded border border-night-border-strong px-1.5 py-0.5 text-xs text-night-muted">
										{status}
									</Text>
								</View>
							</PressableScale>
						);
					})}
				</ScrollView>
			) : null}
		</View>
	);
}
