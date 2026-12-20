import { screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import {
	habit,
	defaultRoutes,
	TIME_ZONE,
	TODAY,
	USER,
	json,
	renderApp,
} from "@/test/harness.tsx";

const action = "Comparar com outro ano";
function setup(start = "2024-01-01", old = false) {
	const habits = [
		habit({ id: USER.id, name: "Meditar", start_date: start }),
		habit({
			id: "0199c9a0-0000-7000-8000-000000000002",
			name: "Ler",
			start_date: start,
		}),
	];
	const reads: string[] = [];
	const { user } = renderApp("/", {
		routes: defaultRoutes({
			"GET /v1/habits": () => json({ habits }),
			"GET /v1/insights/range": (request) => {
				const params = new URL(request.url).searchParams;
				const from = params.get("from"),
					to = params.get("to");
				reads.push(from + "/" + to);
				return old
					? json({}, 404)
					: json({
							facts: {
								habits,
								completions: [],
								reschedules: [],
								merges: [],
								weeklyRoutines: [],
								weeklyEntries: [],
								goalEntries: [],
								goalStates: [],
							},
							from,
							to,
							user_id: USER.id,
							today: TODAY,
							timezone: TIME_ZONE,
							facts_seq: 1,
							organization_version: 0,
							has_more: false,
						});
			},
		}),
	});
	return { user, reads };
}
it("compares equivalent map periods and keeps the selected day, filter and period", async () => {
	const { user, reads } = setup();
	await user.click(
		await screen.findByRole("button", { name: "Filtrar por hábito" })
	);
	await user.click(await screen.findByRole("checkbox", { name: "Meditar" }));
	await user.keyboard("{Escape}");
	await user.click(screen.getByRole("button", { name: "Mês" }));
	const past = screen
		.getByRole("grid")
		.querySelector<HTMLElement>('[data-date="2026-10-08"]')!;
	await user.click(past);
	const trigger = await screen.findByRole("button", { name: action });
	expect(reads).toEqual([]);
	await user.click(trigger);
	const dialog = within(await screen.findByRole("dialog", { name: action }));
	const year = await dialog.findByRole("combobox", {
		name: "Ano de referência",
	});
	expect(year).toHaveValue("2025");
	const details = await dialog.findAllByText("Composição");
	expect(reads).toEqual(["2026-10-01/2026-10-08", "2025-10-01/2025-10-08"]);
	await user.click(details[0]!);
	expect(dialog.queryByText(/Ler/)).toBeNull();
	expect(dialog.getAllByText(/Meditar/)[0]).toBeVisible();
	await user.selectOptions(year, "2024");
	await dialog.findAllByText("Composição");
	expect(reads.at(-1)).toBe("2024-10-01/2024-10-08");
	await user.click(
		dialog.getByRole("button", { name: "Limpar filtro da comparação" })
	);
	expect(dialog.getAllByText(/Ler/).length).toBeGreaterThan(0);
	await user.keyboard("{Escape}");
	expect(trigger).toHaveFocus();
	expect(past.closest("[aria-selected]")).toHaveAttribute(
		"aria-selected",
		"true"
	);
	expect(screen.getByRole("button", { name: "Mês" })).toHaveAttribute(
		"aria-pressed",
		"true"
	);
	expect(
		screen.getByRole("button", { name: "Ver evolução de Meditar" })
	).toBeVisible();
}, 15000);
it("leaves the map available when there is no earlier year", async () => {
	const { user, reads } = setup("2026-01-01");
	await user.click(await screen.findByRole("button", { name: action }));
	const dialog = within(await screen.findByRole("dialog", { name: action }));
	await dialog.findByText(/histórico|anterior/i);
	expect(dialog.queryByRole("combobox")).toBeNull();
	expect(reads).toEqual([]);
	await user.keyboard("{Escape}");
	expect(screen.getByRole("button", { name: action })).toHaveFocus();
});
it("explains a missing report endpoint without blocking the original map", async () => {
	const { user } = setup("2024-01-01", true);
	await user.click(await screen.findByRole("button", { name: action }));
	await screen.findByText(/comparação exige uma atualização/);
	await user.keyboard("{Escape}");
	expect(screen.getByRole("button", { name: action })).toBeVisible();
});
