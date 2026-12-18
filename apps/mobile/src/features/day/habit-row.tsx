import { MaterialCommunityIcons } from "@expo/vector-icons";
import type { CalendarDate, Habit } from "@habits/contracts";
import {
	ARCHIVED_BADGE,
	deadlineDoneLabel,
	deadlineLabel,
	descriptionFirstLine,
	habitMenuLabel,
	hasDescription,
	overdueLabel,
	rescheduleAvailability,
	rescheduledLabel,
} from "@habits/core";
import * as Haptics from "expo-haptics";
import { memo, type Ref, useMemo, useRef } from "react";
import { Pressable, Text, View } from "react-native";
import type { DayHabitSyncState } from "@/data/hooks.ts";
import { usePalette } from "@/ui/theme.tsx";
import { FocusPressable } from "@/ui/focus-pressable.tsx";
import { CheckboxBox } from "@/ui/checkbox.tsx";
import type { RescheduleContext } from "./habit-actions-sheet.tsx";
import { LONG_PRESS_MS } from "./long-press.ts";

export interface HabitRowProps {
	habit: Habit;
	date: CalendarDate;
	today: CalendarDate;
	checked: boolean;
	exceptionDate?: CalendarDate | null;
	disabled: boolean;
	goalLabel?: string;
	divider: boolean;
	overdueSince: CalendarDate | null;
	dueDate: CalendarDate | null;
	completedOn: CalendarDate | null;
	rescheduledFrom?: CalendarDate;
	rescheduleCount?: number;
	mergedHistory?: boolean;
	highlighted?: boolean;
	firstHabit?: boolean;
	actionsEnabled?: boolean;
	writing?: boolean;
	syncState?: DayHabitSyncState | null;
	writeError?: string | null;
	retryCompleted?: boolean | null;
	onToggle: (habit: Habit, completed: boolean) => void;
	onShowDescription?: (habit: Habit) => void;
	onShowActions?: (
		habit: Habit,
		origin: View | null,
		context: RescheduleContext
	) => void;
	onRetry?: (habit: Habit, completed: boolean) => void;
	onOpenSync?: () => void;
}

/**
 * One habit of a day (DESIGN.md "Linha de hábito"): whole row target (44 dp+),
 * checkbox on the left, name struck through in `night-muted` when done.
 * Memoized with stable callbacks so long lists stay responsive during toggles.
 * Supports highlighted rows (active heatmap filter), first-habit prompt,
 * locked unified-merge historical rows, outbox pending/failed indicators, and
 * per-row local write failure + retry.
 */
