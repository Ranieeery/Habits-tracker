import {
	fontFamily,
	nightColors,
	nightFonts,
	radius,
	spacing,
} from "./tokens.ts";

import { colorEntries } from "./theme.ts";

// Tailwind accepts flattened names, including the bare name for DEFAULT.
const dynamicColors = Object.fromEntries(
	colorEntries(nightColors).map(([name]) => [
		name.slice("--color-".length),
		`rgb(var(${name}) / <alpha-value>)`,
	])
);

export const tailwindV3Preset = {
	theme: {
		extend: {
			colors: dynamicColors,
			borderRadius: radius,
			spacing,
			fontFamily: { ...fontFamily, display: nightFonts.display },
		},
	},
};

export default tailwindV3Preset;
