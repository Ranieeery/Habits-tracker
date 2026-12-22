import { useMemo, useSyncExternalStore } from "react";
import { useServices } from "@/data/services.ts";
import { useLoadedSettings } from "@/data/today.ts";
import { createDaySummary } from "./day-summary.ts";

export function useDaySummary() {
	const services = useServices();
	const { timezone, morning_digest_enabled, show_titles_in_notifications } =
		useLoadedSettings();
	const summary = useMemo(
		() =>
			createDaySummary(services, {
				timezone,
				morning_digest_enabled,
				show_titles_in_notifications,
			}),
		[services, timezone, morning_digest_enabled, show_titles_in_notifications]
	);
	return useSyncExternalStore(summary.subscribe, summary.getSnapshot);
}
