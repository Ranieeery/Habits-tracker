import { beforeEach, describe, expect, it, vi } from "vitest";
import Storage from "expo-sqlite/kv-store";
import { readTheme, saveTheme } from "./theme-storage.ts";

vi.mock("expo-sqlite/kv-store", () => ({
	default: { getItemSync: vi.fn(), setItemSync: vi.fn() },
}));

describe("device theme preference", () => {
	beforeEach(() => vi.resetAllMocks());

	it.each(["dark", "light", "system"] as const)(
		"restores %s on the same device",
		(value) => {
			const data = new Map<string, string>();
			vi.mocked(Storage.setItemSync).mockImplementation((key, stored) => {
				data.set(key, String(stored));
			});
			vi.mocked(Storage.getItemSync).mockImplementation(
				(key) => data.get(key) ?? null
			);
			expect(readTheme()).toBe("dark");
			expect(saveTheme(value)).toBe(true);
			expect(readTheme()).toBe(value);
		}
	);

	it("starts in dark mode even when storage is unavailable", () => {
		vi.mocked(Storage.getItemSync).mockImplementation(() => {
			throw new Error();
		});
		vi.mocked(Storage.setItemSync).mockImplementation(() => {
			throw new Error();
		});
		expect(readTheme()).toBe("dark");
		expect(saveTheme("system")).toBe(false);
	});
});
