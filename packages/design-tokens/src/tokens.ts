// Canonical design tokens (hex), the single source for the web (Tailwind v4
// theme, theme-css.ts) and the mobile (Tailwind v3 preset for NativeWind).
// Keys named DEFAULT map to the bare name (e.g. `bg-night-accent`).

// The night-* utility names are stable across themes. Native assets keep
// using the original dark palette independently of the UI preference.
export const nightColors = {
	bg: "#0a0911", // near-black with a violet tint
	surface: {
		DEFAULT: "#13111c", // panels
		raised: "#1c1928", // hover, raised cards
		overlay: "#262234", // tooltip, popovers
	},
	border: {
		DEFAULT: "#2c2939", // subtle dividers
		strong: "#403c53", // empty heatmap cells
		control: "#77728c", // boundaries of empty inputs and checkboxes
	},
	foreground: "#f2f0f9", // 17.6:1 on bg
	muted: "#b1aec3", // 9.2:1 on bg
	subtle: "#8c89a0", // 5.9:1 on bg: month/weekday labels, legend
	accent: {
		DEFAULT: "#8456e8", // primary button, switch on (UI, 4.2:1 on bg)
		hover: "#8050df",
		text: "#bba7ff", // links, focus ring, active nav (9.5:1 on bg)
		on: "#ffffff", // text on `accent` (4.7:1; foreground would be 4.2)
	},
	glow: "#7c49e3", // page glow and level 4-5 cells, always with alpha
	heat: {
		0: "#1b1827", // nothing done (outlined with border-strong)
		1: "#392863",
		2: "#583b9c",
		3: "#7952d4",
		4: "#9978f5",
		5: "#bba7ff",
	},
	success: {
		DEFAULT: "#4fce74", // 9.8:1 on bg
		surface: "#0d2814",
	},
	danger: {
		DEFAULT: "#fd7273", // 7.4:1 on bg, 6.3:1 on its surface
		surface: "#371112",
	},
	warning: {
		DEFAULT: "#fabb41",
		surface: "#311d03",
	},
} as const;

type PaletteShape<T> = {
	readonly [K in keyof T]: T[K] extends string ? string : PaletteShape<T[K]>;
};
export type ThemeColors = PaletteShape<typeof nightColors>;

// In daylight a stronger day is darker, preserving the order of emphasis.
export const lightColors = {
	bg: "#f8f7fc",
	surface: { DEFAULT: "#ffffff", raised: "#f0edf8", overlay: "#f5f3fc" },
	border: { DEFAULT: "#ddd9e9", strong: "#c5bed9", control: "#827c95" },
	foreground: "#201932",
	muted: "#58536b",
	subtle: "#68637b",
	accent: {
		DEFAULT: "#6741c7",
		hover: "#5730b8",
		text: "#6032bd",
		on: "#ffffff",
	},
	glow: "#cdb8fc",
	heat: {
		0: "#efecf7",
		1: "#d7ccf8",
		2: "#b59bed",
		3: "#9167df",
		4: "#7044c4",
		5: "#4a2494",
	},
	success: { DEFAULT: "#167244", surface: "#e3f7eb" },
	danger: { DEFAULT: "#ba2846", surface: "#ffebee" },
	warning: { DEFAULT: "#8c5306", surface: "#fff2d9" },
} as const satisfies ThemeColors;

export const nightFonts = {
	// Web: self-hosted (fontsource), Latin subset only; see
	// apps/web/src/styles.css. The mobile loads static TTFs under its own
	// family names (apps/mobile/src/ui/fonts.ts), so it does not use this
	// stack (`font-display`) directly.
	display: [
		"Bricolage Grotesque Variable",
		"ui-sans-serif",
		"system-ui",
		"sans-serif",
	],
} as const;

/** Number of heatmap intensity levels, including level 0. */
export const HEATMAP_LEVELS = 6;

export const radius = {
	sm: "6px",
	md: "8px", // heatmap cells, checkboxes, buttons
	lg: "12px", // progress bar
	xl: "16px", // dialogs, popovers
} as const;

export const fontFamily = {
	sans: ["Inter", "ui-sans-serif", "system-ui", "sans-serif"],
} as const;

/** Minimum touch target on mobile, in density-independent pixels. */
export const TOUCH_TARGET_MIN = 44;

// Only named sizes; the Tailwind default scale covers the rest of the layout.
export const spacing = {
	touch: `${TOUCH_TARGET_MIN}px`, // e.g. min-h-touch, min-w-touch
} as const;