export const HabitRow = memo(function HabitRow({
	habit,
	date,
	today,
	checked,
	exceptionDate,
	disabled,
	goalLabel,
	divider,
	overdueSince,
	dueDate,
	completedOn,
	rescheduledFrom,
	rescheduleCount = 0,
	mergedHistory = false,
	highlighted = false,
	firstHabit = false,
	actionsEnabled = false,
	writing = false,
	syncState = null,
	writeError = null,
	retryCompleted = null,
	onToggle,
	onShowDescription,
	onShowActions,
	onRetry,
	onOpenSync,
}: HabitRowProps) {
	const palette = usePalette();
	const more = useRef<View>(null);
	const archived = habit.archived_at !== null;

	const overdue = useMemo(
		() =>
			overdueSince === null
				? null
				: overdueLabel(overdueSince, date, rescheduledFrom ?? null),
		[overdueSince, date, rescheduledFrom]
	);
	const moved = useMemo(
		() =>
			rescheduledFrom !== undefined && overdueSince === null
				? rescheduledLabel(rescheduledFrom, today)
				: null,
		[rescheduledFrom, overdueSince, today]
	);
	const due = useMemo(
		() => (dueDate === null ? null : deadlineLabel(dueDate, date)),
		[dueDate, date]
	);
	const doneOn = useMemo(
		() => (completedOn === null ? null : deadlineDoneLabel(completedOn, date)),
		[completedOn, date]
	);
	const descriptionLine = useMemo(
		() => descriptionFirstLine(habit.description),
		[habit.description]
	);
	const showNote = useMemo(
		() => hasDescription(habit) && onShowDescription !== undefined,
		[habit, onShowDescription]
	);

	const rescheduleContext = useMemo<RescheduleContext>(
		() => ({
			exceptionDate,
			availability: rescheduleAvailability(habit, {
				date: overdueSince ?? date,
				today,
				overdue: overdueSince !== null,
				done: checked,
				rescheduledFrom: rescheduledFrom ?? null,
				count: rescheduleCount,
			}),
			occurrence: {
				original: rescheduledFrom ?? overdueSince ?? date,
				effective: overdueSince ?? date,
				count: rescheduleCount,
			},
		}),
		[
			habit,
			exceptionDate,
			date,
			today,
			overdueSince,
			checked,
			rescheduledFrom,
			rescheduleCount,
		]
	);

	const locked = disabled || doneOn !== null || mergedHistory;
	const canShowActions =
		actionsEnabled && !mergedHistory && onShowActions !== undefined;

	const showActions = (fromHold: boolean) => {
		if (!canShowActions) return;
		if (fromHold) {
			void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
		}
		onShowActions(habit, more.current, rescheduleContext);
	};

	const rowBgClass = highlighted
		? "bg-night-accent/15"
		: firstHabit && !checked
			? "bg-night-accent/10"
			: "";

	return (
		<View
			className={`${divider ? "border-t border-night-border" : ""} ${rowBgClass}`}
		>
			<View className="flex-row items-center">
				<FocusPressable
					accessibilityRole={goalLabel ? "button" : "checkbox"}
					accessibilityLabel={[
						habit.name,
						goalLabel,
						overdue?.spoken,
						due?.spoken,
						moved?.spoken,
						doneOn?.spoken,
						archived &&
							(habit.lifecycle?.cancelled ? "cancelada" : "arquivado"),
						mergedHistory && "histórico unificado, desfaça a união para editar",
						syncState === "pending" && "pendente de sincronização",
						syncState === "failed" && "falha ao sincronizar",
						firstHabit &&
							!goalLabel &&
							!checked &&
							"marque para registrar o primeiro dia",
					]
						.filter(Boolean)
						.join(", ")}
					accessibilityState={{
						checked: goalLabel ? undefined : checked || doneOn !== null,
						disabled: locked,
						busy: writing,
					}}
					// Without the menu the row is simply disabled when locked.
					disabled={!canShowActions && locked}
					onPress={() => {
						if (!locked && !writing) onToggle(habit, !checked);
					}}
					onLongPress={canShowActions ? () => showActions(true) : undefined}
					delayLongPress={LONG_PRESS_MS}
					className={`min-h-14 flex-1 flex-row items-center gap-4 py-3 pl-4 active:bg-night-surface-raised ${showNote || canShowActions ? "pr-1" : "pr-4"}`}
				>
					<View className={doneOn || mergedHistory ? "opacity-40" : ""}>
						{goalLabel ? (
							<MaterialCommunityIcons
								name={checked ? "check-circle-outline" : "bullseye-arrow"}
								size={24}
								color={palette.accent.text}
							/>
						) : (
							<CheckboxBox checked={checked || doneOn !== null} />
						)}
					</View>
					<View className="flex-1 items-start gap-1.5">
						<Text
							className={`text-base font-medium ${checked ? "text-night-muted line-through" : "text-night-foreground"} ${locked && !checked ? "opacity-80" : ""}`}
						>
							{habit.name}
						</Text>
						{descriptionLine ? (
							<Text
								numberOfLines={1}
								className={`self-stretch text-sm text-night-muted ${checked ? "opacity-70" : ""}`}
							>
								{descriptionLine}
							</Text>
						) : null}
						{goalLabel ? (
							<Text className="text-sm text-night-muted">{goalLabel}</Text>
						) : null}
						{firstHabit && !goalLabel && !checked ? (
							<Text className="text-sm font-medium text-night-accent-text">
								Marque para registrar o primeiro dia.
							</Text>
						) : null}
						{mergedHistory ? (
							<Text className="text-xs text-night-muted">
								Histórico unificado · desfaça a união para editar
							</Text>
						) : null}
						{overdue ? (
							<View
								importantForAccessibility="no-hide-descendants"
								className="flex-row items-center gap-1 rounded-md border border-night-warning/60 bg-night-warning-surface px-2 py-0.5"
							>
								<MaterialCommunityIcons
									name="calendar-clock"
									size={14}
									color={palette.warning.DEFAULT}
								/>
								<Text className="text-xs font-medium text-night-warning">
									{overdue.text}
								</Text>
							</View>
						) : null}
						{due ? (
							<View
								importantForAccessibility="no-hide-descendants"
								className={`flex-row items-center gap-1 rounded-md border px-2 py-0.5 ${due.dueToday ? "border-night-warning/60 bg-night-warning-surface" : "border-night-accent/40 bg-night-accent/15"}`}
							>
								<MaterialCommunityIcons
									name="calendar-end"
									size={14}
									color={
										due.dueToday ? palette.warning.DEFAULT : palette.accent.text
									}
								/>
								<Text
									className={`text-xs font-medium ${due.dueToday ? "text-night-warning" : "text-night-accent-text"}`}
								>
									{due.text}
								</Text>
							</View>
						) : null}
						{moved ? (
							<View
								importantForAccessibility="no-hide-descendants"
								className="flex-row items-center gap-1 rounded-md border border-night-border-strong px-2 py-0.5"
							>
								<MaterialCommunityIcons
									name="calendar-arrow-right"
									size={14}
									color={palette.muted}
								/>
								<Text className="text-xs font-medium text-night-muted">
									{moved.text}
								</Text>
							</View>
						) : null}
						{archived ? (
							<View
								importantForAccessibility="no-hide-descendants"
								className="flex-row items-center gap-1 rounded-md border border-night-border-strong px-2 py-0.5"
							>
								<MaterialCommunityIcons
									name="archive-outline"
									size={14}
									color={palette.muted}
								/>
								<Text className="text-xs font-medium text-night-muted">
									{habit.lifecycle?.cancelled ? "Cancelada" : ARCHIVED_BADGE}
								</Text>
							</View>
						) : null}
						{doneOn ? (
							<Text
								importantForAccessibility="no"
								className="text-xs text-night-muted"
							>
								{doneOn.text}
							</Text>
						) : null}
						{writing ? (
							<Text
								accessibilityLiveRegion="polite"
								className="text-xs text-night-muted"
							>
								Salvando…
							</Text>
						) : !writeError && syncState === "pending" ? (
							<View
								importantForAccessibility="no-hide-descendants"
								className="flex-row items-center gap-1"
							>
								<MaterialCommunityIcons
									name="cloud-upload-outline"
									size={13}
									color={palette.muted}
								/>
								<Text className="text-xs text-night-muted">
									Pendente de sincronização
								</Text>
							</View>
						) : null}
					</View>
				</FocusPressable>
				{/* Its own target, outside the checkbox: marking stays a tap on the row. */}
				{showNote && onShowDescription ? (
					<Pressable
						accessibilityRole="button"
						accessibilityLabel={`Descrição de ${habit.name}`}
						onPress={() => onShowDescription(habit)}
						className={`size-touch items-center justify-center rounded-md active:bg-night-surface-raised ${canShowActions ? "" : "mr-2"}`}
					>
						<MaterialCommunityIcons
							name="text-box-outline"
							size={22}
							color={palette.muted}
						/>
					</Pressable>
				) : null}
				{/* Its own target too: opening the menu never marks the habit. */}
				{canShowActions ? (
					<MoreOptionsButton
						ref={more}
						name={habit.name}
						onPress={() => showActions(false)}
					/>
				) : null}
			</View>

			{writeError ? (
				<View
					accessibilityRole="alert"
					className="flex-row flex-wrap items-center justify-between gap-2 px-4 pb-3 pl-14"
				>
					<View className="flex-1 gap-0.5">
						<Text className="text-xs font-semibold text-night-danger">
							Não foi possível salvar
						</Text>
						<Text className="text-xs text-night-danger">{writeError}</Text>
					</View>
					{!locked &&
					onRetry &&
					retryCompleted !== null &&
					retryCompleted !== undefined ? (
						<Pressable
							accessibilityRole="button"
							accessibilityLabel={`Tentar novamente: ${habit.name}`}
							onPress={() => onRetry(habit, retryCompleted)}
							hitSlop={6}
							className="min-h-touch justify-center rounded-md border border-night-border px-3 active:bg-night-surface-raised"
						>
							<Text className="text-xs font-semibold text-night-foreground">
								Tentar novamente
							</Text>
						</Pressable>
					) : null}
				</View>
			) : syncState === "failed" ? (
				<View
					accessibilityRole="alert"
					className="flex-row flex-wrap items-center justify-between gap-2 px-4 pb-3 pl-14"
				>
					<View className="flex-row items-center gap-1.5">
						<MaterialCommunityIcons
							name="cloud-alert-outline"
							size={15}
							color={palette.danger.DEFAULT}
						/>
						<Text className="text-xs font-medium text-night-danger">
							Falha ao sincronizar
						</Text>
					</View>
					{onOpenSync ? (
						<Pressable
							accessibilityRole="button"
							accessibilityLabel={`Resolver falha de sincronização de ${habit.name}`}
							onPress={onOpenSync}
							hitSlop={6}
							className="min-h-touch justify-center rounded-md px-2 active:bg-night-surface-raised"
						>
							<Text className="text-xs font-semibold text-night-accent-text">
								Sincronização
							</Text>
						</Pressable>
					) : null}
				</View>
			) : null}
		</View>
	);
});

/**
 * The always visible "more options" button (⋮) at a row's end (2.15.0):
 * `night-muted`, a 44 dp target plus a small hit slop, its own target so it
 * never marks the habit.
 */
export function MoreOptionsButton({
	ref,
	name,
	onPress,
}: {
	ref?: Ref<View>;
	name: string;
	onPress: () => void;
}) {
	const palette = usePalette();
	return (
		<Pressable
			ref={ref}
			accessibilityRole="button"
			accessibilityLabel={habitMenuLabel(name)}
			onPress={onPress}
			hitSlop={{ top: 6, bottom: 6, left: 2, right: 6 }}
			className="mr-1 size-touch items-center justify-center rounded-md active:bg-night-surface-raised"
		>
			<MaterialCommunityIcons
				name="dots-vertical"
				size={22}
				color={palette.muted}
			/>
		</Pressable>
	);
}
