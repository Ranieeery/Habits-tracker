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

/** After a habit or completion change: lists, days and heatmaps refetch. */
export function invalidateHabitData(queryClient: QueryClient) {
	return Promise.all([
		queryClient.invalidateQueries({ queryKey: queryKeys.goals }),
		queryClient.invalidateQueries({ queryKey: queryKeys.habits }),
		queryClient.invalidateQueries({ queryKey: queryKeys.allHabits }),
		queryClient.invalidateQueries({ queryKey: queryKeys.organization }),
		queryClient.invalidateQueries({ queryKey: queryKeys.archivedTasks }),
		queryClient.invalidateQueries({ queryKey: queryKeys.days }),
		queryClient.invalidateQueries({ queryKey: queryKeys.summaries }),
		queryClient.invalidateQueries({ queryKey: queryKeys.insights }),
		queryClient.invalidateQueries({ queryKey: queryKeys.reschedules }),
	]);
}
