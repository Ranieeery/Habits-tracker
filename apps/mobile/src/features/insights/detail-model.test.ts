import { describe, it, expect } from "vitest";
import {
	detailHref,
	detailPeriod,
	matchingRows,
	selectedPoint,
} from "./detail-model.ts";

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
	it("distinguishes a partial month from an identical year or quarter", () => {
		const window = { from: "2026-01-01", to: "2026-01-02" };
		for (const kind of ["month", "quarter", "year"] as const) {
			const period = { ...window, kind };
			expect(detailHref("abc", period)).toBe(
				"/habit/evolution/abc?from=2026-01-01&to=2026-01-02&kind=" + kind
			);
			expect(detailPeriod(period, today)).toEqual(period);
		}
		expect(detailPeriod({ ...window, kind: "other" }, today)).toEqual(window);
	});
	it("refreshes the selected point after a correction without mixing units", () => {
		const range = { from: "2026-12-01", to: "2026-12-07" };
		const edited = {
			...range,
			label: "Semana",
			text: "40 min",
			ratio: 0.5,
			notes: [],
		};
		const compliance = {
			id: "planned",
			title: "Cumprimento",
			summary: "",
			notes: [],
			points: [],
		};
		const values = [
			{
				...compliance,
				id: "pages",
				points: [{ ...edited, text: "20 páginas" }],
			},
			{ ...compliance, id: "minutes", points: [edited] },
		];
		const selection = { ...range, series: "minutes" };
		expect(selectedPoint({ compliance, values }, selection)).toBe(edited);
		expect(
			selectedPoint({ compliance, values: values.slice(0, 1) }, selection)
		).toBeNull();
		expect(selectedPoint({ compliance, values }, null)).toBeNull();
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
