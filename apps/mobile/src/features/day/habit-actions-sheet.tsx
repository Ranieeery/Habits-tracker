import { finishHabitSave } from "@habits/core";
import { useHabitFooter } from "@/features/habits/habit-form-controls.tsx";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { EXCEPTION_REASON_MAX_LENGTH } from "@habits/contracts";
import type {
	CalendarDate,
	DesktopHabitClassification,
	Habit,
} from "@habits/contracts";
import {
	ARCHIVE_NOTICE,
	ARCHIVED_BADGE,
	ARCHIVED_TOAST,
	DISCARD_CHANGES,
	type HabitActionId,
	habitActions,
	classificationMenuState,
	habitClassification,
	RESCHEDULE_UNDONE_TOAST,
	type RescheduleAvailability,
	rescheduledToast,
	UNARCHIVED_TOAST,
} from "@habits/core";
import { useRouter } from "expo-router";
import { type ReactNode, useEffect, useRef, useState } from "react";
import {
	AccessibilityInfo,
	ScrollView,
	Text,
	useWindowDimensions,
	View,
} from "react-native";
import { DataError, errorMessage, isUnauthorized } from "@/data/errors.ts";
import {
	useDesktopOrganization,
	useNewId,
	useRescheduleHabit,
	useScheduleOptions,
	useDayGoals,
	useSetException,
	useSyncStatus,
	useUndoReschedule,
	useUndoTaskMerge,
	useUpdateClassification,
	useUpdateHabit,
} from "@/data/hooks.ts";
import { useToday, useUserTimeZone } from "@/data/today.ts";
import {
	type HabitConfirmRequest,
	HabitForm,
	type HabitFormValues,
} from "@/features/habits/habit-form.tsx";
import { useDiscardGuard } from "@/features/habits/use-discard-guard.ts";
import { usePalette } from "@/ui/theme.tsx";
import { BottomSheet } from "@/ui/bottom-sheet.tsx";
import { formatShortDate } from "@/lib/format.ts";
import { Button, type IconName } from "@/ui/button.tsx";
import { ConfirmDialog } from "@/ui/confirm-dialog.tsx";
import { PressableScale } from "@/ui/pressable-scale.tsx";
import { TextField, FieldError } from "@/ui/text-field.tsx";
import { useToast } from "@/ui/toast.tsx";
import { type OccurrenceTarget, RescheduleForm } from "./reschedule-form.tsx";

const ICONS: Record<HabitActionId, IconName> = {
	edit: "pencil-outline",
	excused: "calendar-remove-outline",
	missed: "calendar-alert",
	reschedule: "calendar-arrow-right",
	description: "text-box-outline",
	archive: "archive-outline",
	unarchive: "archive-arrow-up-outline",
};

/**
 * The habit actions menu of a day's rows (2.15.0), as one bottom sheet per
 * list, opened from a row's "more options" button or a long press. Its items
 * come from core's declarative `habitActions` (labels and order in one
 * place), followed by online-only desktop classification / undo-merge actions.
 * "Editar hábito" swaps the sheet's content for the habits form (the same
 * Modal: never two stacked), saved through the outbox (offline too) without
 * leaving the day; a failure keeps what was typed.
 */

