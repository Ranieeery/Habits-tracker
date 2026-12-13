import {
	lightColors,
	nativeThemeVariables,
	nightColors,
	resolveTheme,
	type ThemeColors,
	type ThemePreference,
} from "@habits/design-tokens";
import {
	DarkTheme,
	DefaultTheme,
	ThemeProvider as NavigationThemeProvider,
} from "expo-router";
import { StatusBar } from "expo-status-bar";
import { vars } from "nativewind";
import { createContext, type ReactNode, use, useState } from "react";
import { useColorScheme, View } from "react-native";
import { readTheme, saveTheme } from "./theme-storage.ts";

function createTheme(base: typeof DarkTheme, palette: ThemeColors) {
	return {
		palette,
		variables: vars(nativeThemeVariables(palette)),
		navigation: {
			...base,
			colors: {
				background: palette.bg,
				card: palette.bg,
				border: palette.border.DEFAULT,
				text: palette.foreground,
				primary: palette.accent.text,
				notification: palette.danger.DEFAULT,
			},
		},
	};
}

const themes = {
	dark: createTheme(DarkTheme, nightColors),
	light: createTheme(DefaultTheme, lightColors),
};

const PaletteContext = createContext<ThemeColors>(nightColors);
const PreferenceContext = createContext<{
	preference: ThemePreference;
	select: (value: ThemePreference) => boolean;
} | null>(null);

export function usePalette(): ThemeColors {
	return use(PaletteContext);
}

export function useThemePreference() {
	const context = use(PreferenceContext);
	if (!context) throw new Error("Missing ThemeProvider");
	return context;
}

export function ThemeProvider({ children }: { children: ReactNode }) {
	const [preference, setPreference] = useState(readTheme);
	const system = useColorScheme();
	const mode = resolveTheme(preference, system === "light" ? "light" : "dark");
	const { variables, navigation, palette } = themes[mode];
	function select(value: ThemePreference) {
		setPreference(value);
		return saveTheme(value);
	}

	return (
		<PreferenceContext value={{ preference, select }}>
			<PaletteContext value={palette}>
				<NavigationThemeProvider value={navigation}>
					{/* NativeWind variables follow React context, including native Modal children. */}
					<View
						className="flex-1"
						style={[variables, { backgroundColor: palette.bg }]}
					>
						<StatusBar style={mode === "dark" ? "light" : "dark"} />
						{children}
					</View>
				</NavigationThemeProvider>
			</PaletteContext>
		</PreferenceContext>
	);
}
