import { MaterialCommunityIcons } from "@expo/vector-icons";
import { WeeklyQueue } from "./weekly-queue.tsx";
import { GoalQueue } from "./goal-queue.tsx";
import { useState } from "react";
import { Text, View } from "react-native";
import { errorMessage, isUnauthorized } from "@/data/errors.ts";
import {
	useDiscardFailures,
	useNewId,
	useResolveMergedCompletion,
	useRetryFailures,
	useRunBackgroundSync,
	useSyncFailures,
	useSyncNow,
	useSyncStatus,
} from "@/data/hooks.ts";
import type { FailureView } from "@/data/sync/failures.ts";
import { formatShortDate } from "@/lib/format.ts";
import { isClockSkewed, syncLabel } from "@/lib/sync-label.ts";
import { usePalette } from "@/ui/theme.tsx";
import { Button } from "@/ui/button.tsx";
import { ConfirmDialog } from "@/ui/confirm-dialog.tsx";
import { Screen } from "@/ui/screen.tsx";
import { useHideSplashWhen } from "@/ui/splash.ts";
import { EmptyState, QueryState } from "@/ui/states.tsx";
import { useToast } from "@/ui/toast.tsx";

/** Sync state, "Sincronizar agora", and the changes the server refused. */
export function SyncScreen() {
	const palette = usePalette();
	useHideSplashWhen(true);
	const status = useSyncStatus();
	const failures = useSyncFailures();
	const syncNow = useSyncNow();
	const { label } = syncLabel(status);

	return (
		<Screen>
			<View className="gap-2">
				<Text className="text-lg font-bold text-night-foreground">{label}</Text>
				<Text className="text-sm text-night-muted">
					Suas alterações ficam salvas neste aparelho e são enviadas quando
					houver conexão.
					{status.pending > 0
						? ` ${status.pending} ${status.pending === 1 ? "alteração aguarda" : "alterações aguardam"} envio.`
						: ""}
				</Text>
			</View>
			<Button
				icon="cloud-sync-outline"
				label="Sincronizar agora"
				pending={syncNow.isPending || status.state === "syncing"}
				onPress={() => syncNow.mutate()}
			/>
			{__DEV__ ? <RunBackgroundTask /> : null}
			<GoalQueue />
			<WeeklyQueue />

			{isClockSkewed(status.clockSkewMs) ? (
				<View
					accessibilityRole="alert"
					className="flex-row gap-3 rounded-xl border border-night-border bg-night-surface p-4"
				>
					<MaterialCommunityIcons
						name="clock-alert-outline"
						size={20}
						color={palette.danger.DEFAULT}
					/>
					<Text className="flex-1 text-sm text-night-foreground">
						O relógio do aparelho parece errado. Ajuste a data e a hora
						automáticas: hábitos marcados podem cair no dia errado.
					</Text>
				</View>
			) : null}

			<View className="gap-3 border-t border-night-border pt-6">
				<Text
					accessibilityRole="header"
					className="text-lg font-bold text-night-foreground"
				>
					Outras falhas
				</Text>
				<QueryState query={failures}>
					{(list) =>
						list.length === 0 ? (
							<EmptyState
								title="Nenhuma outra falha"
								description="As demais alterações foram aceitas ou aguardam envio."
							/>
						) : (
							<View className="gap-3">
								<Text className="text-sm text-night-muted">
									O servidor recusou estas alterações. Elas não aparecem nos
									seus dados até você tentar de novo; descartar apaga de vez.
								</Text>
								{list.map((failure) => (
									<FailureRow key={failure.mutationId} failure={failure} />
								))}
							</View>
						)
					}
				</QueryState>
			</View>
		</Screen>
	);
}

/** Development builds only: runs the background task now (manual checks). */
function RunBackgroundTask() {
	const run = useRunBackgroundSync();
	return (
		<Button
			variant="ghost"
			icon="bug-outline"
			label="Rodar a tarefa em segundo plano (debug)"
			pending={run.isPending}
			onPress={() => run.mutate()}
		/>
	);
}

function FailureRow({ failure }: { failure: FailureView }) {
	const retry = useRetryFailures();
	const discard = useDiscardFailures();
	const resolve = useResolveMergedCompletion();
	const newId = useNewId();
	const toast = useToast();
	const [confirmingDiscard, setConfirmingDiscard] = useState(false);
	const ids = [failure.mutationId, ...failure.dependents];
	const { resolution } = failure;

	const extra = failure.dependents.length;
	const discardBody =
		extra > 0
			? `Ela e ${extra} ${extra === 1 ? "alteração que depende" : "alterações que dependem"} dela serão apagadas deste aparelho.`
			: "Ela será apagada deste aparelho.";

	const applyToPrimary = () => {
		if (resolution?.kind !== "apply_to_primary") return;
		resolve.mutate(
			{
				mutationId: failure.mutationId,
				replacement: {
					mutation_id: newId(),
					created_at: Date.now(),
					type: "completion.set",
					id: newId(),
					habit_id: resolution.primaryId,
					date: resolution.date,
					completed: resolution.completed,
				},
			},
			{
				onSuccess: () => {
					toast("success", "Marcação aplicada", resolution.primaryName);
				},
				onError: (err) => {
					if (!isUnauthorized(err)) {
						toast(
							"error",
							"Não foi possível aplicar a marcação",
							errorMessage(err)
						);
					}
				},
			}
		);
	};

	const busy = retry.isPending || discard.isPending || resolve.isPending;

	return (
		<View className="gap-3 rounded-xl border border-night-danger bg-night-danger-surface p-4">
			<ConfirmDialog
				visible={confirmingDiscard}
				title="Descartar alteração?"
				body={discardBody}
				cancelLabel="Cancelar"
				confirmLabel="Descartar"
				onCancel={() => setConfirmingDiscard(false)}
				onConfirm={() => {
					setConfirmingDiscard(false);
					discard.mutate(ids);
				}}
			/>

			<View className="gap-1">
				<Text className="text-base font-semibold text-night-foreground">
					{failure.action}
				</Text>
				<Text className="text-sm text-night-danger">{failure.reason}</Text>
				{resolution?.kind === "apply_to_primary" ? (
					<Text className="text-sm text-night-muted">
						Você pode aplicar esta marcação em “{resolution.primaryName}” (
						{formatShortDate(resolution.date)}) ou descartá-la.
					</Text>
				) : resolution?.kind === "discard_only" ? (
					<Text className="text-sm text-night-muted">
						Esta alteração não pode ser reaplicada enquanto a união estiver
						ativa. Descarte para limpar a fila.
					</Text>
				) : null}
			</View>
			<View className="flex-row flex-wrap gap-2">
				{resolution?.kind === "apply_to_primary" ? (
					<Button
						variant="primary"
						icon="check-circle-outline"
						label="Aplicar na tarefa principal"
						pending={resolve.isPending}
						disabled={busy}
						onPress={applyToPrimary}
					/>
				) : resolution?.kind === "discard_only" ? null : (
					<Button
						variant="secondary"
						icon="refresh"
						label="Tentar de novo"
						pending={retry.isPending}
						disabled={busy}
						onPress={() => retry.mutate(ids)}
					/>
				)}
				<Button
					variant="careful"
					icon="delete-outline"
					label="Descartar"
					pending={discard.isPending}
					disabled={busy}
					onPress={() => setConfirmingDiscard(true)}
				/>
			</View>
		</View>
	);
}
