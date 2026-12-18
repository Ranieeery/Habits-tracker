import { type Habit, type GoalProgressEntry } from "@habits/contracts";
import { goalProgress, goalVersionAt, goalValue } from "@habits/core";
import { useState } from "react";
import { Text, View } from "react-native";
import { useGoalProgress } from "@/data/hooks.ts";
import { Button } from "@/ui/button.tsx";
import { displayDate } from "./goal-model.ts";
import { useGoalEntry } from "./goal-controls.tsx";

export function GoalHistory({ habit }: { habit: Habit }) {
	const { data } = useGoalProgress(habit.id);
	const entry = useGoalEntry();
	const [limit, setLimit] = useState(5);
	if (!data?.history.length && !data?.pending.length) return null;
	const byOrigin = new Map<string, GoalProgressEntry[]>();
	for (const row of data.entries) {
		const origin = row.mutation.origin_date;
		const list = byOrigin.get(origin) ?? [];
		list.push(row);
		byOrigin.set(origin, list);
	}
	return (
		<View className="gap-2">
			<Text
				accessibilityRole="header"
				className="text-lg font-semibold text-night-foreground"
			>
				Histórico de valores
			</Text>
			{data.pending.length ? (
				<Text className="text-sm text-night-muted">
					{data.pending.some((e) => e.state === "failed")
						? "Alteração rejeitada. Confira em Sincronização."
						: "Aguardando sincronização."}
				</Text>
			) : null}
			{!byOrigin.size ? (
				<Text className="text-sm text-night-muted">
					Nenhum lançamento ainda.
				</Text>
			) : null}
			{[...byOrigin.keys()]
				.sort()
				.reverse()
				.slice(0, limit)
				.map((origin) => {
					const version = goalVersionAt(data.history, origin);
					if (!version || version.goal.type === "binary") return null;
					const goal = version.goal;
					const progress = goalProgress(goal, byOrigin.get(origin)!);
					if (!progress) return null;
					const label =
						goalValue(progress.total, goal) +
						" de " +
						goalValue(goal.target, goal);
					return (
						<Button
							key={origin}
							label={displayDate(origin) + " · " + label}
							variant="secondary"
							onPress={() =>
								entry.open({
									habit,
									date: origin,
									editable: false,
									summary: {
										user: data.user,
										origin,
										version: version.id,
										goal,
										progress,
										label,
									},
								})
							}
						/>
					);
				})}
			{byOrigin.size > limit ? (
				<Button
					variant="ghost"
					label="Mais ocorrências"
					onPress={() => setLimit(limit + 10)}
				/>
			) : null}
			{entry.sheet}
		</View>
	);
}
