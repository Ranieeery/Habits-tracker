import { buildYearGrid } from "@habits/core";
import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderInRouter, TODAY } from "@/test/harness.tsx";
import { HeatmapGrid } from "./heatmap-grid.tsx";
import { nextCellIndex, scrollLeftFor } from "./heatmap-utils.ts";

// TODAY = Friday 2026-10-09.
const grid = buildYearGrid({
	year: 2026,
	today: TODAY,
	summary: [
		{ date: "2026-10-05", completed: 1, possible: 1 },
		{ date: "2026-10-06", completed: 0, possible: 2 },
		{ date: TODAY, completed: 1, possible: 2 },
	],
});

const cellLink = (date: string) =>
	document.querySelector<HTMLElement>(`[data-date="${date}"]`)!;
const tooltip = () => document.querySelector("[data-heatmap-tooltip]");

function reduceMotion(reduce: boolean) {
	vi.spyOn(window, "matchMedia").mockImplementation(
		(query: string) =>
			({
				matches: reduce && query.includes("reduce"),
				media: query,
				addEventListener: () => {},
				removeEventListener: () => {},
			}) as unknown as MediaQueryList
	);
}

afterEach(() => {
	vi.restoreAllMocks();
});

describe("HeatmapGrid", () => {
	it("is a named grid with one row per weekday and one cell per week", async () => {
		await renderInRouter(<HeatmapGrid grid={grid} />);
		const table = screen.getByRole("grid", { name: "Histórico de 2026" });
		// Counted with selectors: role queries over ~370 cells are slow in
		// jsdom and time out when the whole monorepo runs its tests at once.
		const rows = [...table.querySelectorAll<HTMLElement>("[role=row]")];
		expect(rows).toHaveLength(7);
		for (const row of rows) {
			expect(row.querySelectorAll("[role=rowheader]")).toHaveLength(1);
			expect(row.querySelectorAll("[role=gridcell]")).toHaveLength(53);
		}
		expect(within(rows[1]!).getByRole("rowheader")).toHaveTextContent(
			"segunda-feira"
		);
	});

	it("has a single tab stop, on today", async () => {
		await renderInRouter(<HeatmapGrid grid={grid} />);
		const stops = document.querySelectorAll("a[data-date][tabindex='0']");
		expect([...stops]).toEqual([cellLink(TODAY)]);
		expect(cellLink(TODAY)).toHaveAttribute("aria-current", "date");
	});

	it("flags the current week's column", async () => {
		await renderInRouter(<HeatmapGrid grid={grid} />);
		const current = document.querySelectorAll("[data-current-week]");
		expect(current).toHaveLength(7);
		for (const cell of current) {
			expect(cell).toHaveAttribute("data-col", String(grid.today_week_index));
		}
	});

	it("scrolls the current week into view on mount", async () => {
		vi.spyOn(HTMLElement.prototype, "offsetLeft", "get").mockImplementation(
			function (this: HTMLElement) {
				return this.hasAttribute("data-current-week") ? 2000 : 0;
			}
		);
		vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(32);
		vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(400);
		const setScroll = vi.spyOn(Element.prototype, "scrollLeft", "set");

		await renderInRouter(<HeatmapGrid grid={grid} />);

		expect(setScroll).toHaveBeenCalledWith(
			scrollLeftFor({ offsetLeft: 2000, offsetWidth: 32 }, 400)
		);
	});

	it("labels the months where they start", async () => {
		await renderInRouter(<HeatmapGrid grid={grid} />);
		for (const month of ["jan", "fev", "out", "dez"]) {
			expect(screen.getByText(month)).toBeInTheDocument();
		}
	});

	it("moves by week with ←/→ and by day with ↑/↓, never into the future", async () => {
		await renderInRouter(<HeatmapGrid grid={grid} />);
		const user = userEvent.setup();
		act(() => cellLink(TODAY).focus());

		await user.keyboard("{ArrowLeft}");
		expect(cellLink("2026-10-02")).toHaveFocus();
		await user.keyboard("{ArrowUp}");
		expect(cellLink("2026-10-01")).toHaveFocus();
		await user.keyboard("{ArrowDown}{ArrowRight}");
		expect(cellLink(TODAY)).toHaveFocus();

		// Saturday and the next weeks have not happened yet.
		await user.keyboard("{ArrowRight}");
		expect(cellLink(TODAY)).toHaveFocus();
		await user.keyboard("{ArrowDown}");
		expect(cellLink(TODAY)).toHaveFocus();
	});

	it("goes along the weekday with Home/End and moves the tab stop", async () => {
		await renderInRouter(<HeatmapGrid grid={grid} />);
		const user = userEvent.setup();
		act(() => cellLink(TODAY).focus());

		await user.keyboard("{Home}");
		// The first Friday of 2026.
		expect(cellLink("2026-01-02")).toHaveFocus();
		expect(cellLink("2026-01-02")).toHaveAttribute("tabindex", "0");
		expect(cellLink(TODAY)).toHaveAttribute("tabindex", "-1");
		await user.keyboard("{End}");
		expect(cellLink(TODAY)).toHaveFocus();
	});

	it("shows the day and the ratio in a tooltip on focus and on hover", async () => {
		await renderInRouter(<HeatmapGrid grid={grid} />);
		const user = userEvent.setup();

		act(() => cellLink(TODAY).focus());
		expect(tooltip()).toHaveTextContent("sexta-feira, 9 de outubro (hoje)");
		expect(tooltip()).toHaveTextContent("1 de 2 hábitos (50%)");
		expect(tooltip()).toHaveAttribute("aria-hidden", "true");

		await user.hover(cellLink("2026-10-05"));
		expect(tooltip()).toHaveTextContent("segunda-feira, 5 de outubro");
		expect(tooltip()).toHaveTextContent("1 de 1 hábito (100%)");
		await user.hover(cellLink("2026-10-03"));
		expect(tooltip()).toHaveTextContent("Nenhum hábito previsto");
	});

	describe("lens", () => {
		const lens = () =>
			document.querySelector<HTMLElement>("[data-heatmap-lens]");
		const glides = () =>
			lens()!.className.includes("motion-safe:transition-[transform,opacity]");

		// Cell offsets inside the scroller: 10-05 at x=300, today at x=500.
		function mockLayout() {
			vi.spyOn(HTMLElement.prototype, "offsetLeft", "get").mockImplementation(
				function (this: HTMLElement) {
					const at: Record<string, number> = {
						"2026-10-05": 300,
						[TODAY]: 500,
					};
					return at[this.dataset.date ?? ""] ?? 0;
				}
			);
			vi.spyOn(HTMLElement.prototype, "offsetTop", "get").mockReturnValue(64);
			vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(28);
		}

		it("is one ring that follows the pointer and fades out on leaving", async () => {
			reduceMotion(false);
			mockLayout();
			await renderInRouter(<HeatmapGrid grid={grid} />);
			const user = userEvent.setup();
			expect(lens()).toBeNull();

			await user.hover(cellLink("2026-10-05"));
			expect(lens()).toHaveAttribute("data-visible");
			expect(lens()).toHaveAttribute("aria-hidden", "true");
			expect(lens()!.style.transform).toBe("translate(297px, 61px)");
			expect(lens()!.style.width).toBe("34px");
			// Appearing: placed at once, no glide from an old spot.
			expect(glides()).toBe(false);

			await user.hover(cellLink(TODAY));
			expect(lens()!.style.transform).toBe("translate(497px, 61px)");
			// Moving between cells: it glides.
			expect(glides()).toBe(true);
			expect(document.querySelectorAll("[data-heatmap-lens]")).toHaveLength(1);

			// The gap between cells (the row itself) keeps it in place.
			await user.hover(document.querySelector<HTMLElement>("[role=row]")!);
			expect(lens()).toHaveAttribute("data-visible");
			expect(lens()!.style.transform).toBe("translate(497px, 61px)");

			await user.unhover(screen.getByRole("grid"));
			expect(lens()).not.toHaveAttribute("data-visible");
			expect(tooltip()).not.toHaveAttribute("data-visible");
		});

		it("marks keyboard focus too", async () => {
			mockLayout();
			await renderInRouter(<HeatmapGrid grid={grid} />);
			act(() => cellLink(TODAY).focus());
			expect(lens()).toHaveAttribute("data-visible");
			expect(lens()!.style.transform).toBe("translate(497px, 61px)");
		});

		it("never glides with prefers-reduced-motion", async () => {
			reduceMotion(true);
			mockLayout();
			await renderInRouter(<HeatmapGrid grid={grid} />);
			const user = userEvent.setup();
			await user.hover(cellLink("2026-10-05"));
			await user.hover(cellLink(TODAY));
			expect(lens()!.style.transform).toBe("translate(497px, 61px)");
			expect(glides()).toBe(false);
		});

		it("leaves the cells without motion of their own", async () => {
			await renderInRouter(<HeatmapGrid grid={grid} />);
			for (const link of document.querySelectorAll("a[data-date]")) {
				expect(link.className).not.toMatch(/scale|transition/);
			}
		});
	});

	it("plays the entrance sweep", async () => {
		reduceMotion(false);
		await renderInRouter(<HeatmapGrid grid={grid} />);
		expect(screen.getByRole("grid")).toHaveAttribute("data-animate");
	});

	it("has no entrance animation with prefers-reduced-motion", async () => {
		reduceMotion(true);
		await renderInRouter(<HeatmapGrid grid={grid} />);
		expect(screen.getByRole("grid")).not.toHaveAttribute("data-animate");
	});

	it("ends the sweep on the first interaction", async () => {
		reduceMotion(false);
		await renderInRouter(<HeatmapGrid grid={grid} />);
		const user = userEvent.setup();
		await user.pointer({ keys: "[MouseLeft]", target: cellLink("2026-10-01") });
		expect(screen.getByRole("grid")).not.toHaveAttribute("data-animate");
	});
});

