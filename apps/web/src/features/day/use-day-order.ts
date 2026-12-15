import {
	DAY_MOVE_DELAY_MS,
	type DayItem,
	type DayOrder,
	groupDayItems,
	parseDayOrder,
} from "@habits/core";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { usePrefersReducedMotion } from "@/lib/use-reduced-motion.ts";
import type {
	CompletionToggle,
	ToggleVariables,
} from "./use-toggle-completion.ts";

const ORDER_KEY = "habits.dayOrder";

function readOrder() {
	try {
		return parseDayOrder(localStorage.getItem(ORDER_KEY));
	} catch {
		return parseDayOrder(null);
	}
}

/** Presentation only. The query owns optimistic updates, rollbacks and totals. */
export function useDayOrder(
	items: readonly DayItem[],
	today: boolean,
	toggle: CompletionToggle
) {
	const [preference, setPreference] = useState(readOrder);
	const order: DayOrder = today ? preference : "custom";
	const reduced = usePrefersReducedMotion();
	const [holding, setHolding] = useState(new Set<string>());
	const timers = useRef(new Map<string, number>());
	const container = useRef<HTMLDivElement>(null);
	const disclosure = useRef<HTMLButtonElement>(null);
	const move = useRef<{
		id: string;
		completing: boolean;
		index: number;
	} | null>(null);

	useEffect(() => {
		const active = timers.current;
		return () => active.forEach((timer) => window.clearTimeout(timer));
	}, []);

	function changeOrder(value: string) {
		const next = parseDayOrder(value);
		move.current = null;
		setPreference(next);
		try {
			localStorage.setItem(ORDER_KEY, next);
		} catch {
			// Browsers can disable storage. Keep this view usable.
		}
	}

	const groups = groupDayItems(items, order, reduced ? undefined : holding);
	const pending = [...groups.regular, ...groups.deadlines];

	function onToggle(change: ToggleVariables) {
		const { habitId: id, completed } = change;
		if (order === "pending") {
			if (document.activeElement?.getAttribute("data-day-item") === id) {
				move.current = {
					id,
					completing: completed,
					index: pending.findIndex((item) => item.habit.id === id),
				};
			}
			// Only delay the row's move. Even rapid checks have independent timers.
			if (completed && !reduced) {
				window.clearTimeout(timers.current.get(id));
				setHolding((current) => new Set(current).add(id));
				timers.current.set(
					id,
					window.setTimeout(() => {
						timers.current.delete(id);
						setHolding((current) => {
							const next = new Set(current);
							next.delete(id);
							return next;
						});
					}, DAY_MOVE_DELAY_MS)
				);
			}
		}
		toggle.mutate(change);
	}

	// Moving between lists unmounts the focused checkbox. Don't steal focus
	// if the user has already moved on during the confirmation pulse.
	useLayoutEffect(() => {
		const target = move.current;
		if (!target) return;
		const { id, completing, index } = target;
		if (toggle.rows.get(id)?.error) {
			move.current = null;
			return;
		}
		if (groups.completed.some((item) => item.habit.id === id) !== completing)
			return;
		move.current = null;
		if (document.activeElement !== document.body) return;
		const candidates = completing
			? [...pending.slice(index), ...pending.slice(0, index)]
			: pending.filter((item) => item.habit.id === id);
		const next = candidates.find(
			(item) =>
				!item.done &&
				!item.mergedHistory &&
				(!completing || !toggle.rows.get(item.habit.id)?.pending)
		);
		const box =
			next &&
			container.current?.querySelector<HTMLButtonElement>(
				`[data-day-item="${next.habit.id}"]`
			);
		(box ?? disclosure.current)?.focus();
	});

	return { groups, container, disclosure, order, changeOrder, onToggle };
}
