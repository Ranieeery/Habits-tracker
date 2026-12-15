import { describe, expect, it } from "vitest";
import { tailwindV3Preset } from "./tailwind-v3-preset.ts";
import { renderThemeCss } from "./theme-css.ts";
import { lightColors, nightColors, nightFonts } from "./tokens.ts";

import {
	nativeThemeVariables,
	parseThemePreference,
	resolveTheme,
} from "./theme.ts";
type Tree = { readonly [key: string]: string | readonly string[] | Tree };

// Flattens a Tailwind v3 theme section the way Tailwind v4 names CSS vars.
function flatten(tree: Tree, prefix: string): [string, string][] {
	return Object.entries(tree).flatMap(([key, value]) => {
		const name = key === "DEFAULT" ? prefix : `${prefix}-${key}`;
		if (typeof value === "string") return [[name, value] as [string, string]];
		if (Array.isArray(value)) return [[name, value.join(",")]];
		return flatten(value as Tree, name);
	});
}

function v3Vars(): Map<string, string> {
	const { colors, borderRadius, spacing, fontFamily } =
		tailwindV3Preset.theme.extend;
	return new Map([
		...flatten(colors, "--color"),
		...flatten(borderRadius, "--radius"),
		...flatten(spacing, "--spacing"),
		...flatten(fontFamily, "--font"),
	]);
}

function v4Vars(css: string): Map<string, string> {
	const vars = new Map<string, string>();
	for (const match of css.matchAll(/^\t(--[\w-]+):\s+(.+);$/gm)) {
		// `\s+` also takes the line break Prettier puts in long declarations.
		const [, name, value] = match;
		// Font stacks are quoted in CSS; compare the bare family names.
		vars.set(name!, value!.replaceAll('"', "").replaceAll(", ", ","));
	}
	return vars;
}

describe("Tailwind v3 preset and v4 theme", () => {
	const [base, override] = renderThemeCss().split(':root[data-theme="light"]');
	const preset = v3Vars();
	it("shares fonts and dimensions", () => {
		const nonColor = (vars: Map<string, string>) =>
			Object.fromEntries(
				[...vars].filter(([key]) => !key.startsWith("--color-"))
			);
		expect(nonColor(preset)).toEqual(nonColor(v4Vars(base!)));
		expect(preset.get("--font-display")).toBe(nightFonts.display.join(","));
	});
	it.each([
		[nightColors, base],
		[lightColors, override],
	] as const)(
		"maps all colors to the same RGB values in both apps (%#)",
		(palette, css) => {
			const expected = flatten(palette, "--color-night");
			const native = nativeThemeVariables(palette);
			const colors = (vars: Map<string, string>) =>
				[...vars].filter(([key]) => key.startsWith("--color-"));
			expect(colors(v4Vars(css!))).toEqual(expected);
			expect(colors(preset)).toEqual(
				expected.map(([name]) => [
					name,
					"rgb(var(" + name + ") / <alpha-value>)",
				])
			);
			for (const [key, value] of expected) {
				expect(value).toMatch(/^#[0-9a-f]{6}$/);
				expect(native[key]).toBe(
					value
						.slice(1)
						.match(/../g)!
						.map((channel) => parseInt(channel, 16))
						.join(" ")
				);
			}
		}
	);
	it("defaults to dark and only follows the OS on request", () => {
		for (const value of [null, undefined, "dark", "auto", {}])
			expect(parseThemePreference(value)).toBe("dark");
		for (const mode of ["light", "dark"] as const) {
			expect(resolveTheme(parseThemePreference("system"), mode)).toBe(mode);
			expect(resolveTheme(parseThemePreference("light"), mode)).toBe("light");
			expect(resolveTheme("dark", mode)).toBe("dark");
		}
	});
});
