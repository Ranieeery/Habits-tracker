import { screen, waitFor, within } from "@testing-library/react";
import { expect, it } from "vitest";
import {
	defaultRoutes,
	habit,
	json,
	NOW,
	renderApp,
	TODAY,
} from "@/test/harness.tsx";

it("requires a fresh date and explicit confirmation, then retries the same reuse request", async () => {
	const source = habit({
		id: "0199c9a0-1111-7000-8000-000000000001",
		name: "Consulta",
		description: "Levar os exames",
		schedule: { type: "once", date: "2026-09-20" },
		archived_at: NOW - 1000,
	});
	const other = habit({
		...source,
		id: "0199c9a0-1111-7000-8000-000000000002",
		schedule: { type: "once", date: "2026-09-25" },
		archived_at: null,
	});
	const id = "0199c9a0-2222-7000-8000-000000000001";
	let attempts = 0;
	const routes = defaultRoutes({
		"GET /v1/habits": () => json({ habits: [source, other] }),
		"GET /v1/habits/archived-tasks": () =>
			json({
				tasks: [
					{ habit: other, version: 22 },
					{ habit: source, version: 11 },
				],
			}),
		"POST /v1/habits/archived-tasks": () => {
			attempts++;
			if (attempts === 1) throw new TypeError("Response lost");
			return json({ id });
		},
	});
	const { user, requests } = renderApp("/habits", { routes, ids: [id] });
	await user.click(
		await screen.findByRole("button", { name: /Novo hábito|Criar hábito/ })
	);
	const dialog = within(
		await screen.findByRole("dialog", { name: "Criar hábito" })
	);
	const task = dialog.getByRole("radio", { name: "Tarefa" });
	const name = dialog.getByLabelText("Nome");
	expect(
		task.compareDocumentPosition(name) & Node.DOCUMENT_POSITION_FOLLOWING
	).toBeTruthy();
	await user.click(task);
	await user.click(
		dialog.getByRole("button", { name: "Usar tarefa anterior" })
	);
	const search = dialog.getByLabelText("Buscar tarefa anterior");
	expect(search).toHaveFocus();
	await user.type(search, "consúl");
	expect(
		await dialog.findByRole("button", {
			name: "Consulta · 25/09/2026 · Passada",
		})
	).toBeInTheDocument();
	await user.click(
		dialog.getByRole("button", { name: "Consulta · 20/09/2026 · Arquivada" })
	);
	expect(dialog.getByLabelText("Nome")).toHaveValue("Consulta");
	expect(dialog.getByText("Origem: Consulta")).toBeInTheDocument();
	expect(
		dialog.getByRole("button", { name: "Trocar tarefa de origem" })
	).toBeInTheDocument();
	await user.click(
		screen.getByRole("button", { name: /Descrição \(opcional\)/ })
	);
	expect(dialog.getByLabelText("Descrição (opcional)")).toHaveValue(
		"Levar os exames"
	);
	const submit = dialog.getByRole("button", { name: "Criar tarefa" });
	const date = dialog.getByRole("button", { name: /^Em qual data\?/ });
	await user.click(submit);
	expect(date).toHaveFocus();
	expect(date).toHaveAttribute("aria-invalid", "true");
	await user.click(date);
	screen.getByRole("button", { name: "10/10/2026" }).focus();
	await user.keyboard("{ArrowLeft}");
	expect(screen.getByRole("button", { name: "09/10/2026" })).toHaveFocus();
	await user.keyboard("{Enter}");
	await user.click(submit);
	expect(attempts).toBe(0);
	await user.click(dialog.getByRole("button", { name: "Cancelar" }));
	expect(attempts).toBe(0);
	await user.click(submit);
	expect(
		await dialog.findByText(
			/O histórico anterior continua reunido nesta tarefa\./
		)
	).toBeInTheDocument();
	const confirm = dialog.getByRole("button", { name: "Confirmar nova data" });
	await user.click(confirm);
	expect(await dialog.findByText(/Sem conexão/)).toBeInTheDocument();
	await user.click(confirm);
	await waitFor(() =>
		expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
	);
	const postRequests = requests.filter((request) => request.method === "POST");
	expect(
		await Promise.all(postRequests.map((request) => request.json()))
	).toEqual(
		Array.from({ length: 2 }, () => ({
			id,
			name: "Consulta",
			description: "Levar os exames",
			source_id: source.id,
			source_version: 11,
			schedule: { type: "once", date: TODAY },
		}))
	);
});

it("focuses the field rejected by API validation", async () => {
	const routes = defaultRoutes({
		"POST /v1/habits": () =>
			json(
				{
					error: {
						code: "validation_error",
						message: "Invalid request",
						details: [{ path: ["name"] }],
					},
				},
				422
			),
	});
	const { user } = renderApp("/habits", {
		routes,
		ids: ["0199c9a0-2222-7000-8000-000000000001"],
	});
	await user.click(
		await screen.findByRole("button", { name: /Novo hábito|Criar hábito/ })
	);
	const dialog = within(await screen.findByRole("dialog"));
	const name = dialog.getByLabelText("Nome");
	await user.type(name, "Consulta");
	await user.click(dialog.getByRole("button", { name: "Criar" }));
	expect(
		await dialog.findByText("Revise o nome do hábito.")
	).toBeInTheDocument();
	await waitFor(() => expect(name).toHaveFocus());
});
