import type { DesktopHabitClassification } from "@habits/contracts";
import { DISCARD_CHANGES, habitClassification } from "@habits/core";
import { useLocalSearchParams, useNavigation, useRouter } from "expo-router";
import { usePreventRemove } from "expo-router/react-navigation";
import { useRef, useState } from "react";
import { Text, View } from "react-native";
import { DataError, errorMessage, isUnauthorized } from "@/data/errors.ts";
import {
	isSettled,
	useCreateHabit,
	useDeleteHabit,
	useDesktopOrganization,
	useHabits,
	useNewId,
	useRestoreHabit,
	useReuseArchivedTask,
	useScheduleOptions,
	useSyncStatus,
	useUndoTaskMerge,
	useUpdateClassification,
	useUpdateHabit,
} from "@/data/hooks.ts";
import { useToday, useUserTimeZone } from "@/data/today.ts";
import { Button } from "@/ui/button.tsx";
import { ConfirmDialog } from "@/ui/confirm-dialog.tsx";
import { Screen, type ScreenScroll } from "@/ui/screen.tsx";
import { useHideSplashWhen } from "@/ui/splash.ts";
import { EmptyState, QueryState } from "@/ui/states.tsx";
import { FieldError } from "@/ui/text-field.tsx";
import { useToast } from "@/ui/toast.tsx";
import { HabitForm } from "./habit-form.tsx";
import { useDiscardGuard } from "./use-discard-guard.ts";

function useErrorToast(title: string) {
	const toast = useToast();
	return (error: Error) => {
		if (!isUnauthorized(error)) toast("error", title, errorMessage(error));
	};
}

/**
 * Leaving a form screen (2.16.2): with unsaved changes, the header arrow,
 * Android back and its gesture (the predictive one is off, so it is a plain
 * back) are held by `usePreventRemove` and ask "Descartar alterações?" in
 * a `ConfirmDialog`; "Descartar" runs the navigation that was held. `leave`
 * is the flow's own way out (saved, archived, deleted): it never asks.
 */
function useLeaveGuard() {
	const router = useRouter();
	const navigation = useNavigation();
	const guard = useDiscardGuard();
	const leaving = useRef(false);
	usePreventRemove(guard.dirty, ({ data }) => {
		if (leaving.current) {
			navigation.dispatch(data.action);
			return;
		}
		guard.request(() => navigation.dispatch(data.action));
	});
	return {
		onDirtyChange: guard.onDirtyChange,
		leave: () => {
			leaving.current = true;
			router.back();
		},
		confirm: (
			<ConfirmDialog
				visible={guard.asking}
				title={DISCARD_CHANGES.title}
				body={DISCARD_CHANGES.body}
				cancelLabel={DISCARD_CHANGES.keep}
				confirmLabel={DISCARD_CHANGES.discard}
				onCancel={guard.keep}
				onConfirm={guard.discard}
			/>
		),
	};
}

export function NewHabitScreen() {
	useHideSplashWhen(true);
	const today = useToday();
	const timeZone = useUserTimeZone();
	const toast = useToast();
	const newId = useNewId();
	const [habitId] = useState(newId);
	const create = useCreateHabit();
	const reuse = useReuseArchivedTask();
	const onError = useErrorToast("Não foi possível criar o hábito");
	const exit = useLeaveGuard();
	const scrollRef = useRef<ScreenScroll>(null);
	const [error, setError] = useState<string>();
	const [saveError, setSaveError] = useState<unknown>();

	return (
		<Screen edges={["bottom"]} scrollRef={scrollRef}>
			{exit.confirm}
			<HabitForm
				today={today}
				timeZone={timeZone}
				allowArchivedReuse
				submitLabel="Criar hábito"
				pending={create.isPending || reuse.isPending}
				error={error}
				saveError={saveError}
				scrollRef={scrollRef}
				onDirtyChange={exit.onDirtyChange}
				onSubmit={({
					name,
					description,
					schedule,
					start_date,
					reuse: reuseInput,
				}) => {
					setError(undefined);
					setSaveError(undefined);
					if (reuseInput) {
						reuse.mutate(
							{ id: habitId, name, description, ...reuseInput },
							{
								onSuccess: () => {
									toast("success", "Tarefa criada", name);
									exit.leave();
								},
								onError: (failure) => {
									setSaveError(failure);
									if (!isUnauthorized(failure)) {
										setError(
											failure instanceof DataError && failure.kind === "offline"
												? "Conecte-se à internet para reutilizar uma tarefa arquivada. Seu rascunho foi mantido."
												: errorMessage(failure)
										);
									}
								},
							}
						);
						return;
					}
					if (!schedule) return;
					create.mutate(
						// Starts today or later ("Começa em"): never rewrites past days.
						{ id: habitId, name, description, schedule, start_date },
						{
							onSuccess: (habit) => {
								toast("success", "Hábito criado", habit.name);
								exit.leave();
							},
							onError: (failure) => {
								setSaveError(failure);
								onError(failure);
							},
						}
					);
				}}
			/>
		</Screen>
	);
}

