import { habit } from "@/test/harness.tsx";
import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { WeekStrip } from "./week-strip.tsx";

it("keeps the selected date visible when the strip shrinks", () => {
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
		render(
			<WeekStrip
				today="2026-10-09"
				selected="2026-10-08"
				earliest="2026-01-01"
				current={[]}
				filteredHabit={habit({
					id: "0199c9a0-1111-7000-8000-000000000001",
					name: "Ler",
					start_date: "2026-01-01",
					lifecycle: {
						end_date: null,
						pauses: [{ start_date: "2026-10-08", resume_date: "2026-10-09" }],
					},
				})}
				onSelect={() => {}}
			/>
		);
		const strip = screen.getByRole("group", { name: "Últimos 7 dias" });
		const selected = screen.getByRole("button", { pressed: true });
		expect(selected).toHaveAccessibleName(/rotina pausada/);
		vi.spyOn(strip, "getBoundingClientRect").mockReturnValue(
			new DOMRect(0, 0, 270, 80)
		);
		vi.spyOn(selected, "getBoundingClientRect").mockReturnValue(
			new DOMRect(240, 0, 44, 80)
		);
		resize();
		expect(strip.scrollLeft).toBe(14);
	} finally {
		vi.unstubAllGlobals();
	}
});
