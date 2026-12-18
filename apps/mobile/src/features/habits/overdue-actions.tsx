import type { Habit, CalendarDate } from "@habits/contracts";
import {
	isWithinWriteWindow,
	overdueReschedule,
	type ScheduleOptions,
} from "@habits/core";
import { useRef } from "react";
import { View, Text } from "react-native";
import type { RescheduleContext } from "@/features/day/habit-actions-sheet.tsx";
import type { RowWriteState } from "@/features/day/use-completion-change.ts";
import { formatShortDate } from "@/lib/format.ts";
import { Button } from "@/ui/button.tsx";

export function OverdueActions({
	habit,
	since,
	today,
	options,
	write,
	onComplete,
	onAction,
}: {
	habit: Habit;
	since: CalendarDate;
	today: CalendarDate;
	options: ScheduleOptions;
	write?: RowWriteState;
	onComplete?: () => void;
	onAction: (
		habit: Habit,
		origin: View | null,
		context: RescheduleContext
	) => void;
}) {
	const postpone = useRef<View>(null);
	const excuse = useRef<View>(null);
	const { availability, ...occurrence } = overdueReschedule(
		habit,
		since,
		today,
		options
	);
	const hint = habit.name + " · " + formatShortDate(since);
	return (
		<View className="gap-1 px-1 pt-1">
			<View className="flex-row flex-wrap items-center gap-1">
				{onComplete ? (
					<Button
						variant="outline"
						label="Concluir"
						className="px-3"
						accessibilityHint={hint + " · Registra a conclusão hoje"}
						pending={write?.writing}
						onPress={onComplete}
					/>
				) : null}
				{availability.state !== "hidden" ? (
					<Button
						ref={postpone}
						label="Adiar"
						className="px-3"
						variant="secondary"
						disabled={write?.writing || availability.state === "disabled"}
						accessibilityHint={hint}
						onPress={() =>
							onAction(habit, postpone.current, {
								availability,
								occurrence,
								directAction: "reschedule",
							})
						}
					/>
				) : null}
				{isWithinWriteWindow(since, today) ? (
					<Button
						ref={excuse}
						variant="ghost"
						className="px-3"
						label="Dispensar"
						disabled={write?.writing}
						accessibilityHint={hint}
						onPress={() =>
							onAction(habit, excuse.current, {
								availability,
								occurrence,
								directAction: "excused",
								exceptionDate: since,
							})
						}
					/>
				) : null}
			</View>
			{availability.state === "disabled" ? (
				<Text className="text-sm text-night-muted">{availability.reason}</Text>
			) : null}
			{write?.error ? (
				<Text
					accessibilityLiveRegion="polite"
					className="text-sm text-night-danger"
				>
					{write.error}
				</Text>
			) : null}
		</View>
	);
}
