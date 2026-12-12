import type { CalendarDate, Habit } from "@habits/contracts";
import { exceptionAt } from "@habits/core";
import { Text, View } from "react-native";
import { errorMessage, isUnauthorized } from "@/data/errors.ts";
import { useSetException } from "@/data/hooks.ts";
import { Button } from "@/ui/button.tsx";
import { useToast } from "@/ui/toast.tsx";

export function ExceptionNotes({
	habits,
	date,
	editable,
}: {
	habits: readonly Habit[];
	date: CalendarDate;
	editable: boolean;
}) {
	const undo = useSetException();
	const toast = useToast();
	return (
		<View className="gap-2">
			<Text
				accessibilityRole="header"
				className="text-sm font-semibold text-night-muted"
			>
				Exceções do dia
			</Text>
			{habits.map((habit) => {
				const row = exceptionAt(habit, date);
				if (!row) return null;
				const excused = row.kind === "excused";
				return (
					<View
						key={habit.id}
						className="gap-2 rounded-xl border border-night-border bg-night-surface px-4 py-3"
					>
						<Text
							selectable
							className="text-base font-semibold text-night-foreground"
						>
							{habit.name}
						</Text>
						<Text className="text-sm text-night-muted">
							{excused
								? "Dispensa · fora da taxa de conclusão"
								: "Falta · conta na taxa de conclusão"}
						</Text>
						{row.reason ? (
							<Text selectable className="text-sm text-night-foreground">
								{row.reason}
							</Text>
						) : null}
						{editable && habit.archived_at === null ? (
							<Button
								icon="undo"
								variant="secondary"
								label={excused ? "Desfazer dispensa" : "Desfazer falta"}
								accessibilityHint={habit.name}
								disabled={undo.isPending}
								pending={undo.isPending && undo.variables?.habitId === habit.id}
								onPress={() =>
									undo.mutate(
										{
											habitId: habit.id,
											change: { date, expected: row, exception: null },
										},
										{
											onSuccess: () =>
												toast("info", "Alteração desfeita", habit.name),
											onError: (failure) => {
												if (!isUnauthorized(failure))
													toast(
														"error",
														"Não foi possível desfazer",
														errorMessage(failure)
													);
											},
										}
									)
								}
							/>
						) : null}
					</View>
				);
			})}
		</View>
	);
}
