import {
	GoalControls,
	useGoalEntry,
} from "@/features/habits/goal-controls.tsx";
import { usePalette } from "@/ui/theme.tsx";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import type { CalendarDate, Habit } from "@habits/contracts";
import { type DayItem, exceptionDate } from "@habits/core";
import { useRouter } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import { FlatList, Text, View } from "react-native";
import {
	useDayGoals,
	useScheduleOptions,
	type DayHabitSyncState,
} from "@/data/hooks.ts";
import { DescriptionSheet } from "@/features/habits/description-sheet.tsx";
import {
	type RescheduleContext,
	useHabitActionsSheet,
} from "./habit-actions-sheet.tsx";
import { HabitRow } from "./habit-row.tsx";
import type { RowWriteState } from "./use-completion-change.ts";

export interface DayListSharedProps {
	date: CalendarDate;
	today: CalendarDate;
	items: readonly DayItem[];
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
	const entry = useGoalEntry();
	const goals = useDayGoals(
		date,
		items.map((item) => {
			const due = item.overdueSince ?? date;
			const origin =
				item.rescheduledFrom ??
				reschedules.byHabit.get(item.habit.id)?.byEffective.get(due)
					?.original ??
				due;
			return { id: item.habit.id, origin };
		})
	).data;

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

	const renderItem = useCallback(
		({ item, index }: { item: DayItem; index: number }) => {
			const isFirst = index === 0;
			const isLast = index === items.length - 1;
			const showDueHeader =
				item.dueDate !== null && items[index - 1]?.dueDate == null;
			const goal = goals?.[item.habit.id];
			const target = goal
				? {
						habit: item.habit,
						date,
						summary: goal,
						editable: !disabled && !item.mergedHistory,
					}
				: null;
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
						disabled={!goals || (disabled && !goal)}
						goalLabel={goal?.label}
						divider={index > 0 && !showDueHeader}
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
						onToggle={target ? () => entry.open(target) : onToggle}
						onShowDescription={handleShowDescription}
						onShowActions={actions ? handleShowActions : undefined}
						onRetry={onToggle}
						onOpenSync={handleOpenSync}
					/>
					{target ? <GoalControls target={target} entry={entry} /> : null}
				</View>
			);
		},
		[
			actions,
			entry,
			goals,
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
			{entry.sheet}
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
}: DayListSharedProps & { scrollEnabled?: boolean }) {
	const { renderItem, sheets } = useDayItemsRenderer(props);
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
