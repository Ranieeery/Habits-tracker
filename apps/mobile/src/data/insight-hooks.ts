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
	const { local, now, newId } = useServices();
	const zone = useUserTimeZone();
	const { lastSyncedAt } = useSyncStatus();
	const { current, previous } = insightDetailWindows(period, today);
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