describe("nextCellIndex", () => {
	// Two weeks; the last three days of the second week are not reachable.
	const navigable = [
		...Array<boolean>(7).fill(true),
		true,
		true,
		true,
		true,
		false,
		false,
		false,
	];

	it("steps a day or a week and stays at the edges", () => {
		expect(nextCellIndex(navigable, 8, "ArrowLeft")).toBe(1);
		expect(nextCellIndex(navigable, 1, "ArrowLeft")).toBeNull();
		expect(nextCellIndex(navigable, 7, "ArrowUp")).toBe(6);
		expect(nextCellIndex(navigable, 10, "ArrowDown")).toBeNull();
		expect(nextCellIndex(navigable, 5, "ArrowRight")).toBeNull();
		expect(nextCellIndex(navigable, 3, "Enter")).toBeNull();
	});

	it("goes to the first or last reachable day of the weekday", () => {
		expect(nextCellIndex(navigable, 9, "Home")).toBe(2);
		expect(nextCellIndex(navigable, 2, "End")).toBe(9);
		expect(nextCellIndex(navigable, 5, "End")).toBeNull();
	});

	it("does not scroll past the start for early weeks", () => {
		expect(scrollLeftFor({ offsetLeft: 50, offsetWidth: 32 }, 400)).toBe(0);
	});
});

it("keeps the selected day visible when the grid narrows", async () => {
	let resize = () => {};
	class Observer {
		constructor(callback: () => void) {
			resize = callback;
		}
		observe() {}
		disconnect() {}
	}
	vi.stubGlobal("ResizeObserver", Observer);
	try {
		await renderInRouter(<HeatmapGrid grid={grid} selectedDate="2026-10-05" />);
		const container = screen.getByRole("grid").parentElement!;
		const cell = cellLink("2026-10-05");
		Object.defineProperty(container, "clientWidth", { value: 280 });
		vi.spyOn(container, "getBoundingClientRect").mockReturnValue(
			new DOMRect(0, 0, 280, 420)
		);
		vi.spyOn(cell, "getBoundingClientRect").mockReturnValue(
			new DOMRect(300, 0, 44, 44)
		);
		container.scrollLeft = 0;
		resize();
		expect(container.scrollLeft).toBeGreaterThan(0);
		expect(cell).toHaveAttribute("tabindex", "0");
	} finally {
		vi.unstubAllGlobals();
	}
});
