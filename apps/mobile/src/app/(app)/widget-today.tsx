import { useFocusEffect, useRouter } from "expo-router";
import { useCallback } from "react";
import { useServices } from "@/data/services.ts";
import { useTodayState } from "@/features/today/today-state.tsx";

/** Widget taps always follow the signed-in account's day, even for stale tiles. */
export default function WidgetTodayRoute() {
	const router = useRouter();
	const { resetAll } = useTodayState();
	const { widget } = useServices();

	useFocusEffect(
		useCallback(() => {
			resetAll();
			widget.schedule();
			// Replace just this redirect. A draft on the previous screen stays intact.
			router.replace("/");
		}, [resetAll, router, widget])
	);

	return null;
}
