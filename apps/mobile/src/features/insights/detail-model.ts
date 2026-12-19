import {
	insightBounds,
	matchesHabitName,
	type InsightDetailPeriod,
} from "@habits/core";
import type { Href } from "expo-router";

export function detailHref(id: string, period: InsightDetailPeriod = 4): Href {
	const params =
		typeof period === "number"
			? "weeks=" + period
			: "from=" + period.from + "&to=" + period.to;
	// Expo's generated route declarations may predate the local stack screen.
	return ("/habit/evolution/" + encodeURIComponent(id) + "?" + params) as Href;
}
export function detailPeriod(
	params: { weeks?: string; from?: string; to?: string },
	today: string
): InsightDetailPeriod {
	const { from, to } = params;
	if (from && to && insightBounds({ from, to }, today)) return { from, to };
	return params.weeks === "12" ? 12 : 4;
}
export function matchingRows<T extends { habit: { name: string } }>(
	rows: readonly T[],
	search: string
) {
	return search.trim()
		? rows.filter(({ habit }) => matchesHabitName(habit.name, search))
		: rows;
}
