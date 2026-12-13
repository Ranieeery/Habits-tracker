import {
	groupDayItems,
	parseDayOrder,
	type DayItem,
	type DayOrder,
} from "@habits/core";
import Storage from "expo-sqlite/kv-store";

const KEY = "habits.dayOrder";

export function readDayOrder(): DayOrder {
	try {
		return parseDayOrder(Storage.getItemSync(KEY));
	} catch {
		return "pending";
	}
}

export function saveDayOrder(order: DayOrder): boolean {
	try {
		Storage.setItemSync(KEY, order);
		return true;
	} catch {
		return false;
	}
}

export type DayRow = DayItem | { completedCount: number };
export function dayRowKey(item: DayRow) {
	return "habit" in item ? item.habit.id : "completed-heading";
}

// Keep one virtualized list. The expander stays mounted even when all
// rows are completed and the group is collapsed.
export function dayRows(
	items: readonly DayItem[],
	order: DayOrder,
	expanded: boolean,
	holding?: ReadonlySet<string>
) {
	const { regular, deadlines, completed } = groupDayItems(
		items,
		order,
		holding
	);
	const rows: DayRow[] = [...regular, ...deadlines];
	if (completed.length) {
		rows.push({ completedCount: completed.length });
		if (expanded) rows.push(...completed);
	}
	return { rows, dueStart: deadlines.length ? regular.length : -1 };
}
