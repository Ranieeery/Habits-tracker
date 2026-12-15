import {
	lightColors,
	nightColors,
	parseThemePreference,
	resolveTheme,
	type Theme,
	type ThemePreference,
} from "@habits/design-tokens";
import {
	createContext,
	useContext,
	useLayoutEffect,
	useState,
	useSyncExternalStore,
} from "react";

const KEY = "habits.theme";
const QUERY = "(prefers-color-scheme: light)";

function readPreference(): ThemePreference {
	try {
		return parseThemePreference(localStorage.getItem(KEY));
	} catch {
		return "dark";
	}
}

function subscribe(onChange: () => void) {
	const media = window.matchMedia(QUERY);
	media.addEventListener("change", onChange);
	return () => media.removeEventListener("change", onChange);
}

const systemTheme = (): Theme =>
	window.matchMedia(QUERY).matches ? "light" : "dark";

/** Shared by the app shell, settings and toasts, independent of user data. */
export function useAppTheme() {
	const [preference, setPreference] = useState(readPreference);
	const system = useSyncExternalStore(subscribe, systemTheme);
	const theme = resolveTheme(preference, system);

	useLayoutEffect(() => {
		document.documentElement.dataset.theme = theme;
		const meta = document.querySelector<HTMLMetaElement>(
			'meta[name="theme-color"]'
		);
		if (meta)
			meta.content = theme === "light" ? lightColors.bg : nightColors.bg;
	}, [theme]);

	function changeTheme(value: string) {
		const next = parseThemePreference(value);
		setPreference(next);
		try {
			localStorage.setItem(KEY, next);
		} catch {
			// The selection still works for the lifetime of this tab.
		}
	}
	return { preference, theme, changeTheme };
}

export const ThemeContext = createContext<ReturnType<
	typeof useAppTheme
> | null>(null);
export const useTheme = () => useContext(ThemeContext);
