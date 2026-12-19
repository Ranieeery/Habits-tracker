import type {
	Habit,
	WeeklyRoutine,
	WeeklyProgressEntry,
} from "@habits/contracts";
import { weeklyVersionAt } from "./weekly-period.ts";
import { weeklyValue } from "./weekly-form.ts";
import type { YearGrid } from "./grid.ts";

export type MapHabit = Habit | WeeklyRoutine;

export function toggleMapHabit(
	selected: readonly string[],
	item: MapHabit,
	options: readonly MapHabit[]
) {
	if (selected.includes(item.id))
		return selected.filter((id) => id !== item.id);
	if ("history" in item) return [item.id];
	const daily = new Set(
		options.filter((h) => "schedule" in h).map((h) => h.id)
	);
	return [...selected.filter((id) => daily.has(id)), item.id].sort();
}

export function weeklyMap(
	data:
		| {
				routines: readonly WeeklyRoutine[];
				entries: readonly WeeklyProgressEntry[];
		  }
		| undefined,
	selected: readonly string[]
) {
	const routines = new Map(data?.routines.map((r) => [r.id, r]));
	const routine =
		selected.length === 1 ? routines.get(selected[0]!) : undefined;
	const days = new Map<string, Map<string, number>>();
	for (const { mutation: m, delta } of data?.entries ?? []) {
		if (
			!("date" in m) ||
			!routines.has(m.habit_id) ||
			(selected.length && routine?.id !== m.habit_id)
		)
			continue;
		const balances = days.get(m.date) ?? new Map<string, number>();
		balances.set(m.habit_id, (balances.get(m.habit_id) ?? 0) + delta);
		days.set(m.date, balances);
	}
	const values = new Map<string, string>();
	for (const [date, balances] of days) {
		const labels: string[] = [];
		for (const [id, value] of balances) {
			const habit = routines.get(id)!;
			const goal = weeklyVersionAt(habit.history, date)?.goal;
			if (goal && value > 0)
				labels.push(habit.name + " · " + weeklyValue(value, goal));
		}
		if (labels.length) values.set(date, labels.join(", "));
	}
	return { routine, values };
}
export type WeeklyMap = ReturnType<typeof weeklyMap>;

export function weeklyMapGrid(grid: YearGrid, map: WeeklyMap): YearGrid {
	if (!map.routine && !map.values.size) return grid;
	return {
		...grid,
		weeks: grid.weeks.map((week) => ({
			...week,
			days: week.days.map((day) => {
				if (!day.shown || day.relation === "future") return day;
				const weekly = map.values.get(day.date);
				if (!map.routine) return weekly ? { ...day, weekly } : day;
				return {
					...day,
					completed: 0,
					possible: 0,
					ratio: 0,
					paused: false,
					level: weekly ? (3 as const) : (0 as const),
					weeklyOnly: true,
					weekly: weekly ?? "Sem registro",
				};
			}),
		})),
	};
}

export function weeklyMapCaption(
	map: WeeklyMap,
	from: string,
	to: string,
	today: string
) {
	const count = [...map.values.keys()].filter(
		(date) => date >= from && date <= to && date <= today
	).length;
	return "Dias com registro · " + map.routine?.name + " · " + count;
}
