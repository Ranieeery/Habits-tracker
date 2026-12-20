import { describe, it, expect } from "vitest";
import { reviewPeriod } from "@habits/core";
import { reviewDayLabel } from "./review-label.ts";

describe("weekly review on device", () => {
	it("distinguishes a real zero from unscheduled, current and future days for TalkBack", () => {
		const today = "2026-12-15";
		expect(reviewDayLabel("2026-12-13", today, "0/2")).toContain("0 de 2");
		expect(reviewDayLabel("2026-12-14", today, "—")).toContain("Sem previsão");
		expect(reviewDayLabel(today, today, "—")).toContain(
			"Hoje, fora do balanço"
		);
		expect(reviewDayLabel("2026-12-16", today, "—")).toContain("Dia futuro");
	});
	it("opens the last closed week and only reads through today on the live page", () => {
		const today = "2026-12-15";
		const last = reviewPeriod(today);
		expect(last.current).toEqual({ from: "2026-12-06", to: "2026-12-12" });
		expect(last.next).toBe("current");
		const live = reviewPeriod(today, last.next!);
		expect(live.current).toEqual({ from: "2026-12-13", to: today });
		expect(live.next).toBeNull();
		expect(live.previous).toBe(last.current.from);
	});

	it("follows Sunday rollover and keeps previously selected weeks stable", () => {
		expect(reviewPeriod("2026-12-19", "current").week.from).toBe("2026-12-13");
		expect(reviewPeriod("2026-12-20", "current").current).toEqual({
			from: "2026-12-20",
			to: "2026-12-20",
		});
		expect(reviewPeriod("2026-12-20", "2026-12-06").current.from).toBe(
			"2026-12-06"
		);
	});

	it("cannot navigate to an unsupported week or past today after a time zone change", () => {
		expect(reviewPeriod("2026-12-15", "1970-01-04").previous).toBeNull();
		expect(reviewPeriod("2026-12-19", "2026-12-20").current.to).toBe(
			"2026-12-19"
		);
	});
});
