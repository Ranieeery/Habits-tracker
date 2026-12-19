import type { WeeklyRoutine, WeeklyMutation } from "@habits/contracts";
import { moveHabit } from "./sort-key.ts";
import { routineStatus } from "./lifecycle.ts";

export function weeklyOrder(routines: WeeklyRoutine[], today: string) {
	return routines.filter((r) => routineStatus(r, today) !== "ended");
}

export function weeklyReorder(
	routines: WeeklyRoutine[],
	id: string,
	index: number,
	newId: () => string,
	now: number
): WeeklyMutation[] {
	return moveHabit(routines, id, index).map(({ habit_id, sort_key }) => ({
		type: "weekly.update",
		habit_id,
		expected_revision: routines.find((r) => r.id === habit_id)!.revision,
		changes: { sort_key },
		mutation_id: newId(),
		created_at: now,
	}));
}
