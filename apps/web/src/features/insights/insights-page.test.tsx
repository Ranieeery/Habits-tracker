import { screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { defaultRoutes, habit, json, renderApp } from "@/test/harness.tsx";

it("shows separate totals through yesterday and changes period without more requests", async () => {
	const routine = habit({
		id: "0199c9a0-1111-7000-8000-000000000001",
		name: "Ler",
	});
	const task = habit({
		id: "0199c9a0-1111-7000-8000-000000000002",
		name: "Enviar",
		schedule: { type: "once", date: "2026-10-08" },
	});
	const { user, requests } = renderApp("/insights", {
		routes: defaultRoutes({
			"GET /v1/insights": () =>
				json({
					habits: [routine, task],
					completions: [
						{ habit_id: routine.id, date: "2026-10-08", deleted_at: null },
						{ habit_id: task.id, date: "2026-10-08", deleted_at: null },
					],
					reschedules: [],
				}),
		}),
	});
	const routines = (await screen.findByRole("heading", { name: "Rotinas" }))
		.parentElement!;
	expect(within(routines).getByText("Ler")).toBeInTheDocument();
	expect(within(routines).getByText("4% · 1 de 28")).toBeInTheDocument();
	expect(
		within(routines).getByText("4 pontos percentuais a mais")
	).toBeVisible();
	expect(screen.getByText("100% · 1 de 1")).toBeInTheDocument();
	await user.click(screen.getByRole("button", { name: "12 semanas" }));
	expect(within(routines).getByText("1 ponto percentual a mais")).toBeVisible();
	expect(within(routines).getByText("1% · 1 de 84")).toBeInTheDocument();
	expect(
		requests.filter((r) => new URL(r.url).pathname.endsWith("/v1/insights"))
	).toHaveLength(1);
});

it("coalesces same-day completions under the principal task", async () => {
	const first = habit({
		id: "0199c9a0-1111-7000-8000-000000000001",
		name: "Consulta",
		start_date: "2026-10-08",
	});
	const second = habit({
		...first,
		id: "0199c9a0-1111-7000-8000-000000000002",
		schedule: { type: "once", date: "2026-10-08" },
	});
	const habits = [first, second];
	renderApp("/insights", {
		routes: defaultRoutes({
			"GET /v1/insights": () =>
				json({
					habits,
					reschedules: [],
					completions: habits.map((h) => ({
						habit_id: h.id,
						date: "2026-10-08",
						deleted_at: null,
					})),
				}),
			"GET /v1/desktop-organization": () =>
				json({
					version: 1,
					classifications: { [first.id]: "task", [second.id]: "task" },
					merges: [
						{
							id: "0199c9a0-1111-7000-8000-000000000003",
							effectiveDate: "2026-10-09",
							startDate: "2026-10-08",
							primaryId: first.id,
							sourceIds: [second.id],
						},
					],
				}),
		}),
	});
	const tasks = (await screen.findByRole("heading", { name: "Tarefas" }))
		.parentElement!;
	expect(within(tasks).getAllByText("Consulta")).toHaveLength(1);
	expect(within(tasks).getByText("100% · 1 de 1")).toBeInTheDocument();
});
