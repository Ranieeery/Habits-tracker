import { MaterialCommunityIcons } from "@expo/vector-icons";
import type { CalendarDate } from "@habits/contracts";
import {
	type MovedOutItem,
	movedOutLabel,
	checkRescheduleUndo,
	RESCHEDULE_UNDONE_TOAST,
} from "@habits/core";
import { Text, View } from "react-native";
import { errorMessage, isUnauthorized } from "@/data/errors.ts";
import { useScheduleOptions, useUndoReschedule } from "@/data/hooks.ts";
import { usePalette } from "@/ui/theme.tsx";
import { Button } from "@/ui/button.tsx";
import { useToast } from "@/ui/toast.tsx";

/**
 * The occurrences postponed away from the day shown with a persistent undo when allowed:
 * notes "Pagar conta · Adiado para 27/10", without a checkbox, so the habit
 * missing from the list is explained. Only on today (the Hoje tab) and the
 * preview days; the history stays as it was.
 */
export function MovedOutNotes({
	items,
	today,
}: {
	items: readonly MovedOutItem[] | undefined;
	today: CalendarDate;
}) {
	const palette = usePalette();
	const { reschedules, timeZone } = useScheduleOptions();
	const undo = useUndoReschedule();
	const toast = useToast();
	if (!items || items.length === 0) return null;
	return (
		<View className="gap-1">
			{items.map(({ habit, toDate }) => {
				const label = movedOutLabel(toDate, today);
				const row = reschedules.byHabit
					.get(habit.id)
					?.byEffective.get(toDate)?.last;
				const canUndo =
					row &&
					checkRescheduleUndo({ timeZone, habit, row, rows: [row], today }) ===
						null;
				return (
					<View key={habit.id} className="gap-1">
						<View
							accessible
							accessibilityLabel={`${habit.name}, ${label.spoken}`}
							className="min-h-touch flex-row items-center gap-3 px-1"
						>
							<MaterialCommunityIcons
								name="calendar-arrow-right"
								size={20}
								color={palette.subtle}
							/>
							<Text className="flex-1 text-sm text-night-muted">
								<Text className="text-night-foreground">{habit.name}</Text>
								{` · ${label.text}`}
							</Text>
						</View>
						{canUndo ? (
							<Button
								label="Desfazer adiamento"
								accessibilityHint={habit.name}
								icon="undo"
								variant="secondary"
								disabled={undo.isPending}
								pending={
									undo.isPending && undo.variables?.rescheduleId === row.id
								}
								onPress={() =>
									undo.mutate(
										{ habitId: habit.id, rescheduleId: row.id },
										{
											onSuccess: () =>
												toast("info", RESCHEDULE_UNDONE_TOAST, habit.name),
											onError: (failure) => {
												if (!isUnauthorized(failure))
													toast(
														"error",
														"Não foi possível desfazer o adiamento",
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
