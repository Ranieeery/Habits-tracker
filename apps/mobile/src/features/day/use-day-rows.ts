import { DAY_MOVE_DELAY_MS, type DayItem, type DayOrder } from "@habits/core";
import type { Habit } from "@habits/contracts";
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useToast } from "@/ui/toast.tsx";
import { dayRows, readDayOrder, saveDayOrder } from "./day-order.ts";

export function useDayRows(
	items: readonly DayItem[],
	isToday: boolean,
	reduced: boolean,
	onToggle: (habit: Habit, done: boolean) => void
) {
	const toast = useToast();
	const [preference, setPreference] = useState(readDayOrder);
	useFocusEffect(
		useCallback(() => {
			setPreference(readDayOrder());
		}, [])
	);
	const order = isToday ? preference : "custom";
	const [expanded, setExpanded] = useState(true);
	const [holding, setHolding] = useState<ReadonlySet<string>>(new Set());
	const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
	const animate = order === "pending" && !reduced;

	useEffect(() => {
		const active = timers.current;
		return () => {
			for (const timer of active.values()) clearTimeout(timer);
			active.clear();
		};
	}, []);
	const toggle = useCallback(
		(habit: Habit, done: boolean) => {
			// Start the optimistic write immediately. Only the visual regrouping waits.
			if (animate && done) {
				const id = habit.id;
				clearTimeout(timers.current.get(id));
				setHolding((previous) => new Set(previous).add(id));
				timers.current.set(
					id,
					setTimeout(() => {
						timers.current.delete(id);
						setHolding((previous) => {
							const updated = new Set(previous);
							updated.delete(id);
							return updated;
						});
					}, DAY_MOVE_DELAY_MS)
				);
			}
			onToggle(habit, done);
		},
		[animate, onToggle]
	);
	const chooseOrder = useCallback(
		(next: DayOrder) => {
			setPreference(next);
			if (!saveDayOrder(next))
				toast("error", "Não foi possível salvar a ordem neste aparelho.");
		},
		[toast]
	);
	const toggleExpanded = useCallback(
		() => setExpanded((previous) => !previous),
		[]
	);
	const list = useMemo(
		() => dayRows(items, order, expanded, animate ? holding : undefined),
		[items, order, expanded, animate, holding]
	);
	return { ...list, order, chooseOrder, expanded, toggleExpanded, toggle };
}
