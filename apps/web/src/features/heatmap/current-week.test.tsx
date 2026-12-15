import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { CurrentWeek } from "./current-week.tsx";

it("shows the calendar week across years and opens a past day or future preview", async () => {
	const user = userEvent.setup();
	const onSelect = vi.fn();
	render(
		<CurrentWeek
			today="2026-01-02"
			selected="2025-12-31"
			earliest="2025-12-29"
			previous={[{ date: "2025-12-31", completed: 2, possible: 3 }]}
			current={[
				{ date: "2026-01-02", completed: 0, possible: 3 },
				{ date: "2026-01-03", completed: 0, possible: 2 },
			]}
			onSelect={onSelect}
		/>
	);
	const week = within(screen.getByRole("group", { name: "Nesta semana" }));
	expect(week.getAllByRole("button")).toHaveLength(7);
	const unavailable = week.getByRole("button", {
		name: /domingo, 28 de dezembro/,
	});
	expect(unavailable).toBeDisabled();
	await user.click(unavailable);
	expect(onSelect).not.toHaveBeenCalled();
	const selected = week.getByRole("button", { pressed: true });
	expect(selected).toHaveTextContent(/31.*67%/);
	expect(
		week.getByRole("button", { name: /1 de janeiro, nenhum hábito previsto/ })
	).toHaveTextContent("—");
	const today = week.getByRole("button", { current: "date" });
	expect(today).toHaveAccessibleName(/hoje.*0 de 3/);
	expect(today).toHaveTextContent("0%");
	const preview = week.getByRole("button", {
		name: /sábado, 3 de janeiro, prévia/,
	});
	expect(preview).toHaveTextContent("—");
	await user.click(selected);
	await user.click(preview);
	expect(onSelect.mock.calls).toEqual([["2025-12-31"], ["2026-01-03"]]);
});

it("distinguishes missing summaries from empty days when a new week begins", () => {
	render(
		<CurrentWeek
			today="2026-12-27"
			selected="2026-12-20"
			earliest="2026-01-01"
			onSelect={vi.fn()}
		/>
	);
	expect(screen.getByRole("button", { current: "date" })).toHaveAccessibleName(
		/domingo.*progresso indisponível/
	);
	expect(screen.queryByRole("button", { pressed: true })).toBeNull();
	expect(screen.getAllByRole("button", { name: /prévia/ })).toHaveLength(6);
	expect(
		screen.getByRole("button", { name: /2 de janeiro, prévia/ })
	).toBeEnabled();
});
