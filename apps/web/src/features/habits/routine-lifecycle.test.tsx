import {
	CreateHabitRequest,
	type Habit,
	type ReuseArchivedTaskRequest,
	UpdateHabitRequest,
} from "@habits/contracts";
import { screen, waitFor, within } from "@testing-library/react";
import { expect, it } from "vitest";
import {
	apiError,
	defaultRoutes,
	habit,
	json,
	NOW,
	renderApp,
	TODAY,
} from "@/test/harness.tsx";

const read = habit({ id: "0199c9a0-1111-7000-8000-000000000001", name: "Ler" });
const run = habit({
	id: "0199c9a0-1111-7000-8000-000000000002",
	name: "Correr",
});
const task = habit({
	id: "0199c9a0-1111-7000-8000-000000000003",
	name: "Pagar",
	schedule: { type: "once", date: TODAY },
});

function setup(input: Habit[], failOnce?: string) {
	let items = input;
	const requests: { id: string; body: UpdateHabitRequest }[] = [];
	const routes = defaultRoutes({
		"GET /v1/habits": () =>
			json({ habits: items, schedule_history_supported: true }),
	});
	for (const item of items) {
		routes[`PATCH /v1/habits/${item.id}`] = async (request) => {
			const body = UpdateHabitRequest.parse(await request.json());
			requests.push({ id: item.id, body });
			if (item.id === failOnce) {
				failOnce = undefined;
				return apiError(409, "conflict");
			}
			const { archived, ...fields } = body;
			items = items.map((h) =>
				h.id !== item.id
					? h
					: {
							...h,
							...fields,
							...(archived !== undefined && {
								archived_at: archived ? NOW : null,
								lifecycle: archived
									? { cancelled: true, pauses: [], end_date: null }
									: undefined,
							}),
						}
			);
			return json({ habit: items.find((h) => h.id === item.id) });
		};
	}
	const { user } = renderApp("/habits", { routes });
	return { requests, user };
}

const button = (name: string | RegExp) => screen.findByRole("button", { name });

it("creates a bounded routine and rejects a zero-day duration", async () => {
	let created: CreateHabitRequest | undefined;
	const routes = defaultRoutes({
		"POST /v1/habits": async (request) => {
			created = CreateHabitRequest.parse(await request.json());
			return json({ habit: habit({ ...created, id: read.id }) }, 201);
		},
	});
	const { user } = renderApp("/habits", { routes });
	await user.click(await button("Novo hábito"));
	await user.type(await screen.findByLabelText("Nome"), "Ler");
	await user.click(screen.getByRole("radio", { name: "Por duração" }));
	const field = screen.getByLabelText("Duração em dias");
	await user.type(field, "0");
	await user.click(await button("Criar"));
	expect(field).toHaveFocus();
	expect(created).toBeUndefined();
	await user.clear(field);
	await user.type(field, "7");
	expect(screen.getByText("Até 15/10/2026, inclusive.")).toBeVisible();
	await user.click(await button("Criar"));
	await waitFor(() =>
		expect(created?.lifecycle).toEqual({ end_date: "2026-10-15", pauses: [] })
	);
});

it("requires explicit confirmation before correcting historical dates from management", async () => {
	const { requests, user } = setup([read]);
	await user.click(await button("Editar Ler"));
	await user.click(await button("sábado"));
	await user.click(
		screen.getByRole("radio", { name: "Corrigir desde o início" })
	);
	await user.click(await button("Salvar"));
	expect(requests).toEqual([]);
	await user.click(await button("Confirmar correção"));
	await waitFor(() =>
		expect(requests[0]?.body.schedule_edit).toMatchObject({
			effective_from: read.start_date,
			expected_schedule: read.schedule,
			expected_history: [],
		})
	);
});
it("extends an ended routine without rewriting the days off", async () => {
	const lifecycle = { end_date: "2026-10-04", pauses: [] };
	const { requests, user } = setup([{ ...read, lifecycle }]);
	await user.click(await screen.findByText("Histórico (1)"));
	await user.click(await button("Mais ações para Ler"));
	await user.click(
		await screen.findByRole("menuitem", { name: "Prorrogar rotina" })
	);
	await user.click(await button(/^Último dia/));
	await user.click(await button("17/10/2026"));
	await user.click(await button("Salvar"));
	await user.click(await screen.findByText("Ativos (1)"));
	expect(await screen.findByText("Até 17/10/2026")).toBeVisible();
	expect(requests[0]?.body).toMatchObject({
		expected_lifecycle: lifecycle,
		lifecycle: {
			end_date: "2026-10-17",
			pauses: [{ start_date: "2026-10-05", resume_date: TODAY }],
		},
	});
});

