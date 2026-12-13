import type { CalendarDate, Habit, SummaryDay } from "@habits/contracts";
import { parseCalendarDate } from "@habits/core";
import { useQueryClient } from "@tanstack/react-query";
import * as Haptics from "expo-haptics";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { errorMessage, isUnauthorized } from "@/data/errors.ts";
import {
	type DayHabitSyncState,
	queryKeys,
	useDaySyncStates,
} from "@/data/hooks.ts";
import { withCompletion, withSummaryDay } from "@/data/optimistic.ts";
import type { DayData } from "@/data/repository.ts";
import { useServices } from "@/data/services.ts";
import { useDismissToast, useToast } from "@/ui/toast.tsx";

export interface RowWriteState {
	writing: boolean;
	error: string | null;
	retryCompleted: boolean | null;
}

const EMPTY_ROW_STATES: Record<string, RowWriteState> = {};

/**
 * Marks a habit done/undone on `date` with per-row isolation:
 * - Optimistically updates only that row (and the year summary).
 * - If a local write fails, reverts ONLY that row (never clobbering
 *   concurrent rows) and exposes an inline error + retry state for that row.
 * - Exposes outbox sync states (`pending` / `failed`) per habit for `date`.
 * - Shows a 6 s "Desfazer" toast acting strictly on the exact `(habitId, date)`,
 *   even if another row is currently syncing.
 * - `dismissUndo` removes the pending "Desfazer" (e.g. date change / lock).
 */
export function useCompletionChange(date: CalendarDate) {
	const { repository } = useServices();
	const queryClient = useQueryClient();
	const toast = useToast();
	const dismissToast = useDismissToast();
	const syncStatesQuery = useDaySyncStates(date);

	const [rowStatesByDate, setRowStatesByDate] = useState<
		Record<string, Record<string, RowWriteState>>
	>({});
	const inFlightRef = useRef(new Set<string>());
	const undoToast = useRef<number | null>(null);
	const executeRef = useRef<
		| ((
				habit: Habit,
				targetDate: CalendarDate,
				completed: boolean,
				undo?: boolean
		  ) => Promise<void>)
		| null
	>(null);

	const dismissUndo = useCallback(() => {
		if (undoToast.current !== null) dismissToast(undoToast.current);
		undoToast.current = null;
	}, [dismissToast]);

	useEffect(() => {
		return dismissUndo;
	}, [dismissUndo, date]);

	const setRowState = useCallback(
		(
			targetDate: CalendarDate,
			habitId: string,
			nextState: RowWriteState | null
		) => {
			setRowStatesByDate((prev) => {
				const dateMap = prev[targetDate] ?? {};
				if (nextState === null) {
					if (!(habitId in dateMap)) return prev;
					const nextDateMap = { ...dateMap };
					delete nextDateMap[habitId];
					return { ...prev, [targetDate]: nextDateMap };
				}
				return {
					...prev,
					[targetDate]: { ...dateMap, [habitId]: nextState },
				};
			});
		},
		[]
	);

	const executeChange = useCallback(
		async (
			habit: Habit,
			targetDate: CalendarDate,
			completed: boolean,
			undo = false
		) => {
			const flightKey = `${habit.id}:${targetDate}`;
			if (inFlightRef.current.has(flightKey)) return;
			inFlightRef.current.add(flightKey);

			setRowState(targetDate, habit.id, {
				writing: true,
				error: null,
				retryCompleted: null,
			});
			void Haptics.selectionAsync();

			const dayKey = queryKeys.day(targetDate);
			const summaryKey = queryKeys.summary(parseCalendarDate(targetDate).year);

			await Promise.all([
				queryClient.cancelQueries({ queryKey: dayKey }),
				queryClient.cancelQueries({ queryKey: summaryKey }),
			]);

			let optimisticDay: DayData | undefined;
			queryClient.setQueryData<DayData>(dayKey, (current) => {
				if (!current) return current;
				optimisticDay = withCompletion(current, {
					habitId: habit.id,
					completed,
				});
				return optimisticDay;
			});
			if (optimisticDay) {
				const nextDay = optimisticDay;
				queryClient.setQueryData<SummaryDay[]>(summaryKey, (days) =>
					days ? withSummaryDay(days, nextDay) : days
				);
			}

			try {
				await repository.setCompletion(habit.id, targetDate, completed);
				inFlightRef.current.delete(flightKey);
				setRowState(targetDate, habit.id, null);

				if (undo) {
					undoToast.current = toast("info", "Alteração desfeita");
				} else {
					undoToast.current = toast(
						"info",
						`${completed ? "Marcado" : "Desmarcado"}: ${habit.name}`,
						undefined,
						{
							action: {
								label: "Desfazer",
								onPress: () =>
									void executeRef.current?.(
										habit,
										targetDate,
										!completed,
										true
									),
							},
						}
					);
				}

				void queryClient.invalidateQueries({
					queryKey: queryKeys.daySyncStates(targetDate),
				});
				if (inFlightRef.current.size === 0) {
					void Promise.all([
						queryClient.invalidateQueries({ queryKey: queryKeys.days }),
						queryClient.invalidateQueries({ queryKey: queryKeys.summaries }),
						queryClient.invalidateQueries({ queryKey: queryKeys.insights }),
						queryClient.invalidateQueries({ queryKey: queryKeys.reschedules }),
						queryClient.invalidateQueries({
							queryKey: [...queryKeys.habits, "task-firsts"],
						}),
						queryClient.invalidateQueries({
							queryKey: [...queryKeys.habits, "deadline-firsts"],
						}),
					]);
				}
			} catch (error) {
				inFlightRef.current.delete(flightKey);

				let revertedDay: DayData | undefined;
				queryClient.setQueryData<DayData>(dayKey, (current) => {
					if (!current) return current;
					revertedDay = withCompletion(current, {
						habitId: habit.id,
						completed: !completed,
					});
					return revertedDay;
				});
				if (revertedDay) {
					const nextDay = revertedDay;
					queryClient.setQueryData<SummaryDay[]>(summaryKey, (days) =>
						days ? withSummaryDay(days, nextDay) : days
					);
				}

				const message = isUnauthorized(error) ? null : errorMessage(error);
				setRowState(targetDate, habit.id, {
					writing: false,
					error: message,
					retryCompleted: message ? completed : null,
				});
			}
		},
		[queryClient, repository, setRowState, toast]
	);

	useEffect(() => {
		executeRef.current = executeChange;
	}, [executeChange]);

	const change = useCallback(
		(habit: Habit, completed: boolean, undo = false) => {
			void executeChange(habit, date, completed, undo);
		},
		[executeChange, date]
	);

	const rowStates = useMemo(
		() => rowStatesByDate[date] ?? EMPTY_ROW_STATES,
		[rowStatesByDate, date]
	);

	const syncStates: Record<string, DayHabitSyncState> =
		syncStatesQuery.data ?? {};

	return { change, dismissUndo, syncStates, rowStates };
}
