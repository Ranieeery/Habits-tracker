import type { GoalProgressMutation, Habit } from "@habits/contracts";
import { goalValue, goalProgress, todayIn } from "@habits/core";
import { useRef, useState } from "react";
import { View, Text } from "react-native";
import { useNewId, useRecordGoal } from "@/data/hooks.ts";
import { DataError, errorMessage } from "@/data/errors.ts";
import { type DayGoal, useGoalClock } from "@/data/sync/goal-hooks.ts";
import { useToday, useUserTimeZone } from "@/data/today.ts";
import { useToast } from "@/ui/toast.tsx";
import { FocusPressable } from "@/ui/focus-pressable.tsx";
import { ProgressBar } from "@/ui/progress-bar.tsx";
import { displayDate, reverseEntry } from "./goal-model.ts";
import { GoalSheet } from "./goal-sheet.tsx";

export type GoalTarget = {
	habit: Habit;
	date: string;
	summary: DayGoal;
	editable: boolean;
};
export type Action =
	| Pick<
			Extract<GoalProgressMutation, { type: "progress.add" }>,
			"type" | "amount"
	  >
	| Pick<
			Extract<GoalProgressMutation, { type: "progress.correct" }>,
			"type" | "expected_revision" | "expected_total" | "total"
	  >
	| { type: "progress.reverse"; entry_id: string; date: string };

export function useGoalEntry() {
	const [selection, select] = useState<
		(GoalTarget & { opened: string }) | null
	>(null);
	const [error, setError] = useState("");
	const { mutateAsync, isPending } = useRecordGoal();
	const toast = useToast();
	const today = useToday(),
		zone = useUserTimeZone(),
		now = useGoalClock(),
		newId = useNewId();
	const busy = useRef(false);
	function open(target: GoalTarget) {
		setError("");
		select({ ...target, opened: today });
	}
	async function save(
		target: GoalTarget,
		mutation: GoalProgressMutation,
		inline: boolean
	) {
		if (busy.current) return;
		busy.current = true;
		const { user, goal, origin } = target.summary;
		try {
			const result = await mutateAsync({ user, mutation });
			const progress = goalProgress(
				goal,
				result.entries.filter((e) => e.mutation.origin_date === origin)
			);
			if (inline) select(null);
			const undo = mutation.type === "progress.reverse";
			const total = progress ? goalValue(progress.total, goal) : "";
			toast(
				"success",
				undo
					? "Lançamento estornado"
					: target.habit.name +
							" · " +
							(progress?.completedOn && !target.summary.progress.completedOn
								? "Meta atingida"
								: "Progresso salvo"),
				"Total " + total + " · " + displayDate(mutation.date),
				undo
					? undefined
					: {
							durationMs: 6000,
							action: {
								label: "Desfazer",
								onPress: () =>
									void save(
										target,
										reverseEntry(mutation, newId(), now()),
										false
									),
							},
						}
			);
		} catch (e) {
			const text = e instanceof DataError ? e.message : errorMessage(e);
			if (inline) setError(text);
			else toast("error", "Não foi possível registrar", text);
		} finally {
			busy.current = false;
		}
	}
	function submit(target: GoalTarget, action: Action, inline = true) {
		const { habit, date, summary } = target;
		const stamp = now();
		if (
			!inline &&
			(todayIn(zone, stamp) !== today ||
				(summary.recoveredLater &&
					action.type === "progress.add" &&
					action.amount >= summary.progress.remaining))
		) {
			open(target);
			return;
		}
		void save(
			target,
			{
				mutation_id: newId(),
				created_at: stamp,
				habit_id: habit.id,
				goal_version_id: summary.version,
				origin_date: summary.origin,
				date,
				...action,
			},
			inline
		);
	}
	return {
		open,
		quick: (target: GoalTarget) =>
			submit(
				target,
				{ type: "progress.add", amount: target.summary.goal.step },
				false
			),
		busy: isPending,
		sheet: selection ? (
			<GoalSheet
				selection={selection}
				error={error}
				busy={isPending}
				close={() => select(null)}
				submit={submit}
			/>
		) : null,
	};
}

export function GoalControls({
	target,
	entry,
	showLabel = false,
}: {
	target: GoalTarget;
	entry: ReturnType<typeof useGoalEntry>;
	showLabel?: boolean;
}) {
	const {
		habit,
		summary: { goal, label, progress },
		editable,
		date,
	} = target;
	const step = goalValue(goal.step, goal);
	return (
		<View className="gap-1 px-4 pb-3">
			<ProgressBar
				ratio={progress.ratio}
				label={habit.name + " · " + displayDate(date)}
				valueText={label}
			/>
			<View className="flex-row flex-wrap items-center justify-between gap-1">
				<FocusPressable
					accessibilityRole="button"
					accessibilityLabel={
						(editable ? "Registrar progresso de " : "Histórico de ") +
						habit.name +
						", " +
						displayDate(date) +
						", " +
						label
					}
					className="min-h-touch shrink justify-center py-2 pr-3"
					onPress={() => entry.open(target)}
				>
					{showLabel ? (
						<Text className="text-sm text-night-foreground">{label}</Text>
					) : null}
					<Text className="text-sm font-semibold text-night-accent-text">
						{editable ? "Registrar progresso" : "Histórico de valores"}
					</Text>
				</FocusPressable>
				{editable && progress.remaining > 0 ? (
					<FocusPressable
						accessibilityRole="button"
						accessibilityLabel={"Adicionar " + step + " a " + habit.name}
						accessibilityHint={displayDate(date) + ", " + label}
						disabled={entry.busy}
						accessibilityState={{ disabled: entry.busy }}
						className="min-h-touch shrink justify-center rounded-md border border-night-border-control px-3 py-2 active:bg-night-surface-raised"
						onPress={() => entry.quick(target)}
					>
						<Text className="text-base font-semibold text-night-accent-text">
							+ {step}
						</Text>
					</FocusPressable>
				) : null}
			</View>
		</View>
	);
}
