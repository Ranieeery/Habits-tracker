import { ApiClientError } from "@habits/api-client";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import {
	type CalendarDate,
	type Habit,
	isSupportedSchedule,
} from "@habits/contracts";
import {
	formatDayMonthYear,
	habitClassification,
	isDeadlineSettled,
} from "@habits/core";
import { nightColors } from "@habits/design-tokens";
import { useEffect, useMemo, useRef, useState } from "react";
import {
	AccessibilityInfo,
	ScrollView,
	Text,
	useWindowDimensions,
	View,
} from "react-native";
import { DataError, errorMessage, isUnauthorized } from "@/data/errors.ts";
import {
	useAllHabits,
	useConfirmTaskMerge,
	useDeadlineFirsts,
	useDesktopOrganization,
	useNewId,
	usePreviewTaskMerge,
	useSyncStatus,
} from "@/data/hooks.ts";
import { useToday } from "@/data/today.ts";
import { BottomSheet } from "@/ui/bottom-sheet.tsx";
import { Button } from "@/ui/button.tsx";
import { PressableScale } from "@/ui/pressable-scale.tsx";
import { QueryState } from "@/ui/states.tsx";
import { useToast } from "@/ui/toast.tsx";

function isPastOnce(habit: Habit, today: CalendarDate): boolean {
	return (
		isSupportedSchedule(habit.schedule) &&
		habit.schedule.type === "once" &&
		habit.schedule.date < today
	);
}

function taskDateLabel(habit: Habit): string {
	const { schedule, start_date } = habit;
	if (isSupportedSchedule(schedule)) {
		if (schedule.type === "once") return formatDayMonthYear(schedule.date);
		if (schedule.type === "deadline") {
			return `Até ${formatDayMonthYear(schedule.due_date)}`;
		}
	}
	return `Início em ${formatDayMonthYear(start_date)}`;
}

function taskStateLabel(
	habit: Habit,
	today: CalendarDate,
	firstDone: CalendarDate | undefined
): string {
	if (habit.archived_at !== null) return "Arquivada";
	if (isPastOnce(habit, today) || isDeadlineSettled(habit, firstDone, today)) {
		return "Passada";
	}
	return "Ativa";
}

function mergeErrorText(error: unknown, isStale: boolean): string {
	if (isStale) {
		return "Os dados mudaram depois da prévia. Recalcule a prévia para continuar.";
	}
	const details =
		error instanceof DataError
			? error.details
			: error instanceof ApiClientError
				? error.details
				: undefined;
	const reason = (details as { reason?: unknown } | undefined)?.reason;
	if (
		reason === "unmatched_completion_after_effective" ||
		(error instanceof Error && error.message.includes("effective date"))
	) {
		return "Outra tarefa selecionada tem marcação hoje ou no futuro que a principal não tem. Escolha a tarefa com essa marcação como principal.";
	}
	if (error instanceof DataError && error.code === "sync_failed_blocking") {
		return error.message;
	}
	if (error instanceof DataError && error.kind === "offline") {
		return "Sem conexão com o servidor. Suas escolhas foram mantidas; tente novamente quando estiver online.";
	}
	if (error instanceof DataError && error.kind === "conflict") {
		return error.message || errorMessage(error);
	}
	return errorMessage(error);
}

/**
 * Single-BottomSheet task merge wizard:
 * Step 1: Select >= 2 eligible tasks (never auto-merged by name) and choose the primary task.
 * Step 2: Review server-computed merge preview (totals, partial coverage, added dates, changed days).
 * Step 3: Explicitly confirm the idempotent merge (`mergeId` stable per selection).
 */
