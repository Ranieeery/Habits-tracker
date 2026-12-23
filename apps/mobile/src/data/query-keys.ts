import type { CalendarDate } from "@habits/contracts";
import type { QueryClient } from "@tanstack/react-query";

export const queryKeys = {
	goals: ["goals"] as const,
	historyArchive: ["history-archive"] as const,
	session: ["session"] as const,
	settings: ["settings"] as const,
	habits: ["habits"] as const,
	allHabits: ["habits", "all"] as const,
	organization: ["desktop-organization"] as const,
	archivedTasks: ["habits", "archived-tasks"] as const,
	days: ["day"] as const,
	day: (date: CalendarDate) => ["day", date] as const,
	daySyncStates: (date: CalendarDate) => ["day", date, "sync-states"] as const,
	summaries: ["summary"] as const,
	insights: ["summary", "insights"] as const,
	/** Live postponed occurrences (2.16.0) and their habits' completions. */
	reschedules: ["reschedules"] as const,
	summary: (year: number, filter?: string | readonly string[]) => {
		if (filter === undefined) return ["summary", year] as const;
		if (typeof filter === "string") return ["summary", year, filter] as const;
		return ["summary", year, [...filter]] as const;
	},
};

/**
 * Invalidation alone reuses a pending first read, and an inactive prefetch
 * can still populate the cache. Discard both snapshots before reading SQLite
 * again so they cannot mark pre-write data fresh for the next 30 seconds.
 */
async function refreshLocalQueries(
	client: QueryClient,
	queryKey: readonly unknown[],
	refetchType: "active" | "all" = "active"
) {
	await client.cancelQueries({ queryKey, fetchStatus: "fetching" });
	return client.invalidateQueries({ queryKey, refetchType });
}

export function invalidateCompletionData(client: QueryClient) {
	return Promise.all([
		refreshLocalQueries(client, queryKeys.days),
		refreshLocalQueries(client, queryKeys.summaries),
		refreshLocalQueries(client, queryKeys.reschedules),
		refreshLocalQueries(client, [...queryKeys.habits, "deadline-firsts"]),
		refreshLocalQueries(client, [...queryKeys.habits, "task-firsts"]),
	]);
}

/** Habit and summary prefixes include archived tasks and Insights. */
export function invalidateHabitData(
	client: QueryClient,
	days: "active" | "all" = "active"
) {
	return Promise.all([
		refreshLocalQueries(client, queryKeys.goals),
		refreshLocalQueries(client, queryKeys.habits),
		refreshLocalQueries(client, queryKeys.organization),
		refreshLocalQueries(client, queryKeys.days, days),
		refreshLocalQueries(client, queryKeys.summaries),
		refreshLocalQueries(client, queryKeys.reschedules),
	]);
}
