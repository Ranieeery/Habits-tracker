import type { InsightFacts } from "@habits/contracts";
import {
	insightMetrics,
	type InsightMetrics,
	type InsightMetricOptions,
	type InsightValue,
} from "./insight-metrics.ts";
import { percentagePointChange } from "./insights.ts";
import type { DateWindow } from "./window.ts";

function compareRate(
	current: InsightMetrics["activity"],
	previous: InsightMetrics["activity"]
) {
	const displayed = (rate: typeof current) =>
		rate.ratio === null ? null : Math.round(rate.ratio * 100);
	return {
		current,
		previous,
		points: percentagePointChange(displayed(current), displayed(previous)),
	};
}

function composition(current: string[], previous: string[]) {
	// Both lists come from sorted sets in insightMetrics.
	return {
		current: current.length,
		previous: previous.length,
		changed:
			current.length !== previous.length ||
			current.some((id, i) => id !== previous[i]),
	};
}

function compareValues(current: InsightValue[], previous: InsightValue[]) {
	const key = (value: InsightValue) =>
		JSON.stringify([value.habitId, value.basis, value.mode, value.unit]);
	const byKey = new Map(previous.map((value) => [key(value), value]));
	const changes = current.map((value) => {
		const other = byKey.get(key(value));
		byKey.delete(key(value));
		return valueChange(value, other ?? null);
	});
	for (const value of byKey.values()) changes.push(valueChange(null, value));
	return changes;
}
function valueChange(
	current: InsightValue | null,
	previous: InsightValue | null
) {
	return {
		current,
		previous,
		totalChange: current && previous ? current.total - previous.total : null,
		averageChange:
			current && previous ? current.average - previous.average : null,
		points: current && previous ? compareRate(current, previous).points : null,
	};
}

/** Only compare complete snapshots of one account. Always apply exactly the
 * same selection to both sides, even if an ID did not exist in the older year. */
export function compareInsightPeriods(
	facts: { current: InsightFacts; previous: InsightFacts },
	periods: { current: DateWindow; previous: DateWindow },
	options: Omit<InsightMetricOptions, "from" | "to">
) {
	const current = insightMetrics(facts.current, {
		...options,
		...periods.current,
	});
	const previous = insightMetrics(facts.previous, {
		...options,
		...periods.previous,
	});
	return compareInsightMetrics(current, previous);
}

/** Reuse the projections for the comparison and its per-item breakdown. */
export function compareInsightMetrics(
	current: InsightMetrics,
	previous: InsightMetrics
) {
	const recorded = (m: InsightMetrics) =>
		m.weeklyTrackedDays ? m.weeklyDaysWithProgress : null;
	const a = recorded(current),
		b = recorded(previous);
	return {
		activity: compareRate(current.activity, previous.activity),
		planned: compareRate(current.planned, previous.planned),
		weekly: compareRate(current.weekly, previous.weekly),
		weeklyDays: {
			current: a,
			previous: b,
			change: a === null || b === null ? null : a - b,
		},
		dailyComposition: composition(current.dailyIds, previous.dailyIds),
		weeklyComposition: composition(current.weeklyIds, previous.weeklyIds),
		values: compareValues(current.values, previous.values),
		unavailableIds: {
			current: current.unavailableIds,
			previous: previous.unavailableIds,
		},
	};
}
