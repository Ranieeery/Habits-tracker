import {
	parseThemePreference,
	type ThemePreference,
} from "@habits/design-tokens";
import Storage from "expo-sqlite/kv-store";

// Device preference, separate from the signed-in user's sync database.
const KEY = "habits.theme";

export function readTheme(): ThemePreference {
	try {
		return parseThemePreference(Storage.getItemSync(KEY));
	} catch {
		return "dark";
	}
}

export function saveTheme(preference: ThemePreference): boolean {
	try {
		Storage.setItemSync(KEY, preference);
		return true;
	} catch {
		return false;
	}
}
