import type {
	ConfirmDesktopTaskMergeRequest,
	DesktopOrganization,
	DesktopTaskMergePreviewRequest,
	UpdateDesktopOrganizationRequest,
} from "@habits/contracts";
import { screen, waitFor, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { defaultRoutes, habit, json, renderApp } from "@/test/harness.tsx";

const activeId = "0199c9a0-4444-7000-8000-000000000001";
const archivedId = "0199c9a0-4444-7000-8000-000000000002";
const mergeId = "0199c9a0-4444-7000-8000-000000000003";
const path = "/v1/desktop-organization";

it("classifies an archived item, previews a merge, and restores the source when undone", async () => {
	const items = [
		habit({
			id: activeId,
			name: "Entregar documentos",
			schedule: { type: "once", date: "2026-10-12" },
		}),
		habit({
			id: archivedId,
			name: "Conferir comprovantes",
			archived_at: 1,
		}),
	];
	let organization: DesktopOrganization = {
		version: 0,
		classifications: {},
		merges: [],
	};
	const preview = {
		primaryId: activeId,
		sourceIds: [archivedId],
		version: 1,
		syncVersion: 3,
		effectiveDate: "2026-10-09",
		startDate: "2026-01-01",
		impact: {
			fromYear: 2026,
			throughYear: 2026,
			before: { possible: 3, completed: 2 },
			after: { possible: 2, completed: 1 },
		},
		historicalCompletedDates: ["2026-10-02", "2026-10-04"],
		historicalAddedDates: ["2026-10-04"],
	};
	const routes = defaultRoutes({
		"GET /v1/habits": () => json({ habits: items }),
		[`GET ${path}`]: () => json(organization),
		[`PUT ${path}`]: async (request) => {
			const update = (await request.json()) as UpdateDesktopOrganizationRequest;
			expect(update.version).toBe(organization.version);
			organization = {
				...organization,
				...update,
				version: update.version + 1,
			};
			return json(organization);
		},
		[`POST ${path}/merge-preview`]: async (request) => {
			const selection =
				(await request.json()) as DesktopTaskMergePreviewRequest;
			expect(selection).toEqual({
				primaryId: activeId,
				sourceIds: [archivedId],
			});
			return json(preview);
		},
		[`POST ${path}/merges`]: async (request) => {
			const merge = (await request.json()) as ConfirmDesktopTaskMergeRequest;
			expect(merge).toEqual({ ...preview, id: mergeId });
			organization = {
				...organization,
				version: organization.version + 1,
				merges: [
					{
						id: mergeId,
						primaryId: activeId,
						sourceIds: [archivedId],
						effectiveDate: preview.effectiveDate,
						startDate: "2026-01-01",
					},
				],
			};
			return json(organization);
		},
		[`DELETE ${path}/merges/${mergeId}`]: (request) => {
			expect(new URL(request.url).searchParams.get("version")).toBe("2");
			organization = { ...organization, version: 3, merges: [] };
			return json(organization);
		},
	});
	const { user } = renderApp("/habits", { routes, ids: [mergeId] });

	await user.click(await screen.findByText("Histórico (1)"));
	await user.click(await screen.findByRole("tab", { name: /Arquivados/ }));
	await user.click(
		await screen.findByRole("button", {
			name: "Mais ações para Conferir comprovantes",
		})
	);
	await user.click(
		screen.getByRole("menuitem", { name: "Classificar como tarefa" })
	);
	await waitFor(() =>
		expect(organization.classifications[archivedId]).toBe("task")
	);
	await user.click(screen.getByRole("button", { name: "Ações coletivas" }));
	await waitFor(() =>
		expect(screen.getByRole("menuitem", { name: "Unir tarefas" })).toBeEnabled()
	);

	await user.click(screen.getByRole("menuitem", { name: "Unir tarefas" }));
	const dialog = screen.getByRole("dialog");
	await user.click(
		within(dialog).getByRole("checkbox", { name: /Entregar documentos/ })
	);
	await user.click(
		within(dialog).getByRole("checkbox", { name: /Conferir comprovantes/ })
	);
	await user.click(
		within(dialog).getByRole("radio", { name: /Entregar documentos/ })
	);
	await user.click(
		within(dialog).getByRole("button", { name: "Prévia da união" })
	);
	const review = await within(dialog).findByRole("heading", {
		name: "Revisar união",
	});
	expect(review).toBeVisible();
	expect(
		within(dialog).getByText("Novos dias concluídos na principal")
			.nextElementSibling
	).toHaveTextContent("1");
	await user.click(within(dialog).getByText("Datas adicionadas"));
	expect(within(dialog).getByText("04/10/2026")).toBeVisible();
	expect(organization.merges).toEqual([]);

	await user.click(
		within(dialog).getByRole("button", { name: "Confirmar união" })
	);
	await waitFor(() => expect(organization.merges).toHaveLength(1));
	await user.click(screen.getByText("Ativos (1)"));
	expect(
		screen.getByRole("button", { name: "Editar Entregar documentos" })
	).toBeVisible();
	await user.click(
		screen.getByRole("button", { name: "Mais ações para Entregar documentos" })
	);
	await user.click(screen.getByRole("menuitem", { name: "Desfazer união" }));
	await user.click(await screen.findByText("Histórico (1)"));
	await user.click(await screen.findByRole("tab", { name: /Arquivados/ }));
	expect(await screen.findByText("Conferir comprovantes")).toBeVisible();
	expect(organization.classifications[archivedId]).toBe("task");
}, 15000);

it("shows the surviving source and its undo action when the principal was deleted", async () => {
	const source = habit({
		id: archivedId,
		name: "Conferir comprovantes",
		schedule: { type: "once", date: "2026-10-12" },
	});
	const { user } = renderApp("/habits", {
		routes: defaultRoutes({
			"GET /v1/habits": () => json({ habits: [source] }),
			[`GET ${path}`]: () =>
				json({
					version: 1,
					classifications: {},
					merges: [
						{
							id: mergeId,
							primaryId: activeId,
							sourceIds: [archivedId],
							effectiveDate: "2026-10-09",
							startDate: "2026-01-01",
						},
					],
				} satisfies DesktopOrganization),
		}),
	});
	await user.click(
		await screen.findByRole("button", {
			name: "Mais ações para Conferir comprovantes",
		})
	);
	expect(
		screen.getByRole("menuitem", { name: "Desfazer união" })
	).toBeEnabled();
});

it("pins an automatic task and restores its default without repeating the current category", async () => {
	const item = habit({
		id: activeId,
		name: "Pagar conta",
		schedule: { type: "once", date: "2026-10-09" },
	});
	let org: DesktopOrganization = {
		version: 0,
		classifications: {},
		merges: [],
	};
	const routes = defaultRoutes({
		"GET /v1/habits": () => json({ habits: [item] }),
		[`GET ${path}`]: () => json(org),
		[`PUT ${path}`]: async (request) => {
			const update = (await request.json()) as UpdateDesktopOrganizationRequest;
			org = { ...org, ...update, version: org.version + 1 };
			return json(org);
		},
	});
	const { user } = renderApp("/habits", { routes });
	const open = async () =>
		user.click(
			await screen.findByRole("button", { name: "Mais ações para Pagar conta" })
		);
	await open();
	expect(await screen.findByText("Tarefa · Automática")).toBeVisible();
	expect(screen.queryByText("Classificar como tarefa")).toBeNull();
	expect(screen.getByText("Classificar como rotina")).toBeVisible();
	await user.click(screen.getByText("Fixar classificação atual"));
	await waitFor(() => expect(org.classifications[activeId]).toBe("task"));
	await open();
	expect(await screen.findByText("Tarefa · Manual")).toBeVisible();
	expect(screen.queryByText("Classificar como tarefa")).toBeNull();
	expect(screen.queryByText("Fixar classificação atual")).toBeNull();
	await user.click(screen.getByText("Restaurar classificação automática"));
	await waitFor(() => expect(org.classifications).toEqual({}));
	await open();
	expect(await screen.findByText("Tarefa · Automática")).toBeVisible();
});

it("keeps actionable dates active and searches completed linked occurrences without merging names", async () => {
	const ids = [activeId, archivedId, mergeId];
	const items = ids.map((id, i) =>
		habit({
			id,
			name: i === 1 ? "Revisão médica" : "Consulta",
			schedule: { type: "once", date: "2026-10-08" },
			start_date: "2026-10-08",
		})
	);
	const { user } = renderApp("/habits", {
		routes: defaultRoutes({
			"GET /v1/habits": () =>
				json({
					habits: items,
					once_completions: [{ habit_id: archivedId, date: "2026-10-08" }],
				}),
			"GET /v1/day": () =>
				json({
					date: "2026-10-09",
					possible_habits: [],
					completed_habit_ids: [],
					overdue: [
						{ habit: items[0], since: "2026-10-08", completed_today: false },
					],
				}),
			[`GET ${path}`]: () =>
				json({
					version: 1,
					classifications: {},
					merges: [
						{
							id: "0199c9a0-4444-7000-8000-000000000005",
							primaryId: activeId,
							sourceIds: [archivedId],
							effectiveDate: "2026-10-09",
							startDate: "2026-10-08",
						},
					],
				}),
		}),
	});
	expect(await screen.findByText("Atrasada")).toBeVisible();
	await user.click(screen.getByRole("tab", { name: "Histórico (2)" }));
	await user.type(screen.getByRole("searchbox"), "revisao");
	await user.selectOptions(screen.getByLabelText("Tipo"), "task");
	await user.selectOptions(screen.getByLabelText("Situação"), "completed");
	expect(screen.getByText("1 resultado")).toBeVisible();
	await user.click(screen.getByText("Ocorrências vinculadas (1)"));
	expect(
		within(
			screen.getByText("Ocorrências vinculadas (1)").closest("details")!
		).getByText(/Concluída em 08\/10\/2026/)
	).toBeVisible();
	await user.selectOptions(screen.getByLabelText("Tipo"), "routine");
	expect(screen.getByText("Nenhum resultado")).toBeVisible();
	await user.click(screen.getByRole("button", { name: "Limpar filtros" }));
	expect(
		within(
			screen.getByRole("list", { name: "Histórico de hábitos" })
		).getByText("Expirada")
	).toBeVisible();
});