/** What a row adds for "Adiar" (2.16.0). */
export interface RescheduleContext {
	directAction?: "excused" | "reschedule";
	exceptionDate?: CalendarDate | null;
	availability: RescheduleAvailability;
	occurrence: OccurrenceTarget;
	/** "Arquivar"/"Desarquivar" too (false on the preview days). */
	archive?: boolean;
}
export function HabitActionsSheet({
	habit,
	context,
	open,
	origin,
	onClose,
}: {
	/** The last habit opened: it stays while the sheet slides out. */
	habit: Habit | null;
	context: RescheduleContext | null;
	open: boolean;
	/** The element to give the focus back to (the row's "more options"). */
	origin: View | null;
	onClose: () => void;
}) {
	const palette = usePalette();
	const router = useRouter();
	const toast = useToast();
	const update = useUpdateHabit();
	const postpone = useRescheduleHabit();
	const exception = useSetException();
	const [reason, setReason] = useState("");
	const undoPostpone = useUndoReschedule();
	const orgQuery = useDesktopOrganization();
	const updateClassification = useUpdateClassification();
	const undoMerge = useUndoTaskMerge();
	const syncStatus = useSyncStatus();
	const newId = useNewId();
	const { reschedules } = useScheduleOptions();
	const today = useToday();
	const timeZone = useUserTimeZone();
	const { height } = useWindowDimensions();
	const [currentMode, setMode] = useState<
		"actions" | "edit" | "reschedule" | "missed" | "excused"
	>("actions");
	const mode = context?.directAction ?? currentMode;
	const editing = mode === "edit";
	const [error, setError] = useState<string>();
	const [saveError, setSaveError] = useState<unknown>();
	const [formConfirm, setFormConfirm] = useState<HabitConfirmRequest | null>(
		null
	);
	const [undoConfirm, setUndoConfirm] = useState(false);
	const titleRef = useRef<View>(null);
	const form = useHabitFooter(update.isPending, true);
	const editScrollRef = useRef<ScrollView>(null);

	const wasOpen = useRef(false);
	useEffect(() => {
		if (open) {
			wasOpen.current = true;
			return;
		}
		if (!wasOpen.current) return;
		wasOpen.current = false;
		// After the slide-out, so TalkBack lands on the button again.
		const timer = setTimeout(() => {
			if (origin) AccessibilityInfo.sendAccessibilityEvent(origin, "focus");
		}, 350);
		return () => clearTimeout(timer);
	}, [open, origin]);

	const busy =
		update.isPending ||
		postpone.isPending ||
		exception.isPending ||
		updateClassification.isPending ||
		undoMerge.isPending;

	const close = () => {
		if (busy) return;
		setMode("actions");
		setError(undefined);
		setSaveError(undefined);
		setFormConfirm(null);
		setUndoConfirm(false);
		onClose();
	};
	const guard = useDiscardGuard();
	// Ask before discarding a habit draft or a typed justification.
	const requestClose = () => {
		if (busy) return;
		if (undoConfirm) {
			setUndoConfirm(false);
			return;
		}
		if (formConfirm) {
			setFormConfirm(null);
			return;
		}
		if (editing || mode === "missed") guard.request(close);
		else close();
	};

	const reschedule = (
		target: Habit,
		occurrence: OccurrenceTarget,
		to: CalendarDate
	) => {
		setError(undefined);
		const id = newId();
		postpone.mutate(
			{
				habitId: target.id,
				request: {
					id,
					original_date: occurrence.original,
					from_date: occurrence.effective,
					to_date: to,
					sequence: occurrence.count + 1,
				},
			},
			{
				onSuccess: () => {
					setMode("actions");
					onClose();
					toast("info", rescheduledToast(to, today), target.name, {
						action: {
							label: "Desfazer",
							onPress: () =>
								undoPostpone.mutate(
									{ habitId: target.id, rescheduleId: id },
									{
										onSuccess: () =>
											toast("info", RESCHEDULE_UNDONE_TOAST, target.name),
										onError: (failure) => {
											if (!isUnauthorized(failure)) {
												toast(
													"error",
													"Não foi possível desfazer o adiamento",
													errorMessage(failure)
												);
											}
										},
									}
								),
						},
					});
				},
				onError: (failure) => {
					if (!isUnauthorized(failure)) {
						// The repository's message is core's reason (pt-BR).
						setError(failure.message || errorMessage(failure));
					}
				},
			}
		);
	};

	const setArchived = (target: Habit, archived: boolean, undo = false) =>
		update.mutate(
			{ habitId: target.id, changes: { archived } },
			{
				onSuccess: () => {
					if (!archived) {
						toast(
							"info",
							undo
								? "Alteração desfeita"
								: habitClassification(target) === "task"
									? "Tarefa reaberta"
									: UNARCHIVED_TOAST,
							target.name
						);
						return;
					}
					toast(
						"info",
						habitClassification(target) === "task"
							? "Tarefa cancelada"
							: ARCHIVED_TOAST,
						habitClassification(target) === "task"
							? `${target.name}. As conclusões foram preservadas.`
							: `${target.name}. ${ARCHIVE_NOTICE}`,
						{
							action: {
								label: "Desfazer",
								onPress: () => setArchived(target, false, true),
							},
						}
					);
				},
				onError: (failure) => {
					if (!isUnauthorized(failure)) {
						toast(
							"error",
							habitClassification(target) === "task"
								? archived
									? "Não foi possível cancelar a tarefa"
									: "Não foi possível reabrir a tarefa"
								: archived
									? "Não foi possível arquivar o hábito"
									: "Não foi possível desarquivar o hábito",
							errorMessage(failure)
						);
					}
				},
			}
		);

	const recordException = (
		target: Habit,
		date: CalendarDate,
		kind: "excused" | "missed"
	) => {
		setError(undefined);
		const row = {
			date,
			kind,
			...(kind === "missed" && reason.trim() && { reason: reason.trim() }),
		};
		exception.mutate(
			{ habitId: target.id, change: { date, exception: row, expected: null } },
			{
				onSuccess: () => {
					guard.onDirtyChange(false);
					setReason("");
					setMode("actions");
					onClose();
					toast(
						"info",
						kind === "excused" ? "Ocorrência dispensada" : "Falta registrada",
						target.name + " · " + formatShortDate(date),
						{
							action: {
								label: "Desfazer",
								onPress: () =>
									exception.mutate(
										{
											habitId: target.id,
											change: { date, expected: row, exception: null },
										},
										{
											onSuccess: () =>
												toast("info", "Alteração desfeita", target.name),
											onError: (failure) => {
												if (!isUnauthorized(failure))
													toast(
														"error",
														"Não foi possível desfazer",
														errorMessage(failure)
													);
											},
										}
									),
							},
						}
					);
				},
				onError: (failure) => {
					if (!isUnauthorized(failure))
						setError(failure.message || errorMessage(failure));
				},
			}
		);
	};
	const run = (target: Habit, action: HabitActionId) => {
		switch (action) {
			case "excused":
			case "missed":
				setReason("");
				guard.onDirtyChange(false);
				setError(undefined);
				setMode(action);
				return;
			case "edit":
				setError(undefined);
				setSaveError(undefined);
				setFormConfirm(null);
				setMode("edit");
				return;
			case "reschedule":
				setError(undefined);
				setMode("reschedule");
				return;
			case "description":
				close();
				router.push(`/habit/about/${target.id}`);
				return;
			case "archive":
			case "unarchive":
				close();
				setArchived(target, action === "archive");
				return;
		}
	};

	const save = (target: Habit, values: HabitFormValues) => {
		setError(undefined);
		setSaveError(undefined);
		update.mutate(
			{
				habitId: target.id,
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
					finishHabitSave(values.saveGoal, target.id, () => {
						setFormConfirm(null);
						setMode("actions");
						onClose();
						toast("success", "Hábito salvo", values.name);
					});
				},
				onError: (failure) => {
					setFormConfirm(null);
					setSaveError(failure);
					if (!isUnauthorized(failure)) {
						setError(
							`Não foi possível salvar o hábito. ${errorMessage(failure)}`
						);
					}
				},
			}
		);
	};

	const classify = (
		target: Habit,
		value: DesktopHabitClassification | null
	) => {
		setError(undefined);
		updateClassification.mutate(
			{ habitId: target.id, classification: value },
			{
				onSuccess: () => {
					setMode("actions");
					onClose();
					toast("success", "Classificação atualizada", target.name);
				},
				onError: (failure) => {
					if (!isUnauthorized(failure)) {
						setError(
							failure instanceof DataError && failure.kind === "offline"
								? "Conecte-se à internet para alterar a classificação."
								: errorMessage(failure)
						);
					}
				},
			}
		);
	};

	const target = habit;
	const selectedDate = context?.exceptionDate;
	const exceptionGoals = useDayGoals(
		selectedDate ?? today,
		open &&
			selectedDate &&
			context &&
			target &&
			(mode === "excused" || mode === "missed")
			? [
					{
						id: target.id,
						origin:
							reschedules.byHabit.get(target.id)?.byEffective.get(selectedDate)
								?.original ?? context.occurrence.original,
					},
				]
			: []
	);
	const exceptionGoal = target ? exceptionGoals.data?.[target.id] : undefined;
	const organization = orgQuery.data;
	const offline = syncStatus.state === "offline";
	const classification =
		target && organization ? habitClassification(target, organization) : null;
	const merge =
		target && organization
			? organization.merges.find(
					(m) => m.primaryId === target.id || m.sourceIds.includes(target.id)
				)
			: undefined;
	const explicitClassification =
		target && organization
			? organization.classifications[target.id]
			: undefined;
	const menu = classificationMenuState(classification, explicitClassification);

	const performUndoMerge = () => {
		if (!target || !merge || !organization) return;
		setUndoConfirm(false);
		setError(undefined);
		undoMerge.mutate(
			{ mergeId: merge.id, version: organization.version },
			{
				onSuccess: () => {
					setMode("actions");
					onClose();
					toast("success", "União desfeita", target.name);
				},
				onError: (failure) => {
					if (!isUnauthorized(failure)) {
						setError(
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
		<BottomSheet
			visible={open}
			title={
				mode === "edit"
					? form.title
					: mode === "reschedule"
						? `Adiar ${target?.name ?? ""}`
						: (target?.name ?? "")
			}
			titleRef={titleRef}
			onClose={requestClose}
			overlay={
				(editing || mode === "missed") && guard.asking ? (
					<ConfirmDialog
						inline
						visible
						title={DISCARD_CHANGES.title}
						body={DISCARD_CHANGES.body}
						cancelLabel={DISCARD_CHANGES.keep}
						confirmLabel={DISCARD_CHANGES.discard}
						onCancel={guard.keep}
						onConfirm={guard.discard}
					/>
				) : editing && formConfirm ? (
					<ConfirmDialog
						inline
						visible
						title={formConfirm.title}
						body={formConfirm.body}
						cancelLabel={formConfirm.cancelLabel}
						confirmLabel={formConfirm.confirmLabel}
						onCancel={() => setFormConfirm(null)}
						onConfirm={formConfirm.onConfirm}
					/>
				) : undoConfirm ? (
					<ConfirmDialog
						inline
						visible
						title="Desfazer união?"
						body="As tarefas voltam a aparecer separadas e os índices são recalculados com os registros vigentes. Marcações posteriores continuam preservadas."
						cancelLabel="Cancelar"
						confirmLabel="Desfazer união"
						onCancel={() => setUndoConfirm(false)}
						onConfirm={performUndoMerge}
					/>
				) : null
			}
			onShow={() => {
				if (titleRef.current) {
					AccessibilityInfo.sendAccessibilityEvent(titleRef.current, "focus");
				}
			}}
		>
			{target && selectedDate && (mode === "excused" || mode === "missed") ? (
				<ScrollView
					style={{ maxHeight: height * 0.65, flexShrink: 1 }}
					keyboardShouldPersistTaps="handled"
				>
					<View className="gap-4">
						<Text selectable className="text-base text-night-foreground">
							{formatShortDate(selectedDate)} ·{" "}
							{mode === "excused"
								? "A ocorrência fica fora da taxa de conclusão."
								: "A falta continua contando na taxa de conclusão."}
						</Text>
						{exceptionGoals.isError ? (
							<Text className="text-sm text-night-danger">
								Não foi possível conferir o saldo. Tente novamente.
							</Text>
						) : exceptionGoal?.progress.total ? (
							<Text className="text-base text-night-warning">
								{exceptionGoal.label}.{" "}
								{exceptionGoal.progress.completedOn
									? "Corrija o saldo para abaixo da meta antes de continuar."
									: "O valor registrado ficará guardado."}
							</Text>
						) : null}
						{mode === "missed" ? (
							<TextField
								label="Justificativa (opcional)"
								value={reason}
								onChangeText={(text) => {
									setReason(text);
									guard.onDirtyChange(!!text.trim());
								}}
								maxLength={EXCEPTION_REASON_MAX_LENGTH}
								multiline
								editable={!exception.isPending}
							/>
						) : null}
						<FieldError>{error}</FieldError>
						<Button
							pending={exception.isPending || exceptionGoals.isPending}
							disabled={
								!exceptionGoals.data || !!exceptionGoal?.progress.completedOn
							}
							label={
								mode === "excused" ? "Dispensar ocorrência" : "Registrar falta"
							}
							onPress={() => recordException(target, selectedDate, mode)}
						/>
						<Button
							variant="ghost"
							label="Cancelar"
							disabled={exception.isPending}
							onPress={requestClose}
						/>
					</View>
				</ScrollView>
			) : target && mode === "reschedule" && context ? (
				<ScrollView
					style={{ maxHeight: height * 0.7, flexShrink: 1 }}
					keyboardShouldPersistTaps="handled"
				>
					<RescheduleForm
						key={`${target.id}:${context.occurrence.effective}`}
						habit={target}
						occurrence={context.occurrence}
						today={today}
						pending={postpone.isPending}
						error={error}
						onCancel={() => {
							if (context.directAction) {
								close();
								return;
							}
							setError(undefined);
							setMode("actions");
						}}
						onSubmit={(to) => reschedule(target, context.occurrence, to)}
					/>
				</ScrollView>
			) : target && editing ? (
				<>
					<ScrollView
						ref={editScrollRef}
						style={{ maxHeight: height * 0.6, flexShrink: 1 }}
						keyboardShouldPersistTaps="handled"
					>
						<HabitForm
							key={target.id}
							initial={target}
							today={today}
							timeZone={timeZone}
							reschedules={reschedules}
							{...form.fields}
							pending={update.isPending}
							error={error}
							saveError={saveError}
							scrollRef={editScrollRef}
							onConfirmRequest={setFormConfirm}
							onDirtyChange={guard.onDirtyChange}
							onSubmit={(values) => save(target, values)}
						/>
						<Text className="text-sm text-night-muted">
							Por padrão, a nova repetição vale a partir de hoje.
						</Text>
					</ScrollView>
					{form.footer}
				</>
			) : target ? (
				<ScrollView
					style={{ maxHeight: height * 0.7, flexShrink: 1 }}
					keyboardShouldPersistTaps="handled"
				>
					<View className="gap-1">
						{target.archived_at !== null ? (
							<View className="mb-2 flex-row items-center gap-1 self-start rounded-md border border-night-border-strong px-2 py-0.5">
								<MaterialCommunityIcons
									name="archive-outline"
									size={14}
									color={palette.muted}
								/>
								<Text className="text-xs font-medium text-night-muted">
									{target.lifecycle?.cancelled ? "Cancelada" : ARCHIVED_BADGE}
								</Text>
							</View>
						) : null}
						{habitActions(target, context?.availability, {
							archive: context?.archive ?? true,
							exceptions: !!context?.exceptionDate,
						}).map((action) => (
							<PressableScale
								key={action.id}
								accessibilityRole="button"
								accessibilityLabel={action.label}
								accessibilityHint={action.disabledReason ?? action.hint}
								// 2.16.0: shown but unavailable, with the reason.
								accessibilityState={{
									disabled: action.disabledReason !== undefined,
								}}
								onPress={() => {
									if (action.disabledReason === undefined) {
										run(target, action.id);
									}
								}}
								className={`-mx-2 min-h-14 flex-row items-center gap-4 rounded-lg px-3 py-2 ${action.disabledReason !== undefined ? "" : action.careful ? "active:bg-night-warning-surface" : "active:bg-night-surface-raised"}`}
							>
								<MaterialCommunityIcons
									name={ICONS[action.id]}
									size={22}
									color={
										action.careful ? palette.warning.DEFAULT : palette.muted
									}
								/>
								<View className="flex-1">
									<Text
										className={`text-base font-medium ${action.disabledReason !== undefined ? "text-night-subtle" : action.careful ? "text-night-warning" : "text-night-foreground"}`}
									>
										{action.label}
									</Text>
									{(action.disabledReason ?? action.hint) ? (
										<Text className="text-sm text-night-muted">
											{action.disabledReason ?? action.hint}
										</Text>
									) : null}
								</View>
							</PressableScale>
						))}

						{target.archived_at === null &&
						habitClassification(target) === "routine" ? (
							<PressableScale
								accessibilityRole="button"
								accessibilityLabel="Gerenciar rotina"
								accessibilityHint="Abre opções de pausa e término"
								className="-mx-2 min-h-14 flex-row items-center gap-4 rounded-lg px-3 py-2 active:bg-night-surface-raised"
								onPress={() => {
									close();
									router.push({
										pathname: "/habit/[id]",
										params: { id: target.id },
									});
								}}
							>
								<MaterialCommunityIcons
									name="calendar-edit"
									size={22}
									color={palette.muted}
								/>
								<View className="flex-1">
									<Text className="text-base font-medium text-night-foreground">
										Gerenciar rotina
									</Text>
									<Text className="text-sm text-night-muted">
										Pausa, retomada e término
									</Text>
								</View>
							</PressableScale>
						) : null}

						{organization ? (
							<View className="mt-2 gap-1 border-t border-night-border pt-3">
								<View className="flex-row flex-wrap items-center justify-between gap-1 px-1 pb-1">
									<Text className="text-xs font-semibold text-night-muted">
										Classificação
									</Text>
									<Text className="text-xs text-night-muted">
										{merge ? "Tarefa unida" : menu.description}
									</Text>
								</View>

								{merge ? (
									<>
										<Text className="px-1 pb-1 text-sm text-night-muted">
											Desfaça a união para alterar a classificação.
										</Text>
										<PressableScale
											accessibilityRole="button"
											accessibilityLabel="Desfazer união"
											accessibilityHint={
												offline
													? "Conecte-se à internet para desfazer a união."
													: "Restaura as tarefas separadas e recalcula os índices"
											}
											accessibilityState={{
												disabled: offline || undoMerge.isPending,
											}}
											disabled={offline || undoMerge.isPending}
											onPress={() => setUndoConfirm(true)}
											className={`-mx-2 min-h-14 flex-row items-center gap-4 rounded-lg px-3 py-2 ${offline || undoMerge.isPending ? "" : "active:bg-night-warning-surface"}`}
										>
											<MaterialCommunityIcons
												name="call-split"
												size={22}
												color={
													offline ? palette.subtle : palette.warning.DEFAULT
												}
											/>
											<View className="flex-1">
												<Text
													className={`text-base font-medium ${offline ? "text-night-subtle" : "text-night-warning"}`}
												>
													Desfazer união
												</Text>
												<Text className="text-sm text-night-muted">
													{offline
														? "Conecte-se à internet para desfazer a união."
														: "Restaura as tarefas separadas"}
												</Text>
											</View>
										</PressableScale>
									</>
								) : (
									<>
										{offline ? (
											<Text className="px-1 pb-1 text-sm text-night-muted">
												Conecte-se à internet para alterar a classificação.
											</Text>
										) : null}
										{menu.actions.map(({ value, label }) => {
											const disabled =
												offline || updateClassification.isPending;
											return (
												<PressableScale
													key={value ?? "auto"}
													accessibilityRole="button"
													accessibilityLabel={label}
													accessibilityState={{ disabled }}
													disabled={disabled}
													onPress={() => classify(target, value)}
													className={`-mx-2 min-h-14 flex-row items-center gap-4 rounded-lg px-3 py-2 ${disabled ? "" : "active:bg-night-surface-raised"}`}
												>
													<MaterialCommunityIcons
														name={
															value === null
																? "undo"
																: value === classification
																	? "pin-outline"
																	: value === "task"
																		? "checkbox-marked-circle-outline"
																		: "repeat"
														}
														size={22}
														color={disabled ? palette.subtle : palette.muted}
													/>
													<View className="flex-1">
														<Text
															className={`text-base font-medium ${disabled ? "text-night-subtle" : "text-night-foreground"}`}
														>
															{label}
														</Text>
													</View>
												</PressableScale>
											);
										})}
									</>
								)}
							</View>
						) : null}

						{error ? (
							<View className="pt-2">
								<FieldError>{error}</FieldError>
							</View>
						) : null}
					</View>
				</ScrollView>
			) : null}
		</BottomSheet>
	);
}

/**
 * The state of one list's actions sheet: `show(habit, origin)` opens it
 * for a row (origin = its "more options" button) and `sheet` renders it.
 */
export function useHabitActionsSheet(): {
	show: (
		habit: Habit,
		origin: View | null,
		context?: RescheduleContext
	) => void;
	sheet: ReactNode;
} {
	const [state, setState] = useState<{
		habit: Habit | null;
		context: RescheduleContext | null;
		open: boolean;
		origin: View | null;
	}>({ habit: null, context: null, open: false, origin: null });
	return {
		show: (habit, origin, context) =>
			setState({ habit, context: context ?? null, open: true, origin }),
		sheet: (
			<HabitActionsSheet
				habit={state.habit}
				context={state.context}
				open={state.open}
				origin={state.origin}
				onClose={() => setState((current) => ({ ...current, open: false }))}
			/>
		),
	};
}
