import {
	insightBounds,
	matchesHabitName,
	type InsightDetailPeriod,
	type InsightChart,
	type InsightPoint,
} from "@habits/core";
import type { Href } from "expo-router";

export function detailHref(id: string, period: InsightDetailPeriod = 4): Href {
	const params =
		typeof period === "number"
			? "weeks=" + period
			: "from=" +
				period.from +
				"&to=" +
				period.to +
				(period.kind ? "&kind=" + period.kind : "");
	// Expo's generated route declarations may predate the local stack screen.
	return ("/habit/evolution/" + encodeURIComponent(id) + "?" + params) as Href;
}
export function detailPeriod(
	params: { weeks?: string; from?: string; to?: string; kind?: string },
	today: string
): InsightDetailPeriod {
	const { from, to, kind } = params;
	if (from && to && insightBounds({ from, to }, today))
		return kind === "month" || kind === "quarter" || kind === "year"
			? { from, to, kind }
			: { from, to };
	return params.weeks === "12" ? 12 : 4;
}

export type ChartSelection = Pick<InsightPoint, "from" | "to"> & {
	series: string;
};

// Resolve against the latest snapshot so corrections update the selected text.
export function selectedPoint(
	chart: InsightChart | null,
	selection: ChartSelection | null
) {
	if (!selection || !chart) return null;
	return (
		[chart.compliance, ...chart.values]
			.find((s) => s.id === selection.series)
			?.points.find(
				(p) => p.from === selection.from && p.to === selection.to
			) ?? null
	);
}
export function matchingRows<T extends { habit: { name: string } }>(
	rows: readonly T[],
	search: string
) {
	return search.trim()
		? rows.filter(({ habit }) => matchesHabitName(habit.name, search))
		: rows;
}
