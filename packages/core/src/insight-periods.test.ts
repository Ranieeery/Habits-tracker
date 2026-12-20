import { describe, expect, it } from "vitest";
import { addDays, eachDay, weekdayOf } from "./dates.ts";
import { todayIn } from "./window.ts";
import {
	insightBounds,
	calendarInsightPeriods,
	insightBuckets,
	insightReviewWeek,
	rollingInsightPeriods,
} from "./insight-periods.ts";

describe("insight boundaries in the account calendar", () => {
	it.each([4, 12] as const)(
		"covers two adjacent windows of %i weeks across New Year",
		(weeks) => {
			const { current, previous } = rollingInsightPeriods("2027-01-02", weeks);
			expect(current).toMatchObject({
				to: "2027-01-01",
				days: weeks * 7,
				saturdays: weeks,
			});
			expect(previous).toMatchObject({
				days: weeks * 7,
				saturdays: weeks,
				to: addDays(current.from, -1),
			});
			expect(insightBuckets(current, "rolling")).toHaveLength(weeks);
		}
	);
	it("changes the open week at local Sunday midnight and does not score today", () => {
		const instant = Date.parse("2026-11-01T05:30:00Z");
		const ny = todayIn("America/New_York", instant);
		const la = todayIn("America/Los_Angeles", instant);
		expect(insightReviewWeek(ny)).toMatchObject({
			from: "2026-10-25",
			end: "2026-10-31",
			open: false,
			next: ny,
		});
		expect(insightReviewWeek(ny, ny)).toMatchObject({
			open: true,
			closed: null,
			readThrough: ny,
			next: null,
		});
		expect(insightReviewWeek(la, la)).toMatchObject({
			open: true,
			closed: { days: 6, to: "2026-10-30" },
			readThrough: "2026-10-31",
		});
		expect(() => insightReviewWeek(la, ny)).toThrow();
	});
	it("keeps leap days in full periods but clamps a live cut without shifting March", () => {
		const feb = calendarInsightPeriods("month", "2025-02-11", "2025-03-01")!;
		expect(feb.current.days).toBe(28);
		expect(feb.previous).toMatchObject({ to: "2024-02-29", days: 29 });
		const march = calendarInsightPeriods("year", "2024-02-11", "2024-03-01")!;
		expect(march.current.to).toBe("2024-02-29");
		expect(march.previous.to).toBe("2023-02-28");
		expect(
			calendarInsightPeriods("year", "2024-01-01", "2024-03-02")?.previous.to
		).toBe("2023-03-01");
	});
	it("supports an earlier reference year, an empty first day and no future period", () => {
		expect(
			calendarInsightPeriods("quarter", "2026-12-01", "2026-12-19", 2022)
		).toMatchObject({
			current: { from: "2026-10-01", to: "2026-12-18" },
			previous: { from: "2022-10-01", to: "2022-12-18" },
		});
		expect(
			calendarInsightPeriods("month", "2026-02-14", "2026-02-01")
		).toBeNull();
		expect(() =>
			calendarInsightPeriods("month", "2026-03-01", "2026-02-20")
		).toThrow();
		expect(() =>
			calendarInsightPeriods("year", "2026-01-01", "2026-02-20", 2026)
		).toThrow();
	});
	it.each(["year", "quarter", "month"] as const)(
		"buckets a %s without gaps, duplicate days or extra Saturdays",
		(kind) => {
			const { current } = calendarInsightPeriods(
				kind,
				"2024-02-03",
				"2026-01-01"
			)!;
			const buckets = insightBuckets(current, kind);
			const dates = eachDay(current.from, current.to);
			expect(buckets.flatMap((b) => eachDay(b.from, b.to))).toEqual(dates);
			expect(current.saturdays).toBe(
				dates.filter((d) => weekdayOf(d) === 6).length
			);
			expect(buckets.reduce((n, b) => n + b.saturdays, 0)).toBe(
				current.saturdays
			);
			expect(buckets.length).toBe(
				kind === "year" ? 12 : kind === "quarter" ? 14 : 29
			);
		}
	);
});

it("validates the inclusive read limit, edge Sundays and recovery lookback", () => {
	const year = { from: "2024-01-01", to: "2024-12-31" };
	expect(insightBounds(year, year.to)).toEqual({
		from: "2023-12-17",
		to: "2025-01-15",
		firstWeek: "2023-12-31",
		lastWeek: "2024-12-29",
	});
	expect(insightBounds(year, year.to, "2022-01-01")?.from).toBe("2022-12-31");
	for (const from of ["2023-12-31", "2025-01-01", "2024-02-31", "bad"])
		expect(insightBounds({ ...year, from }, year.to)).toBeNull();
	expect(insightBounds(year, "2024-12-30")).toBeNull();
});
