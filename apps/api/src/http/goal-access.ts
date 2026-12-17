import {
	GOAL_VERSION,
	GOAL_VERSION_HEADER,
	type GoalHistory,
} from "@habits/contracts";
import { goalAt } from "@habits/core";
import type { Context } from "hono";
import type { AppEnv } from "./context.ts";
import { goalAccess } from "../repos/goal-access.ts";

export function readsGoals(c: Context<AppEnv>) {
	return c.req.header(GOAL_VERSION_HEADER) === String(GOAL_VERSION);
}

export async function hiddenGoals(c: Context<AppEnv>, habitId?: string) {
	return readsGoals(c)
		? new Map<string, GoalHistory>()
		: (await goalAccess(c.var.db, c.var.userId, habitId)).histories;
}

// The first day of a new tracking mode is a nominal occurrence. It also
// closes the previous recovery window, including postponed occurrences.
export function blocksBinaryWrite(
	history: GoalHistory | undefined,
	date: string
) {
	return goalAt(history, date).type !== "binary";
}
