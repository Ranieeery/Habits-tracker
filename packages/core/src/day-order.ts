import type { DayItem } from "./overdue.ts";

export type DayOrder = "pending" | "custom";

export function parseDayOrder(value: unknown): DayOrder {
	return value === "custom" ? "custom" : "pending";
}

export const DAY_ORDER_LABELS = {
	pending: "Pendentes primeiro",
	custom: "Ordem personalizada",
} as const satisfies Record<DayOrder, string>;

export const DAY_MOVE_DELAY_MS = 150;

/**
 * Stable partition of today's already ordered rows. Progress and recovery
 * counts always come from dayItems, even while the completed group is hidden.
 * Hold a just-checked row in its section until its feedback finishes.
 */
export function groupDayItems(
	items: readonly DayItem[],
	order: DayOrder,
	holding?: ReadonlySet<string>
) {
	const regular: DayItem[] = [];
	const deadlines: DayItem[] = [];
	const completed: DayItem[] = [];
	for (const item of items) {
		if (order === "pending" && item.done && !holding?.has(item.habit.id)) {
			completed.push(item);
		} else if (item.dueDate !== null) {
			deadlines.push(item);
		} else {
			regular.push(item);
		}
	}
	return { regular, deadlines, completed };
}