it("pauses until the selected day, resumes early and ends today", async () => {
	const { requests, user } = setup([read]);
	for (const label of ["Pausar rotina", "Retomar rotina", "Encerrar rotina"]) {
		await user.click(await button("Mais ações para Ler"));
		await user.click(await screen.findByRole("menuitem", { name: label }));
		if (label === "Pausar rotina") {
			await user.click(await button(/^Retomar em/));
			await user.click(await button("12/10/2026"));
		}
		await user.click(await button(label));
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
		if (label === "Pausar rotina")
			expect(
				await screen.findByText("Pausada · Retoma em 12/10/2026")
			).toBeVisible();
		if (label === "Retomar rotina")
			await waitFor(() => expect(screen.queryByText(/Pausada ·/)).toBeNull());
	}
	expect(await screen.findByText("Até 09/10/2026")).toBeVisible();
	const paused = {
		end_date: null,
		pauses: [{ start_date: TODAY, resume_date: "2026-10-12" }],
	};
	const open = { end_date: null, pauses: [] };
	expect(requests.map((r) => r.body)).toEqual([
		{ expected_lifecycle: null, lifecycle: paused },
		{ expected_lifecycle: paused, lifecycle: open },
		{ expected_lifecycle: open, lifecycle: { end_date: TODAY, pauses: [] } },
	]);
});

it("keeps only failed vacation updates selected for retry", async () => {
	const { requests, user } = setup([read, task, run], run.id);
	await user.click(await button("Ações coletivas"));
	await user.click(
		await screen.findByRole("menuitem", { name: "Modo férias" })
	);
	const dialog = within(await screen.findByRole("dialog"));
	expect(dialog.getAllByRole("checkbox")).toHaveLength(2);
	for (const item of dialog.getAllByRole("checkbox")) await user.click(item);
	await user.click(await button("Pausar selecionadas"));
	expect(await dialog.findByText(/Pausadas: 1. Correr/)).toBeVisible();
	await waitFor(() =>
		expect(dialog.getByRole("checkbox", { name: "Correr" })).toBeEnabled()
	);
	expect(dialog.getByRole("checkbox", { name: "Correr" })).toBeChecked();
	expect(dialog.getByRole("checkbox", { name: /Ler/ })).toBeDisabled();
	await user.click(await button("Pausar selecionadas"));
	await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
	expect(requests.map((r) => r.id)).toEqual([read.id, run.id, run.id]);
});

it("cancels and reopens the same task", async () => {
	const { requests, user } = setup([task]);
	await user.click(await button("Cancelar tarefa Pagar"));
	await user.click(await screen.findByText("Histórico (1)"));
	await user.click(await button("Reabrir tarefa"));
	await user.click(await screen.findByText("Ativos (1)"));
	expect(await button("Cancelar tarefa Pagar")).toBeVisible();
	expect(requests).toEqual([
		{ id: task.id, body: { archived: true } },
		{ id: task.id, body: { archived: false } },
	]);
});

it("offers Fazer novamente for a completed one-off on its own day", async () => {
	const routes = defaultRoutes({
		"GET /v1/habits": () => json({ habits: [task] }),
		"GET /v1/day": () =>
			json({
				date: TODAY,
				possible_habits: [task],
				completed_habit_ids: [task.id],
			}),
	});
	const { user } = renderApp("/habits", { routes });
	await user.click(await screen.findByText("Histórico (1)"));
	await user.click(await button("Mais ações para Pagar"));
	expect(
		await screen.findByRole("menuitem", { name: "Fazer novamente" })
	).toBeVisible();
});

it("schedules another linked task from its past card", async () => {
	const previous = { ...task, archived_at: NOW };
	let reuse: ReuseArchivedTaskRequest | undefined;
	const routes = defaultRoutes({
		"GET /v1/habits": () => json({ habits: [previous] }),
		"GET /v1/habits/archived-tasks": () =>
			json({ tasks: [{ habit: previous, version: 9 }] }),
		"POST /v1/habits/archived-tasks": async (request) => {
			reuse = (await request.json()) as ReuseArchivedTaskRequest;
			return json({ id: reuse.id });
		},
	});
	const { user } = renderApp("/habits", { routes });
	await user.click(await screen.findByText("Histórico (1)"));
	await user.click(await screen.findByRole("tab", { name: /Arquivados/ }));
	await user.click(await button("Mais ações para Pagar"));
	await user.click(
		await screen.findByRole("menuitem", { name: "Fazer novamente" })
	);
	expect(await screen.findByText("Origem: Pagar")).toBeVisible();
	expect(screen.queryByText("Término")).toBeNull();
	await user.click(await button(/^Em qual data/));
	await user.click(await button("12/10/2026"));
	await user.click(await button("Criar tarefa"));
	await user.click(await button("Confirmar nova data"));
	await waitFor(() =>
		expect(reuse).toMatchObject({
			source_id: previous.id,
			source_version: 9,
			schedule: { type: "once", date: "2026-10-12" },
		})
	);
	expect(reuse?.id).not.toBe(previous.id);
});

it("explains cancellation on hover and archiving on keyboard focus without changing data", async () => {
	const { user, requests } = setup([task, read]);
	const cancel = await button("Cancelar tarefa Pagar");
	await user.hover(cancel);
	expect(await screen.findByRole("tooltip")).toHaveTextContent(
		"Cancelar tarefa"
	);
	expect(screen.getByRole("tooltip")).toHaveTextContent(
		"reabrir a tarefa no Histórico"
	);
	await user.keyboard("{Escape}");
	expect(screen.queryByRole("tooltip")).toBeNull();
	await user.unhover(cancel);
	(await button("Editar Ler")).focus();
	await user.tab();
	expect(await button("Arquivar Ler")).toHaveFocus();
	expect(await screen.findByRole("tooltip")).toHaveTextContent("desarquivar");
	expect(requests).toHaveLength(0);
});