type EditConfirmKind = "archive" | "delete" | "undo_merge" | null;

export function EditHabitScreen() {
	const { id } = useLocalSearchParams<{ id: string }>();
	const router = useRouter();
	const toast = useToast();
	const habits = useHabits();
	const orgQuery = useDesktopOrganization();
	const syncStatus = useSyncStatus();
	const today = useToday();
	const timeZone = useUserTimeZone();
	const { reschedules } = useScheduleOptions();
	const update = useUpdateHabit();
	const remove = useDeleteHabit();
	const restore = useRestoreHabit();
	const updateClassification = useUpdateClassification();
	const undoMerge = useUndoTaskMerge();
	const onError = useErrorToast("Não foi possível salvar o hábito");
	const onDeleteError = useErrorToast("Não foi possível apagar o hábito");
	const exit = useLeaveGuard();
	const scrollRef = useRef<ScreenScroll>(null);
	const [orgError, setOrgError] = useState<string>();
	const [saveError, setSaveError] = useState<unknown>();
	const [confirmKind, setConfirmKind] = useState<EditConfirmKind>(null);
	useHideSplashWhen(isSettled(habits));

	const offline = syncStatus.state === "offline";

	return (
		<Screen edges={["bottom"]} scrollRef={scrollRef}>
			{exit.confirm}
			<QueryState query={habits}>
				{(list) => {
					const habit = list.find((item) => item.id === id);
					if (!habit) {
						return (
							<EmptyState
								title="Hábito não encontrado"
								action={
									<Button
										variant="secondary"
										label="Voltar"
										onPress={() => router.back()}
									/>
								}
							/>
						);
					}
					const archived = habit.archived_at !== null;
					const organization = orgQuery.data;
					const classification = organization
						? habitClassification(habit, organization)
						: null;
					const merge = organization?.merges.find(
						(m) => m.primaryId === habit.id || m.sourceIds.includes(habit.id)
					);
					const explicitClassification =
						organization?.classifications[habit.id];

					const setArchived = (value: boolean) =>
						update.mutate(
							{ habitId: habit.id, changes: { archived: value } },
							{
								onSuccess: () => {
									toast(
										"success",
										value ? "Hábito arquivado" : "Hábito restaurado",
										habit.name
									);
									exit.leave();
								},
								onError,
							}
						);

					// The undo outlives this screen (it closes on success), so it
					// uses the promise, not callbacks tied to the screen.
					const undoDelete = () => {
						restore.mutateAsync(habit.id).then(
							() => toast("info", "Hábito restaurado", habit.name),
							(error: Error) => {
								if (!isUnauthorized(error)) {
									toast(
										"error",
										"Não foi possível restaurar o hábito",
										errorMessage(error)
									);
								}
							}
						);
					};
					const deleteHabit = () =>
						remove.mutate(habit.id, {
							onSuccess: () => {
								toast("info", "Hábito apagado", habit.name, {
									action: { label: "Desfazer", onPress: undoDelete },
								});
								exit.leave();
							},
							onError: onDeleteError,
						});

					const classify = (value: DesktopHabitClassification | null) => {
						setOrgError(undefined);
						updateClassification.mutate(
							{ habitId: habit.id, classification: value },
							{
								onSuccess: () =>
									toast("success", "Classificação atualizada", habit.name),
								onError: (failure) => {
									if (!isUnauthorized(failure)) {
										setOrgError(
											failure instanceof DataError && failure.kind === "offline"
												? "Conecte-se à internet para alterar a classificação."
												: errorMessage(failure)
										);
									}
								},
							}
						);
					};

					const performUndoMerge = () => {
						if (!merge || !organization) return;
						setOrgError(undefined);
						undoMerge.mutate(
							{ mergeId: merge.id, version: organization.version },
							{
								onSuccess: () => toast("success", "União desfeita", habit.name),
								onError: (failure) => {
									if (!isUnauthorized(failure)) {
										setOrgError(
											failure instanceof DataError && failure.kind === "offline"
												? "Conecte-se à internet para desfazer a união."
												: errorMessage(failure)
										);
									}
								},
							}
						);
					};

					return (
						<View className="gap-10">
							<ConfirmDialog
								visible={confirmKind !== null}
								title={
									confirmKind === "delete"
										? "Apagar hábito?"
										: confirmKind === "archive"
											? "Arquivar hábito?"
											: "Desfazer união?"
								}
								body={
									confirmKind === "delete"
										? `“${habit.name}” e todo o histórico dele saem do mapa e dos dias. Para manter o histórico, deixe-o arquivado.`
										: confirmKind === "archive"
											? `“${habit.name}” deixa de aparecer nos próximos dias. O histórico continua no mapa.`
											: "As tarefas voltam a aparecer separadas e os índices são recalculados com os registros vigentes. Marcações posteriores continuam preservadas."
								}
								cancelLabel="Cancelar"
								confirmLabel={
									confirmKind === "delete"
										? "Apagar"
										: confirmKind === "archive"
											? "Arquivar"
											: "Desfazer união"
								}
								onCancel={() => setConfirmKind(null)}
								onConfirm={() => {
									const kind = confirmKind;
									setConfirmKind(null);
									if (kind === "delete") deleteHabit();
									else if (kind === "archive") setArchived(true);
									else if (kind === "undo_merge") performUndoMerge();
								}}
							/>

							<HabitForm
								initial={habit}
								today={today}
								timeZone={timeZone}
								reschedules={reschedules}
								submitLabel="Salvar"
								pending={update.isPending}
								saveError={saveError}
								scrollRef={scrollRef}
								onDirtyChange={exit.onDirtyChange}
								onSubmit={(values) => {
									setSaveError(undefined);
									update.mutate(
										{
											habitId: habit.id,
											changes: {
												name: values.name,
												description: values.description,
												...(values.schedule && { schedule: values.schedule }),
											},
										},
										{
											onSuccess: () => {
												toast("success", "Hábito salvo", values.name);
												exit.leave();
											},
											onError: (failure) => {
												setSaveError(failure);
												onError(failure);
											},
										}
									);
								}}
							/>

							{organization ? (
								<View className="gap-3 border-t border-night-border pt-6">
									<View className="flex-row items-center justify-between">
										<Text className="text-sm font-semibold text-night-foreground">
											Classificação
										</Text>
										{classification ? (
											<Text className="text-xs text-night-muted">
												{merge
													? "Tarefa unida"
													: classification === "task"
														? "Tarefa"
														: "Rotina"}
											</Text>
										) : null}
									</View>
									{merge ? (
										<>
											<Text className="text-sm text-night-muted">
												Desfaça a união para alterar a classificação.
											</Text>
											{offline ? (
												<Text className="text-sm text-night-muted">
													Conecte-se à internet para desfazer a união.
												</Text>
											) : null}
											<Button
												variant="outline"
												icon="call-split"
												label="Desfazer união"
												disabled={offline || undoMerge.isPending}
												pending={undoMerge.isPending}
												onPress={() => setConfirmKind("undo_merge")}
											/>
										</>
									) : (
										<>
											<Text className="text-sm text-night-muted">
												{offline
													? "Conecte-se à internet para alterar a classificação."
													: "A categoria organiza Insights, o filtro do mapa e o resgate. A programação do item não muda."}
											</Text>
											<View className="gap-2">
												<Button
													variant="secondary"
													label="Definir como tarefa"
													disabled={
														offline ||
														updateClassification.isPending ||
														explicitClassification === "task"
													}
													pending={
														updateClassification.isPending &&
														updateClassification.variables?.classification ===
															"task"
													}
													onPress={() => classify("task")}
												/>
												<Button
													variant="secondary"
													label="Definir como rotina"
													disabled={
														offline ||
														updateClassification.isPending ||
														explicitClassification === "routine"
													}
													pending={
														updateClassification.isPending &&
														updateClassification.variables?.classification ===
															"routine"
													}
													onPress={() => classify("routine")}
												/>
												{explicitClassification !== undefined ? (
													<Button
														variant="ghost"
														label="Usar classificação automática"
														disabled={offline || updateClassification.isPending}
														onPress={() => classify(null)}
													/>
												) : null}
											</View>
										</>
									)}
									<FieldError>{orgError}</FieldError>
								</View>
							) : null}

							<View className="gap-3 border-t border-night-border pt-6">
								<Text className="text-sm text-night-muted">
									{archived
										? "Arquivado: não aparece nos dias a partir do arquivamento. Restaurar o traz de volta."
										: "Arquivar tira o hábito dos próximos dias e mantém o histórico."}
								</Text>
								{archived ? (
									<>
										<Button
											variant="secondary"
											icon="archive-arrow-up-outline"
											label="Desarquivar"
											disabled={update.isPending || remove.isPending}
											onPress={() => setArchived(false)}
										/>
										{/* 2.11.0: only archived habits can be deleted. */}
										<Text className="pt-3 text-sm text-night-muted">
											Apagar tira o hábito e todo o histórico dele do mapa e dos
											dias.
										</Text>
										<Button
											variant="danger"
											icon="trash-can-outline"
											label="Apagar hábito"
											disabled={update.isPending || remove.isPending}
											onPress={() => setConfirmKind("delete")}
										/>
									</>
								) : (
									<Button
										variant="danger"
										icon="archive-outline"
										label="Arquivar"
										disabled={update.isPending}
										onPress={() => setConfirmKind("archive")}
									/>
								)}
							</View>
						</View>
					);
				}}
			</QueryState>
		</Screen>
	);
}
