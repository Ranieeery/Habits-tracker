import { useState } from "react";
import { Text, View } from "react-native";
import { useWeeklyQueue } from "@/data/hooks.ts";
import {
	weeklyAction,
	weeklyStatus,
	weeklyValue,
	type WeeklyReview,
} from "@/data/sync/weekly-review.ts";
import { Button } from "@/ui/button.tsx";
import { ConfirmDialog } from "@/ui/confirm-dialog.tsx";
import { useToast } from "@/ui/toast.tsx";
import { formatShortDate } from "@/lib/format.ts";

function title(item: WeeklyReview) {
	const m = item.mutation;
	if (m.type === "weekly.update") return item.habitName;
	const date =
		"date" in m
			? m.date
			: m.type === "weekly.excuse"
				? m.week_start
				: m.type === "weekly.create"
					? m.start_date
					: m.version.effective_date;
	return (
		item.habitName +
		" · " +
		(m.type === "weekly.excuse" ? "Semana de " : "") +
		formatShortDate(date)
	);
}

export function WeeklyQueue() {
	const { query, resolve } = useWeeklyQueue();
	const toast = useToast();
	const [choice, setChoice] = useState<{
		item: WeeklyReview;
		confirm: boolean;
	} | null>(null);
	if (query.isError)
		return (
			<Text accessibilityRole="alert" className="text-base text-night-danger">
				Não foi possível ler as alterações semanais.
			</Text>
		);
	if (!query.data?.length) return null;
	return (
		<View className="gap-3 border-t border-night-border pt-6">
			<Text
				accessibilityRole="header"
				className="text-lg font-bold text-night-foreground"
			>
				Metas semanais em sincronização
			</Text>
			{query.data.map((item) => {
				const failed = item.state === "failed";
				return (
					<View
						key={item.mutation.mutation_id}
						className="gap-2 rounded-xl border border-night-border bg-night-surface p-4"
					>
						<Text className="text-base font-semibold text-night-foreground">
							{title(item)}
						</Text>
						<Text className="text-base text-night-foreground">
							{weeklyAction(item)}
						</Text>
						<Text
							className={
								failed
									? "text-sm text-night-danger"
									: "text-sm text-night-muted"
							}
						>
							{weeklyStatus(item)}
						</Text>
						{item.confirmed !== null ? (
							<Text className="text-sm text-night-muted">
								{item.mutation.type === "weekly.excuse"
									? "Saldo confirmado da semana"
									: "Saldo confirmado do dia"}{" "}
								· {weeklyValue(item.confirmed, item.goal)}
							</Text>
						) : null}
						{item.correction ? (
							<Button
								variant="primary"
								label="Aplicar alteração"
								disabled={resolve.isPending}
								onPress={() => setChoice({ item, confirm: true })}
							/>
						) : null}
						{failed && !item.blocked ? (
							<Button
								variant="careful"
								label="Descartar alteração"
								disabled={resolve.isPending}
								onPress={() => setChoice({ item, confirm: false })}
							/>
						) : null}
					</View>
				);
			})}
			{choice ? (
				<ConfirmDialog
					visible
					title={
						choice.confirm
							? "Aplicar alteração revisada?"
							: "Descartar alteração?"
					}
					body={
						choice.confirm
							? title(choice.item) +
								". Saldo confirmado de " +
								weeklyValue(choice.item.confirmed!, choice.item.goal) +
								". " +
								weeklyAction(choice.item) +
								"? " +
								choice.item.warning
							: title(choice.item) +
								". Apenas esta alteração local será removida. Os registros confirmados serão mantidos."
					}
					cancelLabel="Cancelar"
					confirmLabel={choice.confirm ? "Aplicar alteração" : "Descartar"}
					onCancel={() => setChoice(null)}
					onConfirm={() => {
						setChoice(null);
						resolve.mutate(choice, {
							onError: () =>
								toast(
									"error",
									"Não foi possível resolver",
									"Confira os dados atualizados e tente de novo."
								),
						});
					}}
				/>
			) : null}
		</View>
	);
}
