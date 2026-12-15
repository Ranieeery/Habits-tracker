import { usePalette } from "@/ui/theme.tsx";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import type { CalendarDate, Habit } from "@habits/contracts";
import { type DayItem, exceptionDate } from "@habits/core";
import { useRouter } from "expo-router";
import { useCallback, useMemo, useState, useRef, useLayoutEffect } from "react";
import { AccessibilityInfo, FlatList, Text, View } from "react-native";
import { useScheduleOptions, type DayHabitSyncState } from "@/data/hooks.ts";
import { DescriptionSheet } from "@/features/habits/description-sheet.tsx";
import {
	type RescheduleContext,
	useHabitActionsSheet,
} from "./habit-actions-sheet.tsx";
import { FocusPressable } from "@/ui/focus-pressable.tsx";
import { dayRowKey, type DayRow } from "./day-order.ts";
import { HabitRow } from "./habit-row.tsx";
import type { RowWriteState } from "./use-completion-change.ts";

export interface DayListSharedProps {
	date: CalendarDate;
	today: CalendarDate;
	items: readonly DayRow[];
	dueStart: number;
	expanded?: boolean;
	toggleExpanded?: () => void;
	grouped?: boolean;
	disabled: boolean;
	actions?: boolean;
	highlightedIds?: readonly string[];
	firstHabitId?: string | null;
	syncStates?: Record<string, DayHabitSyncState>;
	rowStates?: Record<string, RowWriteState>;
	onToggle: (habit: Habit, completed: boolean) => void;
}

/**
 * Shared virtualized row renderer + sheets (`DescriptionSheet`, `HabitActionsSheet`)
 * for a day's rows. Used both by `DayView`'s single top-level `FlatList` (no
 * nested ScrollView/VirtualizedList) and standalone `DayItemsList`.
 */
