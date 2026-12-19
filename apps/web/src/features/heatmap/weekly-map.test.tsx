import { screen, within, waitFor } from "@testing-library/react";
import { it, expect } from "vitest";
import { defaultRoutes, json, renderApp, TODAY } from "@/test/harness.tsx";

it("filters weekly activity without creating a daily grade", async () => {
	const habit_id = "0199c9a0-1111-7000-8000-000000000001";
	const goal_version_id = "0199c9a0-1111-7000-8000-000000000002";
	const week_start = "2026-10-04";
	const { user, requests } = renderApp("/", {
		routes: defaultRoutes({
			"GET /v1/sync/weekly/pull": () =>
				json({
					protocol: 1,
					weekly_version: 1,
					facts_seq: 3,
					cursor: "w1.3.0",
					has_more: false,
					routines: [
						{
							id: habit_id,
							name: "Nadar",
							description: "",
							start_date: week_start,
							sort_key: "",
							lifecycle: { end_date: null, pauses: [] },
							archived_at: null,
							deleted_at: null,
							created_at: 1,
							updated_at: 1,
							revision: 2,
							quick_step: null,
							history: [
								{
									id: goal_version_id,
									effective_date: week_start,
									goal: { type: "duration", step: 15, target: 45 },
								},
							],
						},
					],
					entries: [
						{
							delta: 15,
							mutation: {
								type: "weekly.add",
								habit_id,
								goal_version_id,
								mutation_id: "0199c9a0-1111-7000-8000-000000000003",
								week_start,
								date: TODAY,
								created_at: 1,
								amount: 15,
							},
						},
					],
				}),
		}),
	});
	const cell = () =>
		document.querySelector('[data-heat-cell][data-date="' + TODAY + '"]');
	const filter = await screen.findByRole("button", {
		name: "Filtrar por hábito",
	});
	await waitFor(() =>
		expect(cell()).toHaveAccessibleName(/nenhum hábito previsto.*Nadar.*15 min/)
	);
	await user.click(filter);
	const dialog = within(
		await screen.findByRole("dialog", { name: "Filtrar o mapa por hábito" })
	);
	await user.click(
		dialog.getByRole("checkbox", { name: /Nadar.*Meta semanal/ })
	);
	expect(cell()).toHaveAttribute("data-state", "recorded");
	expect(cell()).toHaveAccessibleName(/Nadar.*15 min/);
	expect(cell()).not.toHaveAccessibleName(/%|previsto/);
	expect(screen.getByText(/Dias com registro · Nadar · 1/)).toBeInTheDocument();
	expect(
		requests.some((r) => r.url.includes("summary") && r.url.includes(habit_id))
	).toBe(false);
	await user.click(dialog.getByRole("button", { name: "Limpar" }));
	expect(cell()).toHaveAttribute("data-state", "empty");
}, 15000);
