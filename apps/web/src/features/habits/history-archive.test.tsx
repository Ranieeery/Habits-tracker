import { cleanup, screen, waitFor } from "@testing-library/react";
import { expect, it } from "vitest";
import {
	apiError,
	defaultRoutes,
	habit,
	json,
	renderApp,
} from "@/test/harness.tsx";
const done = habit({
	id: "0199c9a0-1111-7000-8000-000000000001",
	name: "Consulta médica",
	schedule: { type: "once", date: "2026-10-07" },
});
const old = habit({
	id: "0199c9a0-1111-7000-8000-000000000002",
	name: "Consulta antiga",
	archived_at: 1,
});
const habits = () =>
	json({
		habits: [done, old],
		once_completions: [{ habit_id: done.id, date: "2026-10-07" }],
	});
it("changes only the history section and searches across both tabs", async () => {
	const changes: unknown[] = [];
	const { user, requests } = renderApp("/habits", {
		routes: defaultRoutes({
			"GET /v1/habits": habits,
			"PUT /v1/history-archive": async (req) => {
				changes.push(await req.json());
				return json({
					version: changes.length,
					placements: { [done.id]: changes.length === 1 },
				});
			},
		}),
	});
	await user.click(await screen.findByText("Histórico (2)"));
	expect(screen.getByText(done.name)).toBeVisible();
	expect(screen.queryByText(old.name)).toBeNull();
	await user.type(screen.getByRole("searchbox"), "consulta");
	expect(screen.getByText("Busca em Geral e Arquivados")).toBeVisible();
	expect(screen.getByText(old.name)).toBeVisible();
	expect(screen.getByText("Em Arquivados")).toBeVisible();
	await user.clear(screen.getByRole("searchbox"));
	const move = async (name: string) => {
		await user.click(
			await screen.findByRole("button", {
				name: "Mais ações para " + done.name,
			})
		);
		await user.click(await screen.findByRole("menuitem", { name }));
	};
	await move("Mover para Arquivados");
	await user.click(await screen.findByRole("tab", { name: "Arquivados (2)" }));
	expect(screen.getByText(/Concluída em 07/)).toBeVisible();
	await move("Voltar ao Geral");
	await user.click(await screen.findByRole("tab", { name: "Geral (1)" }));
	expect(screen.getByText(done.name)).toBeVisible();
	expect(changes).toEqual([
		{ version: 0, habitId: done.id, archived: true },
		{ version: 1, habitId: done.id, archived: false },
	]);
	expect(requests.filter((r) => r.method === "PATCH")).toHaveLength(0);
});
it("refreshes the archive on version conflict", async () => {
	let stale = true;
	const { user } = renderApp("/habits", {
		routes: defaultRoutes({
			"GET /v1/habits": habits,
			"GET /v1/history-archive": () =>
				json({ version: stale ? 1 : 2, placements: { [done.id]: !stale } }),
			"PUT /v1/history-archive": () => {
				stale = false;
				return apiError(409, "conflict");
			},
		}),
	});
	await user.click(await screen.findByText("Histórico (2)"));
	await user.click(
		await screen.findByRole("button", { name: "Mais ações para " + done.name })
	);
	const move = await screen.findByRole("menuitem", {
		name: "Mover para Arquivados",
	});
	await waitFor(() => expect(move).not.toHaveAttribute("data-disabled"));
	await user.click(move);
	expect(await screen.findByText("Arquivados (2)")).toBeVisible();
});

it("restores this account's history and filters without exposing the search in the URL", async () => {
	const routes = defaultRoutes({ "GET /v1/habits": habits });
	const { user } = renderApp("/habits", { routes });
	await user.click(await screen.findByText("Histórico (2)"));
	await user.click(await screen.findByText("Arquivados (1)"));
	await user.type(screen.getByRole("searchbox"), "Consulta");
	await user.selectOptions(
		screen.getByRole("combobox", { name: "Tipo" }),
		"task"
	);
	cleanup();
	const { router } = renderApp("/habits", { routes });
	expect(await screen.findByRole("searchbox")).toHaveValue("Consulta");
	expect(screen.getByRole("tab", { name: "Arquivados (1)" })).toHaveAttribute(
		"aria-selected",
		"true"
	);
	expect(screen.getByRole("combobox", { name: "Tipo" })).toHaveValue("task");
	expect(router.state.location.href).toBe("/habits");
	cleanup();
	renderApp("/habits", {
		routes,
		user: { name: "Outra", email: "other@example.com", id: "other" },
	});
	expect(
		await screen.findByRole("tab", { name: "Ativos (0)" })
	).toHaveAttribute("aria-selected", "true");
});
