import { lightColors, nightColors } from "@habits/design-tokens";
import { act, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderApp } from "@/test/harness.tsx";

const root = document.documentElement;
const selectTheme = () => screen.findByRole("combobox", { name: "Tema" });

afterEach(() => {
	delete root.dataset.theme;
	document.querySelector('meta[name="theme-color"]')?.remove();
});

describe("local theme", () => {
	it("defaults to dark and changes only the browser preference", async () => {
		const meta = document.createElement("meta");
		meta.name = "theme-color";
		document.head.append(meta);
		const { user, requests } = renderApp("/settings");
		const select = await selectTheme();
		expect(select).toHaveValue("dark");
		expect(meta.content).toBe(nightColors.bg);
		await user.selectOptions(select, "light");
		expect(root.dataset.theme).toBe("light");
		expect(meta.content).toBe(lightColors.bg);
		expect(localStorage.getItem("habits.theme")).toBe("light");
		expect(requests.some((r) => r.method === "PATCH")).toBe(false);
	});

	it("restores system mode and follows changes until a fixed choice", async () => {
		localStorage.setItem("habits.theme", "system");
		const media = Object.assign(new EventTarget(), { matches: true });
		const original = window.matchMedia;
		vi.spyOn(window, "matchMedia").mockImplementation((query) =>
			query === "(prefers-color-scheme: light)"
				? (media as MediaQueryList)
				: original(query)
		);
		const { user } = renderApp("/settings");
		const select = await selectTheme();
		expect(select).toHaveValue("system");
		expect(root.dataset.theme).toBe("light");
		act(() => {
			media.matches = false;
			media.dispatchEvent(new Event("change"));
		});
		expect(root.dataset.theme).toBe("dark");
		await user.selectOptions(select, "dark");
		act(() => {
			media.matches = true;
			media.dispatchEvent(new Event("change"));
		});
		expect(root.dataset.theme).toBe("dark");
	});

	it("allows temporary changes when storage is blocked", async () => {
		vi.spyOn(Storage.prototype, "getItem").mockImplementation((key) => {
			if (key === "habits.theme")
				throw new DOMException("Blocked", "SecurityError");
			return null;
		});
		vi.spyOn(Storage.prototype, "setItem").mockImplementation((key) => {
			if (key === "habits.theme")
				throw new DOMException("Blocked", "SecurityError");
		});
		const { user } = renderApp("/settings");
		const select = await selectTheme();
		expect(select).toHaveValue("dark");
		await user.selectOptions(select, "light");
		expect(root.dataset.theme).toBe("light");
	});
});
