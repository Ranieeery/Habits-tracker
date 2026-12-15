import { describe, expect, it } from "vitest";
import { nightColors, lightColors, HEATMAP_LEVELS } from "./tokens.ts";

function luminance(hex: string): number {
	const [r, g, b] = [1, 3, 5].map((i) => {
		const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
		return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
	}) as [number, number, number];
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
	const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [
		number,
		number,
	];
	return (hi + 0.05) / (lo + 0.05);
}

const TEXT = 4.5;
const UI = 3;

describe.each([
	["dark", nightColors],
	["light", lightColors],
] as const)("%s palette", (mode, n) => {
	const surfaces = {
		bg: n.bg,
		surface: n.surface.DEFAULT,
		raised: n.surface.raised,
		overlay: n.surface.overlay,
	};

	it.each(Object.entries(surfaces))("text on %s", (_, surface) => {
		for (const text of [n.foreground, n.muted, n.subtle, n.accent.text]) {
			expect(contrast(text, surface), text).toBeGreaterThanOrEqual(TEXT);
		}
		for (const state of [
			n.success.DEFAULT,
			n.danger.DEFAULT,
			n.warning.DEFAULT,
		]) {
			expect(contrast(state, surface), state).toBeGreaterThanOrEqual(TEXT);
		}
	});

	it("text and icons on the accent (primary button, chosen chip)", () => {
		expect(contrast(n.accent.on, n.accent.hover)).toBeGreaterThanOrEqual(TEXT);
		expect(contrast(n.accent.on, n.accent.DEFAULT)).toBeGreaterThanOrEqual(
			TEXT
		);
	});

	it("the check icon on a checked box", () => {
		expect(contrast(n.bg, n.success.DEFAULT)).toBeGreaterThanOrEqual(TEXT);
	});

	it("state text on its own surface", () => {
		expect(
			contrast(n.success.DEFAULT, n.success.surface)
		).toBeGreaterThanOrEqual(TEXT);
		expect(contrast(n.danger.DEFAULT, n.danger.surface)).toBeGreaterThanOrEqual(
			TEXT
		);
		expect(
			contrast(n.warning.DEFAULT, n.warning.surface)
		).toBeGreaterThanOrEqual(TEXT);
	});

	it.each(Object.entries(surfaces))(
		"controls and focus on %s",
		(_, surface) => {
			for (const ui of [
				n.border.control,
				n.accent.DEFAULT,
				n.accent.hover,
				n.accent.text,
				n.foreground,
			])
				expect(contrast(ui, surface), ui).toBeGreaterThanOrEqual(UI);
		}
	);
	it("has six distinct, ordered heatmap levels", () => {
		const levels = Object.values(n.heat);
		expect(levels).toHaveLength(HEATMAP_LEVELS);
		levels.slice(1).forEach((color, i) => {
			const prev = levels[i]!;
			expect(luminance(color) > luminance(prev)).toBe(mode === "dark");
			expect(contrast(color, prev)).toBeGreaterThanOrEqual(1.25);
		});
	});
	// 2.14.0: the dashed outline of the heatmap's preview days is its only
	// shape (no fill), so it must reach 3:1 on the page and on the panels.
	it("the preview cells' dashed outline", () => {
		expect(contrast(n.subtle, n.bg)).toBeGreaterThanOrEqual(UI);
		expect(contrast(n.subtle, n.surface.DEFAULT)).toBeGreaterThanOrEqual(UI);
	});
});
