import { describe, it, expect } from "vitest";
import { detailHref, detailPeriod, matchingRows } from "./detail-model.ts";

describe("habit evolution navigation", () => {
	const today = "2026-12-15";
	it("keeps the Insights period and encodes only the identifier and range", () => {
		for (const weeks of [4, 12] as const) {
			expect(detailHref("a/b", weeks)).toBe(
				"/habit/evolution/a%2Fb?weeks=" + weeks
			);
			expect(detailPeriod({ weeks: String(weeks) }, today)).toBe(weeks);
		}
	});
	it("preserves a valid map window", () => {
		const period = { from: "2026-12-01", to: today };
		expect(detailHref("abc", period)).toBe(
			"/habit/evolution/abc?from=2026-12-01&to=2026-12-15"
		);
		expect(detailPeriod(period, today)).toEqual(period);
	});
	it("ignores malformed, future and oversized ranges", () => {
		for (const range of [
			{ from: "bad", to: today },
			{ from: today, to: "2026-12-16" },
			{ from: "2024-01-01", to: today },
		]) {
			expect(detailPeriod(range, today)).toBe(4);
		}
	});
	it("searches by name without changing list order", () => {
		const rows = [
			{ habit: { name: "Água" } },
			{ habit: { name: "Ler" } },
			{ habit: { name: "Beber água" } },
		];
		expect(matchingRows(rows, "AGUA")).toEqual([rows[0], rows[2]]);
		expect(matchingRows(rows, "  ")).toBe(rows);
	});
});