export function useDayItemsRenderer({
	date,
	today,
	items,
	dueStart,
	expanded,
	toggleExpanded,
	grouped,
	disabled,
	actions = false,
	highlightedIds,
	firstHabitId = null,
	syncStates,
	rowStates,
	onToggle,
}: DayListSharedProps) {
	const palette = usePalette();
	const router = useRouter();
	const [described, setDescribed] = useState<Habit | null>(null);
	const menu = useHabitActionsSheet();
	const { reschedules } = useScheduleOptions();

	const highlightedSet = useMemo(
		() => (highlightedIds?.length ? new Set(highlightedIds) : null),
		[highlightedIds]
	);

	const handleShowDescription = useCallback((habit: Habit) => {
		setDescribed(habit);
	}, []);

	const handleShowActions = useCallback(
		(habit: Habit, origin: View | null, context: RescheduleContext) => {
			menu.show(habit, origin, context);
		},
		[menu]
	);

	const handleOpenSync = useCallback(() => {
		router.push("/sync");
	}, [router]);

	// Move hardware keyboard focus only for a keyboard-initiated check.
	const targets = useRef(new Map<string, View>());
	const registerRow = useCallback((key: string, node: View | null) => {
		if (node) targets.current.set(key, node);
		else targets.current.delete(key);
	}, []);
	const focusFrom = useRef<{ id: string; index: number } | null>(null);
	const handleToggle = useCallback(
		(habit: Habit, done: boolean, keyboardIndex?: number) => {
			focusFrom.current =
				grouped && keyboardIndex !== undefined && done
					? { id: habit.id, index: keyboardIndex }
					: null;
			onToggle(habit, done);
		},
		[grouped, onToggle]
	);
	useLayoutEffect(() => {
		const request = focusFrom.current;
		if (!request) return;
		const boundary = items.findIndex((item) => "completedCount" in item);
		if (!grouped || rowStates?.[request.id]?.error) {
			focusFrom.current = null;
			return;
		}
		if (
			boundary < 0 ||
			items.slice(0, boundary).some((item) => dayRowKey(item) === request.id)
		)
			return;
		focusFrom.current = null;
		const next = items[Math.min(request.index, boundary)];
		if (!next) return;
		const node = targets.current.get(dayRowKey(next));
		if (node) {
			node.focus();
			AccessibilityInfo.sendAccessibilityEvent(node, "focus");
		}
	}, [items, grouped, rowStates]);
	const renderItem = useCallback(
		({ item, index }: { item: DayRow; index: number }) => {
			const isFirst = index === 0;
			const isLast = index === items.length - 1;
			if ("completedCount" in item) {
				return (
					<FocusPressable
						ref={(node) => registerRow(dayRowKey(item), node)}
						accessibilityRole="button"
						accessibilityState={{ expanded }}
						accessibilityLiveRegion="polite"
						onPress={toggleExpanded}
						className={`min-h-touch flex-row items-center justify-between gap-2 border border-night-border bg-night-surface px-4 py-3 active:bg-night-surface-raised ${isFirst ? "rounded-t-xl" : ""} ${isLast ? "rounded-b-xl" : ""}`}
					>
						<Text className="flex-1 text-base font-semibold text-night-foreground">
							Concluídos ({item.completedCount})
						</Text>
						<MaterialCommunityIcons
							name={expanded ? "chevron-up" : "chevron-down"}
							size={20}
							color={palette.muted}
						/>
					</FocusPressable>
				);
			}
			const showDueHeader = index === dueStart;
			const rowState = rowStates?.[item.habit.id];
			const syncState = syncStates?.[item.habit.id] ?? null;

			return (
				<View
					className={`overflow-hidden border-x border-night-border bg-night-surface ${isFirst ? "rounded-t-xl border-t" : ""} ${isLast ? "rounded-b-xl border-b" : ""}`}
				>
					{showDueHeader ? (
						<View
							accessibilityRole="header"
							className={`flex-row items-center gap-2 px-4 pt-4 pb-1 ${index > 0 ? "border-t border-night-border" : ""}`}
						>
							<MaterialCommunityIcons
								name="calendar-end"
								size={16}
								color={palette.accent.text}
							/>
							<Text className="text-sm font-semibold text-night-muted">
								Com prazo
							</Text>
						</View>
					) : null}
					<HabitRow
						habit={item.habit}
						date={date}
						today={today}
						checked={item.done}
						exceptionDate={
							disabled || rowState?.writing ? null : exceptionDate(item, date)
						}
						disabled={disabled}
						divider={
							index > 0 &&
							!showDueHeader &&
							!("completedCount" in items[index - 1]!)
						}
						overdueSince={item.overdueSince}
						dueDate={item.dueDate}
						completedOn={item.completedOn}
						rescheduledFrom={item.rescheduledFrom}
						rescheduleCount={
							item.overdueSince
								? reschedules.byHabit
										.get(item.habit.id)
										?.byEffective.get(item.overdueSince)?.count
								: item.rescheduleCount
						}
						mergedHistory={item.mergedHistory}
						highlighted={highlightedSet?.has(item.habit.id) ?? false}
						firstHabit={item.habit.id === firstHabitId}
						actionsEnabled={actions}
						writing={rowState?.writing ?? false}
						syncState={syncState}
						writeError={rowState?.error ?? null}
						retryCompleted={rowState?.retryCompleted ?? null}
						rowIndex={index}
						registerRow={registerRow}
						onToggle={handleToggle}
						onShowDescription={handleShowDescription}
						onShowActions={actions ? handleShowActions : undefined}
						onRetry={onToggle}
						onOpenSync={handleOpenSync}
					/>
				</View>
			);
		},
		[
			actions,
			handleToggle,
			registerRow,
			toggleExpanded,
			expanded,
			dueStart,
			palette.muted,
			palette.accent.text,
			date,
			disabled,
			firstHabitId,
			handleOpenSync,
			handleShowActions,
			handleShowDescription,
			highlightedSet,
			items,
			onToggle,
			rowStates,
			reschedules,
			syncStates,
			today,
		]
	);

	const sheets = (
		<>
			<DescriptionSheet habit={described} onClose={() => setDescribed(null)} />
			{actions ? menu.sheet : null}
		</>
	);

	return { renderItem, sheets };
}

/**
 * Virtualized list of a day's rows (`useDayItems`) in one `night-surface`
 * panel: overdue habits first, then the day's habits, then open deadline
 * tasks under "Com prazo".
 */
export function DayItemsList({
	scrollEnabled = false,
	...props
}: Omit<DayListSharedProps, "items" | "dueStart"> & {
	items: readonly DayItem[];
	scrollEnabled?: boolean;
}) {
	const { renderItem, sheets } = useDayItemsRenderer({
		...props,
		dueStart: props.items.findIndex((item) => item.dueDate !== null),
	});
	return (
		<View>
			{sheets}
			<FlatList
				data={props.items as DayItem[]}
				keyExtractor={(item) => item.habit.id}
				renderItem={renderItem}
				scrollEnabled={scrollEnabled}
				removeClippedSubviews={false}
			/>
		</View>
	);
}
