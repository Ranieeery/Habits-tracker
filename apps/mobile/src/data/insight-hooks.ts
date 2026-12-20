import { useQuery } from "@tanstack/react-query";
import { insightDetailWindows, type InsightDetailPeriod } from "@habits/core";
import { useServices } from "./services.ts";
import { queryKeys } from "./query-keys.ts";
import { useSyncStatus } from "./sync/hooks.ts";
import { useUserTimeZone } from "./today.ts";

export function useInsightReport(
	user: string,
	today: string,
	period: InsightDetailPeriod
) {
	return useInsightWindows(user, today, insightDetailWindows(period, today));
}

export function useReviewReport(
	user: string,
	today: string,
	current: { from: string; to: string }
) {
	return useInsightWindows(user, today, { current, previous: null });
}

export function useInsightWindows(
	user: string,
	today: string,
	{ current, previous }: ReturnType<typeof insightDetailWindows>
) {
	const { local, now, newId } = useServices();
	const zone = useUserTimeZone();
	const { lastSyncedAt } = useSyncStatus();
	return useQuery({
		queryKey: [
			...queryKeys.insights,
			"range",
			user,
			zone,
			today,
			current,
			previous,
			lastSyncedAt,
		],
		enabled: !!user,
		networkMode: "always",
		queryFn: async () => {
			const snapshot = await local.readInsightRange(
				user,
				{ ...current, ...(previous ? { previous } : {}) },
				now(),
				newId
			);
			if (snapshot.status === "ready" && snapshot.timeZone !== zone)
				return { status: "incomplete" as const };
			return snapshot;
		},
	});
}
