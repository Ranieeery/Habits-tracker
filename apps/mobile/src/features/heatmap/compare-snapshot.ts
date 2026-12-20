import { annualComparison, type annualPeriods } from "@habits/core";
import type { InsightSnapshot } from "@/data/local/insight-range.ts";

export type ComparisonWindows = NonNullable<
	ReturnType<typeof annualPeriods>["windows"]
>;

// A missing mirror must not be interpreted as an empty comparison year.
export function compareSnapshot(
	snapshot: InsightSnapshot,
	windows: ComparisonWindows,
	today: string,
	habitIds: readonly string[]
) {
	if (snapshot.status !== "ready" || !snapshot.previousFacts) return null;
	return annualComparison(
		{ current: snapshot.facts, previous: snapshot.previousFacts },
		windows,
		{ today, timeZone: snapshot.timeZone, habitIds }
	);
}