export function TaskMergeSheet({
	visible,
	onClose,
}: {
	visible: boolean;
	onClose: () => void;
}) {
	const { height } = useWindowDimensions();
	const toast = useToast();
	const newId = useNewId();
	const today = useToday();
	const allHabitsQuery = useAllHabits();
	const orgQuery = useDesktopOrganization();
	const firstsQuery = useDeadlineFirsts();
	const syncStatus = useSyncStatus();
	const preview = usePreviewTaskMerge();
	const confirm = useConfirmTaskMerge();

	const [selectedIds, setSelectedIds] = useState<string[]>([]);
	const [primaryId, setPrimaryId] = useState<string | undefined>();
	const [mergeId, setMergeId] = useState<string>(newId);
	const [expandedDays, setExpandedDays] = useState(false);
	const [expandedAdded, setExpandedAdded] = useState(false);
	const titleRef = useRef<View>(null);
	const prevVisible = useRef(false);

	useEffect(() => {
		if (visible && !prevVisible.current) {
			setSelectedIds([]);
			setPrimaryId(undefined);
			setMergeId(newId());
			setExpandedDays(false);
			setExpandedAdded(false);
			preview.reset();
			confirm.reset();
		}
		prevVisible.current = visible;
	}, [visible, newId, preview, confirm]);

	const busy = preview.isPending || confirm.isPending;
	const offline = syncStatus.state === "offline";
	const organization = orgQuery.data;
	const firsts = firstsQuery.data ?? {};

	const { eligible, blocked } = useMemo(() => {
		const list = allHabitsQuery.data ?? [];
		const mergeParticipants = new Set(
			(organization?.merges ?? []).flatMap((m) => [m.primaryId, ...m.sourceIds])
		);
		const eligibleTasks: Habit[] = [];
		const blockedTasks: Habit[] = [];
		for (const habit of list) {
			if (mergeParticipants.has(habit.id)) {
				blockedTasks.push(habit);
			} else if (
				organization &&
				habitClassification(habit, organization) === "task"
			) {
				eligibleTasks.push(habit);
			}
		}
		return { eligible: eligibleTasks, blocked: blockedTasks };
	}, [allHabitsQuery.data, organization]);

	const chosen = useMemo(
		() => eligible.filter((h) => selectedIds.includes(h.id)),
		[eligible, selectedIds]
	);
	const primary = chosen.find((h) => h.id === primaryId);
	const review = preview.data;
	const error = confirm.error ?? preview.error;
	const stale =
		review !== undefined &&
		confirm.error !== null &&
		((confirm.error instanceof DataError && confirm.error.kind === "conflict") ||
			(confirm.error instanceof ApiClientError && confirm.error.status === 409));

	const toggleTask = (id: string) => {
		if (busy) return;
		preview.reset();
		confirm.reset();
		setMergeId(newId());
		setSelectedIds((current) => {
			const exists = current.includes(id);
			const next = exists
				? current.filter((item) => item !== id)
				: [...current, id];
			if (exists && primaryId === id) {
				setPrimaryId(undefined);
			}
			return next;
		});
	};

	const selectPrimary = (id: string) => {
		if (busy) return;
		preview.reset();
		confirm.reset();
		setMergeId(newId());
		setPrimaryId(id);
	};

	const runPreview = () => {
		if (!primary || chosen.length < 2 || busy) return;
		confirm.reset();
		preview.mutate({
			primaryId: primary.id,
			sourceIds: chosen
				.filter((h) => h.id !== primary.id)
				.map((h) => h.id),
		});
	};

	const runConfirm = () => {
		if (!review || busy || stale) return;
		confirm.mutate(
			{ ...review, id: mergeId },
			{
				onSuccess: () => {
					toast("success", "Tarefas unidas");
					onClose();
				},
			}
		);
	};

	const partialCoverage =
		review !== undefined &&
		Number(review.startDate.slice(0, 4)) < review.impact.fromYear;

	return (
		<BottomSheet
			visible={visible}
			title={review ? "Revisar união" : "Unir tarefas"}
			titleRef={titleRef}
			onClose={() => {
				if (!busy) onClose();
			}}
			onShow={() => {
				if (titleRef.current) {
					AccessibilityInfo.sendAccessibilityEvent(titleRef.current, "focus");
				}
			}}
		>
			<Text className="text-sm text-night-muted">
				{review
					? "Confira como o histórico ficará antes de confirmar."
					: "Selecione pelo menos duas tarefas e escolha qual ficará na lista."}
			</Text>

			<ScrollView
				style={{ maxHeight: height * 0.65, flexShrink: 1 }}
				keyboardShouldPersistTaps="handled"
			>
				{review ? (
					<View className="gap-4 pb-2">
						<View className="gap-2 rounded-xl border border-night-border bg-night-bg p-3">
							<View className="flex-row items-start justify-between gap-3">
								<Text className="text-sm text-night-muted">
									Tarefa principal
								</Text>
								<View className="flex-1 items-end">
									<Text className="text-right text-sm font-semibold text-night-foreground">
										{primary?.name}
									</Text>
									{primary ? (
										<Text className="text-xs text-night-muted">
											{taskDateLabel(primary)}
										</Text>
									) : null}
								</View>
							</View>
							<View className="flex-row items-center justify-between gap-3 border-t border-night-border pt-2">
								<Text className="text-sm text-night-muted">Data efetiva</Text>
								<Text
									style={{ fontVariant: ["tabular-nums"] }}
									className="text-sm font-medium text-night-foreground"
								>
									{formatDayMonthYear(review.effectiveDate)}
								</Text>
							</View>
							<View className="flex-row items-center justify-between gap-3 border-t border-night-border pt-2">
								<Text className="text-sm text-night-muted">
									Período coberto
								</Text>
								<Text
									style={{ fontVariant: ["tabular-nums"] }}
									className="text-sm font-medium text-night-foreground"
								>
									{review.impact.fromYear} – {review.impact.throughYear}
								</Text>
							</View>
							<View className="flex-row items-center justify-between gap-3 border-t border-night-border pt-2">
								<Text className="text-sm text-night-muted">
									Novos dias concluídos na principal
								</Text>
								<Text
									style={{ fontVariant: ["tabular-nums"] }}
									className="text-sm font-medium text-night-foreground"
								>
									{review.historicalAddedDates.length}
								</Text>
							</View>
						</View>

						{partialCoverage ? (
							<View
								accessibilityRole="alert"
								className="flex-row items-start gap-2 rounded-xl border border-night-warning/60 bg-night-warning-surface p-3"
							>
								<MaterialCommunityIcons
									name="alert-outline"
									size={20}
									color={nightColors.warning.DEFAULT}
								/>
								<Text className="flex-1 text-sm text-night-warning">
									Há histórico anterior a {review.impact.fromYear}. A prévia
									cobre apenas os últimos{" "}
									{review.impact.throughYear - review.impact.fromYear + 1} anos
									civis (limite de 25 anos).
								</Text>
							</View>
						) : null}

						<View className="gap-2 rounded-xl border border-night-border bg-night-bg p-3">
							<Text className="text-sm font-semibold text-night-foreground">
								Totais das tarefas selecionadas ({review.impact.fromYear} até{" "}
								{formatDayMonthYear(review.effectiveDate)})
							</Text>
							<View className="flex-row justify-between border-t border-night-border pt-2">
								<Text className="text-sm text-night-muted">Antes</Text>
								<Text
									style={{ fontVariant: ["tabular-nums"] }}
									className="text-sm text-night-foreground"
								>
									{review.impact.before.completed} concluídas de{" "}
									{review.impact.before.possible} previstas
								</Text>
							</View>
							<View className="flex-row justify-between border-t border-night-border pt-2">
								<Text className="text-sm font-semibold text-night-foreground">
									Depois
								</Text>
								<Text
									style={{ fontVariant: ["tabular-nums"] }}
									className="text-sm font-semibold text-night-foreground"
								>
									{review.impact.after.completed} concluídas de{" "}
									{review.impact.after.possible} previstas
								</Text>
							</View>
						</View>

						{review.historicalAddedDates.length > 0 ? (
							<View className="rounded-xl border border-night-border bg-night-bg">
								<PressableScale
									accessibilityRole="button"
									accessibilityState={{ expanded: expandedAdded }}
									onPress={() => setExpandedAdded((v) => !v)}
									className="min-h-touch flex-row items-center justify-between px-3 py-2 active:bg-night-surface-raised"
								>
									<Text className="text-sm font-medium text-night-foreground">
										Datas adicionadas ({review.historicalAddedDates.length})
									</Text>
									<MaterialCommunityIcons
										name={expandedAdded ? "chevron-up" : "chevron-down"}
										size={20}
										color={nightColors.muted}
									/>
								</PressableScale>
								{expandedAdded ? (
									<View className="flex-row flex-wrap gap-2 border-t border-night-border p-3">
										{review.historicalAddedDates.map((date) => (
											<Text
												key={date}
												style={{ fontVariant: ["tabular-nums"] }}
												className="rounded border border-night-border px-2 py-1 text-xs text-night-muted"
											>
												{formatDayMonthYear(date)}
											</Text>
										))}
									</View>
								) : null}
							</View>
						) : null}

						{review.impact.changedDays && review.impact.changedDays.length > 0 ? (
							<View className="rounded-xl border border-night-border bg-night-bg">
								<PressableScale
									accessibilityRole="button"
									accessibilityState={{ expanded: expandedDays }}
									onPress={() => setExpandedDays((v) => !v)}
									className="min-h-touch flex-row items-center justify-between px-3 py-2 active:bg-night-surface-raised"
								>
									<Text className="text-sm font-medium text-night-foreground">
										Dias com mudança na contagem (
										{review.impact.changedDays.length})
									</Text>
									<MaterialCommunityIcons
										name={expandedDays ? "chevron-up" : "chevron-down"}
										size={20}
										color={nightColors.muted}
									/>
								</PressableScale>
								{expandedDays ? (
									<View className="gap-1 border-t border-night-border p-3">
										{review.impact.changedDays.map((day) => (
											<View
												key={day.date}
												className="flex-row items-center justify-between py-1"
											>
												<Text
													style={{ fontVariant: ["tabular-nums"] }}
													className="text-xs text-night-muted"
												>
													{formatDayMonthYear(day.date)}
												</Text>
												<Text
													style={{ fontVariant: ["tabular-nums"] }}
													className="text-xs text-night-foreground"
												>
													{day.beforeCompleted} de {day.beforePossible} →{" "}
													{day.afterCompleted} de {day.afterPossible}
												</Text>
											</View>
										))}
									</View>
								) : null}
							</View>
						) : null}

						<Text className="text-sm text-night-muted">
							Até a véspera da data efetiva, cada dia conta uma vez e basta uma
							marcação. A partir da data efetiva, vale a programação da
							principal e as demais saem da lista. Você pode desfazer depois em ⋮
							→ Desfazer união no menu da tarefa principal.
						</Text>
					</View>
				) : (
					<QueryState
						query={allHabitsQuery}
						loadingLabel="Carregando tarefas…"
					>
						{() => (
							<View className="gap-4 pb-2">
								{offline ? (
									<View
										accessibilityRole="alert"
										className="rounded-xl border border-night-border bg-night-bg p-3"
									>
										<Text className="text-sm text-night-muted">
											Sem conexão. Conecte-se à internet para calcular a prévia
											e unir tarefas.
										</Text>
									</View>
								) : null}

								<View className="gap-2">
									<Text className="text-sm font-semibold text-night-foreground">
										Tarefas disponíveis
									</Text>
									{eligible.length < 2 ? (
										<Text className="text-sm text-night-muted">
											Classifique pelo menos dois itens como Tarefa (fora de
											outras uniões) para poder uni-los.
										</Text>
									) : (
										<View className="overflow-hidden rounded-xl border border-night-border bg-night-bg">
											{eligible.map((habit, index) => {
												const selected = selectedIds.includes(habit.id);
												const dateText = taskDateLabel(habit);
												const stateText = taskStateLabel(
													habit,
													today,
													firsts[habit.id]
												);
												return (
													<PressableScale
														key={habit.id}
														accessibilityRole="checkbox"
														accessibilityLabel={`${habit.name}, ${dateText}, ${stateText}`}
														accessibilityState={{
															checked: selected,
															disabled: busy,
														}}
														disabled={busy}
														onPress={() => toggleTask(habit.id)}
														className={`min-h-touch flex-row items-center justify-between gap-3 px-3 py-2.5 ${index > 0 ? "border-t border-night-border" : ""} ${selected ? "bg-night-accent/15" : "active:bg-night-surface-raised"}`}
													>
														<View className="flex-1 gap-0.5">
															<Text
																className={`text-base font-medium ${selected ? "text-night-accent-text" : "text-night-foreground"}`}
															>
																{habit.name}
															</Text>
															<View className="flex-row flex-wrap items-center gap-2">
																<Text className="text-xs text-night-muted">
																	{dateText}
																</Text>
																<Text className="rounded border border-night-border px-1.5 py-0.5 text-xs text-night-muted">
																	{stateText}
																</Text>
															</View>
														</View>
														<MaterialCommunityIcons
															name={
																selected
																	? "checkbox-marked"
																	: "checkbox-blank-outline"
															}
															size={22}
															color={
																selected
																	? nightColors.accent.text
																	: nightColors.muted
															}
														/>
													</PressableScale>
												);
											})}
										</View>
									)}
								</View>

								{chosen.length >= 2 ? (
									<View className="gap-2">
										<Text className="text-sm font-semibold text-night-foreground">
											Tarefa principal
										</Text>
										<View
											accessibilityRole="radiogroup"
											className="overflow-hidden rounded-xl border border-night-border bg-night-bg"
										>
											{chosen.map((habit, index) => {
												const selected = primaryId === habit.id;
												const dateText = taskDateLabel(habit);
												const stateText = taskStateLabel(
													habit,
													today,
													firsts[habit.id]
												);
												return (
													<PressableScale
														key={habit.id}
														accessibilityRole="radio"
														accessibilityLabel={`${habit.name}, ${dateText}, ${stateText}`}
														accessibilityState={{ selected, disabled: busy }}
														disabled={busy}
														onPress={() => selectPrimary(habit.id)}
														className={`min-h-touch flex-row items-center justify-between gap-3 px-3 py-2.5 ${index > 0 ? "border-t border-night-border" : ""} ${selected ? "bg-night-accent/15" : "active:bg-night-surface-raised"}`}
													>
														<View className="flex-1 gap-0.5">
															<Text
																className={`text-base font-medium ${selected ? "text-night-accent-text" : "text-night-foreground"}`}
															>
																{habit.name}
															</Text>
															<View className="flex-row flex-wrap items-center gap-2">
																<Text className="text-xs text-night-muted">
																	{dateText}
																</Text>
																<Text className="rounded border border-night-border px-1.5 py-0.5 text-xs text-night-muted">
																	{stateText}
																</Text>
															</View>
														</View>
														<MaterialCommunityIcons
															name={
																selected
																	? "radiobox-marked"
																	: "radiobox-blank"
															}
															size={22}
															color={
																selected
																	? nightColors.accent.text
																	: nightColors.muted
															}
														/>
													</PressableScale>
												);
											})}
										</View>
									</View>
								) : null}

								{blocked.length > 0 ? (
									<View className="gap-2">
										<Text className="text-xs font-semibold text-night-muted">
											Indisponíveis para nova união
										</Text>
										<View className="overflow-hidden rounded-xl border border-night-border bg-night-bg/60">
											{blocked.map((habit, index) => (
												<View
													key={habit.id}
													accessible
													accessibilityLabel={`${habit.name}, ${taskDateLabel(habit)}, Já faz parte de uma união`}
													className={`gap-0.5 px-3 py-2.5 opacity-60 ${index > 0 ? "border-t border-night-border" : ""}`}
												>
													<Text className="text-sm font-medium text-night-muted">
														{habit.name}
													</Text>
													<Text className="text-xs text-night-subtle">
														{taskDateLabel(habit)} — Já faz parte de uma união
													</Text>
												</View>
											))}
										</View>
									</View>
								) : null}
							</View>
						)}
					</QueryState>
				)}
			</ScrollView>

			{error && !isUnauthorized(error) ? (
				<View
					accessibilityRole="alert"
					className="rounded-xl border border-night-danger bg-night-danger-surface p-3"
				>
					<Text className="text-sm text-night-danger">
						{mergeErrorText(error, stale)}
					</Text>
				</View>
			) : null}

			<View className="gap-2">
				{review ? (
					stale ? (
						<Button
							label="Recalcular prévia"
							pending={preview.isPending}
							disabled={busy || offline}
							onPress={runPreview}
						/>
					) : (
						<Button
							icon="source-merge"
							label={confirm.isPending ? "Unindo tarefas…" : "Confirmar união"}
							pending={confirm.isPending}
							disabled={busy}
							onPress={runConfirm}
						/>
					)
				) : (
					<Button
						label={
							preview.isPending ? "Calculando prévia…" : "Prévia da união"
						}
						pending={preview.isPending}
						disabled={busy || offline || !primary || chosen.length < 2}
						onPress={runPreview}
					/>
				)}
				<Button
					variant="ghost"
					label={review ? "Voltar" : "Cancelar"}
					disabled={busy}
					onPress={() => {
						if (review) {
							preview.reset();
							confirm.reset();
						} else {
							onClose();
						}
					}}
				/>
			</View>
		</BottomSheet>
	);
}
