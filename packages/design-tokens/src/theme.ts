import type { ThemeColors } from "./tokens.ts";

export type Theme = "dark" | "light";
export type ThemePreference = Theme | "system";

export function parseThemePreference(value: unknown): ThemePreference {
	return value === "light" || value === "system" ? value : "dark";
}

export function resolveTheme(
	preference: ThemePreference,
	system: Theme
): Theme {
	return preference === "system" ? system : preference;
}

type ColorTree = { readonly [key: string]: string | ColorTree };

export function colorEntries(
	tree: ColorTree,
	prefix = "--color-night"
): [string, string][] {
	return Object.entries(tree).flatMap(([key, value]) => {
		const name = key === "DEFAULT" ? prefix : `${prefix}-${key}`;
		return typeof value === "string"
			? [[name, value] as [string, string]]
			: colorEntries(value, name);
	});
}

// NativeWind uses space-separated RGB channels so /opacity utilities still work.
export function nativeThemeVariables(
	palette: ThemeColors
): Record<string, string> {
	return Object.fromEntries(
		colorEntries(palette).map(([name, hex]) => [
			name,
			[1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)).join(" "),
		])
	);
}
