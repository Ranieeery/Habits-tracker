import { GoalHistory } from "./goal-history.tsx";
import { finishHabitSave } from "@habits/core";
import { useHabitFooter } from "./habit-form-controls.tsx";
import {
	type DesktopHabitClassification,
	type RoutineLifecycle,
} from "@habits/contracts";
import {
	DISCARD_CHANGES,
	classificationMenuState,
	habitClassification,
	canRepeatTask,
	periodLabel,
	routineStatus,
	resumeRoutine,
	setRoutineEnd,
} from "@habits/core";
import {
	Stack,
	useLocalSearchParams,
	useNavigation,
	useRouter,
} from "expo-router";
import { usePreventRemove } from "expo-router/react-navigation";
import { useRef, useState } from "react";
import { Text, View } from "react-native";
import { DataError, errorMessage, isUnauthorized } from "@/data/errors.ts";
import {
	isSettled,
	useCreateHabit,
	useDay,
	useDeleteHabit,
	useDeadlineFirsts,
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
import { PauseSheet } from "./pause-sheet.tsx";
import { RepeatTaskSheet } from "./repeat-task-sheet.tsx";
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
		dirty: guard.dirty,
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
	const form = useHabitFooter(create.isPending || reuse.isPending, false);
	const [error, setError] = useState<string>();
	const [saveError, setSaveError] = useState<unknown>();

	return (
		<Screen
			edges={["bottom"]}
			scrollRef={scrollRef}
			footer={form.footer}
			keyboardFooter
		>
			<Stack.Screen options={{ title: form.title }} />
			{exit.confirm}
			<HabitForm
				today={today}
				timeZone={timeZone}
				allowArchivedReuse
				onWeeklyCreated={() => {
					toast("success", "Meta semanal criada");
					exit.leave();
				}}
				{...form.fields}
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
					lifecycle,
					saveGoal,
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
						{ id: habitId, name, description, schedule, start_date, lifecycle },
						{
							onSuccess: (habit) => {
								finishHabitSave(saveGoal, habit.id, () => {
									toast("success", "Hábito criado", habit.name);
									exit.leave();
								});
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

type EditConfirmKind = "archive" | "delete" | "undo_merge" | "end" | null;

export function EditHabitScreen() {
	const { id } = useLocalSearchParams<{ id: string }>();
	const router = useRouter();
	const toast = useToast();
	const habits = useHabits();
	const firsts = useDeadlineFirsts();
	const orgQuery = useDesktopOrganization();
	const syncStatus = useSyncStatus();
	const today = useToday();
	const day = useDay(today);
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
	const form = useHabitFooter(update.isPending, true);
	const [orgError, setOrgError] = useState<string>();
	const [saveError, setSaveError] = useState<unknown>();
	const [confirmKind, setConfirmKind] = useState<EditConfirmKind>(null);
	const [sheet, setSheet] = useState<"pause" | "repeat" | null>(null);
	useHideSplashWhen(isSettled(habits));

	const offline = syncStatus.state === "offline";

	return (
		<Screen
			edges={["bottom"]}
			scrollRef={scrollRef}
			footer={form.footer}
			keyboardFooter
		>
			<Stack.Screen options={{ title: form.title }} />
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
					const status = routineStatus(habit, today);
					const task = habitClassification(habit) === "task";
					const period = periodLabel(habit, today);
					const organization = orgQuery.data;
					const classification = organization
						? habitClassification(habit, organization)
						: null;
					const canRepeat =
						task &&
						classification !== "routine" &&
						canRepeatTask(
							habit,
							today,
							firsts.data?.[habit.id],
							day.data?.completed_habit_ids.includes(habit.id)
						);
					const merge = organization?.merges.find(
						(m) => m.primaryId === habit.id || m.sourceIds.includes(habit.id)
					);
					const explicitClassification =
						organization?.classifications[habit.id];
					const menu = classificationMenuState(
						classification,
						explicitClassification
					);
					const savePeriod = (lifecycle: RoutineLifecycle, result: string) =>
						update.mutate(
							{
								habitId: habit.id,
								changes: {
									lifecycle,
									expected_lifecycle: habit.lifecycle ?? null,
								},
							},
							{
								onSuccess: () => {
									toast("success", result, habit.name);
									exit.leave();
								},
								onError,
							}
						);

					const setArchived = (value: boolean) =>
						update.mutate(
							{ habitId: habit.id, changes: { archived: value } },
							{
								onSuccess: () => {
									toast(
										"success",
										task
											? value
												? "Tarefa cancelada"
												: "Tarefa reaberta"
											: value
												? "Hábito arquivado"
												: "Hábito restaurado",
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
							<GoalHistory habit={habit} />
							{sheet === "pause" ? (
								<PauseSheet
									habits={[habit]}
									onClose={() => setSheet(null)}
									onSaved={exit.leave}
								/>
							) : null}
							{sheet === "repeat" ? (
								<RepeatTaskSheet
									habit={habit}
									onClose={() => setSheet(null)}
									onSaved={exit.leave}
								/>
							) : null}
							<ConfirmDialog
								visible={confirmKind !== null}
								title={
									confirmKind === "end"
										? "Encerrar rotina?"
										: confirmKind === "delete"
											? "Apagar hábito?"
											: confirmKind === "archive"
												? task
													? "Cancelar tarefa?"
													: "Arquivar hábito?"
												: "Desfazer união?"
								}
								body={
									confirmKind === "end"
										? "Hoje será o último dia. A partir de amanhã, as pendências e os atrasos saem da lista. O progresso fica salvo e você pode retomar depois."
										: confirmKind === "delete"
											? `“${habit.name}” e todo o histórico dele saem do mapa e dos dias. Para manter o histórico, não apague este item.`
											: confirmKind === "archive"
												? task
													? `“${habit.name}” sai das pendências a partir de hoje. As conclusões ficam no histórico.`
													: `“${habit.name}” deixa de aparecer nos próximos dias. O histórico continua no mapa.`
												: "As tarefas voltam a aparecer separadas e os índices são recalculados com os registros vigentes. Marcações posteriores continuam preservadas."
								}
								cancelLabel={
									task && confirmKind === "archive"
										? "Manter tarefa"
										: "Cancelar"
								}
								confirmLabel={
									confirmKind === "end"
										? "Encerrar rotina"
										: confirmKind === "delete"
											? "Apagar"
											: confirmKind === "archive"
												? task
													? "Cancelar tarefa"
													: "Arquivar"
												: "Desfazer união"
								}
								onCancel={() => setConfirmKind(null)}
								onConfirm={() => {
									const kind = confirmKind;
									setConfirmKind(null);
									if (kind === "delete") deleteHabit();
									else if (kind === "end")
										savePeriod(
											setRoutineEnd(habit, today, today),
											"Rotina encerrada"
										);
									else if (kind === "archive") setArchived(true);
									else if (kind === "undo_merge") performUndoMerge();
								}}
							/>

							<HabitForm
								initial={habit}
								today={today}
								timeZone={timeZone}
								reschedules={reschedules}
								{...form.fields}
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
												...(values.lifecycle && {
													lifecycle: values.lifecycle,
													expected_lifecycle: values.expected_lifecycle,
												}),
												...(values.schedule && {
													schedule: values.schedule,
													schedule_edit: values.schedule_edit,
												}),
											},
										},
										{
											onSuccess: () => {
												finishHabitSave(values.saveGoal, habit.id, () => {
													toast("success", "Hábito salvo", values.name);
													exit.leave();
												});
											},
											onError: (failure) => {
												setSaveError(failure);
												onError(failure);
											},
										}
									);
								}}
							/>

							{(!archived && status) || canRepeat ? (
								<View className="gap-3 border-t border-night-border pt-6">
									{period ? (
										<Text className="text-base font-semibold text-night-foreground">
											{period}
										</Text>
									) : null}
									{!archived && status && habit.lifecycle?.end_date ? (
										<Text className="text-sm text-night-muted">
											Para prorrogar a rotina, altere o término e salve. Os dias
											de intervalo não contam como faltas.
										</Text>
									) : null}
									{exit.dirty ? (
										<Text className="text-sm text-night-muted">
											Salve suas alterações antes de continuar.
										</Text>
									) : null}
									{!archived && status === "active" ? (
										<Button
											variant="secondary"
											label="Pausar rotina"
											icon="pause"
											disabled={exit.dirty || update.isPending}
											onPress={() => setSheet("pause")}
										/>
									) : null}
									{!archived && (status === "paused" || status === "ended") ? (
										<Button
											variant="secondary"
											label="Retomar rotina"
											icon="play"
											disabled={exit.dirty || update.isPending}
											onPress={() =>
												savePeriod(
													resumeRoutine(habit, today),
													"Rotina retomada"
												)
											}
										/>
									) : null}
									{!archived &&
									(status === "active" || status === "paused") &&
									habit.lifecycle?.end_date !== today ? (
										<Button
											variant="careful"
											label="Encerrar rotina"
											disabled={exit.dirty || update.isPending}
											onPress={() => setConfirmKind("end")}
										/>
									) : null}
									{canRepeat ? (
										<Button
											variant="secondary"
											label="Fazer novamente"
											icon="repeat"
											disabled={exit.dirty || update.isPending}
											onPress={() => setSheet("repeat")}
										/>
									) : null}
								</View>
							) : null}
							{organization ? (
								<View className="gap-3 border-t border-night-border pt-6">
									<View className="flex-row flex-wrap items-center justify-between gap-1">
										<Text className="text-sm font-semibold text-night-foreground">
											Classificação
										</Text>
										<Text className="text-xs text-night-muted">
											{merge ? "Tarefa unida" : menu.description}
										</Text>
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
												{menu.actions.map(({ value, label }) => (
													<Button
														key={value ?? "auto"}
														variant={
															value === null || value === classification
																? "ghost"
																: "secondary"
														}
														label={label}
														disabled={offline || updateClassification.isPending}
														pending={
															updateClassification.isPending &&
															updateClassification.variables?.classification ===
																value
														}
														onPress={() => classify(value)}
													/>
												))}
											</View>
										</>
									)}
									<FieldError>{orgError}</FieldError>
								</View>
							) : null}

							<View className="gap-3 border-t border-night-border pt-6">
								<Text className="text-sm text-night-muted">
									{task
										? archived
											? `${habit.lifecycle?.cancelled ? "Cancelada." : "Arquivada."} Reabrir recupera a mesma tarefa com a data original.${canRepeat ? " Para outra data, escolha Fazer novamente." : ""}`
											: "Cancelar a tarefa preserva o histórico e remove os próximos lembretes."
										: archived
											? "Arquivado: não aparece nos dias a partir do arquivamento. Restaurar o traz de volta."
											: "Arquivar tira o hábito dos próximos dias e mantém o histórico."}
								</Text>
								{archived ? (
									<>
										<Button
											variant="secondary"
											icon="archive-arrow-up-outline"
											label={task ? "Reabrir tarefa" : "Reativar rotina"}
											disabled={
												exit.dirty || update.isPending || remove.isPending
											}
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
										label={task ? "Cancelar tarefa" : "Arquivar"}
										disabled={exit.dirty || update.isPending}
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
