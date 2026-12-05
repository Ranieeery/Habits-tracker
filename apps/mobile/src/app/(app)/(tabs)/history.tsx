import { useFocusEffect, useRouter } from "expo-router";
import { useCallback } from "react";
import { useTodayState } from "@/features/today/today-state.tsx";

/**
 * Legacy `/history` route: opens Hoje with the annual heatmap expanded so
 * old deep links and bookmarks continue to work.
 */
export default function LegacyHistoryRoute() {
	const router = useRouter();
	const { openExpandedHistory } = useTodayState();

	useFocusEffect(
		useCallback(() => {
			openExpandedHistory();
			router.navigate("/");
		}, [openExpandedHistory, router])
	);

	return null;
}
