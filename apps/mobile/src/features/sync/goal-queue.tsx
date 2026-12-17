import { useState } from "react";
import { Text, View } from "react-native";
import { useGoalQueue, type GoalReview } from "@/data/hooks.ts";
import { goalStatus, goalAction, goalValue } from "@/data/sync/goal-label.ts";
import { Button } from "@/ui/button.tsx";
import { ConfirmDialog } from "@/ui/confirm-dialog.tsx";
import { useToast } from "@/ui/toast.tsx";
import { formatShortDate } from "@/lib/format.ts";

export function GoalQueue() {
	const { query, resolve } = useGoalQueue();
	const toast = useToast();
	const [choice, setChoice] = useState<{
		item: GoalReview;
		confirm: boolean;
	} | null>(null);
	if (query.isError)
		return (
			<Text accessibilityRole="alert" className="text-base text-night-danger">
				Não foi possível ler as metas pendentes.
			</Text>
		);
	if (!query.data?.length) return null;
	return (
		<View className="gap-3 border-t border-night-border pt-6">
			<Text
				accessibilityRole="header"
				className="text-lg font-bold text-night-foreground"
			>
				Metas em sincronização
			</Text>
			{query.data.map((item) => {
				const m = item.mutation;
				const date = m.type === "goal.set" ? m.version.effective_date : m.date;
				const failed = item.state === "failed";
				return (
					<View
						key={m.mutation_id}
						className="gap-2 rounded-xl border border-night-border bg-night-surface p-4"
					>
						<Text className="text-base font-semibold text-night-foreground">
							{item.habitName} · {formatShortDate(date)}
						</Text>
						<Text className="text-base text-night-foreground">
							{goalAction(item)}
						</Text>
						<Text
							className={
								failed
									? "text-sm text-night-danger"
									: "text-sm text-night-muted"
							}
						>
							{goalStatus(item)}
						</Text>
						{failed && item.confirmed !== null ? (
							<Text className="text-sm text-night-muted">
								Saldo confirmado até esse dia:{" "}
								{goalValue(item.confirmed, item.goal)}
							</Text>
						) : null}
						{failed ? (
							<View className="gap-2">
								{item.canConfirm ? (
									<Button
										variant="primary"
										label="Aplicar correção"
										disabled={resolve.isPending}
										onPress={() => setChoice({ item, confirm: true })}
									/>
								) : null}
								<Button
									variant="careful"
									label="Descartar alteração"
									disabled={resolve.isPending}
									onPress={() => setChoice({ item, confirm: false })}
								/>
							</View>
						) : null}
					</View>
				);
			})}
			{choice ? (
				<ConfirmDialog
					visible
					title={
						choice.confirm ? "Substituir o saldo?" : "Descartar alteração?"
					}
					body={
						choice.confirm
							? "Saldo confirmado de " +
								goalValue(choice.item.confirmed!, choice.item.goal) +
								". " +
								goalAction(choice.item) +
								" em " +
								choice.item.habitName +
								"?"
							: "Apenas esta alteração local será removida. Os registros confirmados serão mantidos."
					}
					cancelLabel="Cancelar"
					confirmLabel={choice.confirm ? "Aplicar correção" : "Descartar"}
					onCancel={() => setChoice(null)}
					onConfirm={() => {
						setChoice(null);
						resolve.mutate(choice, {
							onError: () =>
								toast(
									"error",
									"Não foi possível resolver",
									"Confira o saldo atualizado e tente de novo."
								),
						});
					}}
				/>
			) : null}
		</View>
	);
}
