import { screen, waitFor, within } from "@testing-library/react";
import { expect, it } from "vitest";
import {
	defaultRoutes,
	json,
	renderApp,
	TODAY,
	USER,
} from "@/test/harness.tsx";
import {
	WeeklyPushRequest,
	type WeeklyMutation,
	type WeeklyProgressEntry,
	type WeeklyRoutine,
} from "@habits/contracts";
import { applyWeeklyProgress, startOfWeek } from "@habits/core";

it("reorders only active weekly routines", async () => {
	const { user, written } = setup("/habits", { ...routine, sort_key: "a0" }, [
		{
			...routine,
			sort_key: "a1",
			name: "Ler",
			id: "0199c9a0-0000-7000-8000-000000000001",
		},
	]);
	await user.click(await screen.findByRole("button", { name: "Descer Nadar" }));
	await waitFor(() =>
		expect(written).toMatchObject([
			{
				type: "weekly.update",
				habit_id: USER.id,
				changes: { sort_key: expect.any(String) },
			},
		])
	);
});

const sunday = startOfWeek(TODAY);
const routine: WeeklyRoutine = {
	id: USER.id,
	name: "Nadar",
	description: "",
	start_date: sunday,
	lifecycle: { end_date: null, pauses: [] },
	created_at: 1,
	updated_at: 1,
	archived_at: null,
	deleted_at: null,
	revision: 1,
	quick_step: null,
	sort_key: "",
	history: [
		{ id: USER.id, effective_date: sunday, goal: { type: "days", target: 1 } },
	],
};
function setup(path = "/", initial = routine, extra: WeeklyRoutine[] = []) {
	const written: WeeklyMutation[] = [];
	const entries: WeeklyProgressEntry[] = [];
	const routes = defaultRoutes({
		"GET /v1/sync/weekly/pull": () =>
			json({
				protocol: 1,
				weekly_version: 1,
				cursor: "a" + written.length,
				facts_seq: 1 + written.length,
				routines: [initial, ...extra],
				entries,
				has_more: false,
			}),
		"POST /v1/sync/weekly/push": async (req) => {
			const { mutation: m } = WeeklyPushRequest.parse(await req.json());
			written.push(m);
			if ("week_start" in m) {
				const result = applyWeeklyProgress(
					{ habit: initial, history: initial.history, today: TODAY },
					entries,
					m
				);
				if (result.status === "accepted") entries.push(result.entry);
			}
			return json({
				protocol: 1,
				weekly_version: 1,
				status: "applied",
				mutation_id: m.mutation_id,
				revision: written.length + 1,
			});
		},
	});
	return { ...renderApp(path, { routes }), written };
}
it("marks a weekly day, leaves daily counts alone and reverses exactly that entry", async () => {
	const { user, written, requests } = setup();
	await user.click(await screen.findByRole("button", { name: "Marcar hoje" }));
	await screen.findByText(/Meta atingida/);
	expect(screen.queryByRole("button", { name: "Marcar hoje" })).toBeNull();
	await user.click(await screen.findByRole("button", { name: "Desfazer" }));
	await screen.findByRole("button", { name: "Marcar hoje" });
	expect(written).toMatchObject([
		{ type: "weekly.mark", date: TODAY },
		{ type: "weekly.reverse", entry_id: written[0]!.mutation_id },
	]);
	expect(requests.filter((r) => r.method === "PUT")).toHaveLength(0);
});
it("edits a weekly routine without overwriting its existing version", async () => {
	const { user, written } = setup("/habits");
	await user.click(await screen.findByRole("button", { name: "Nadar" }));
	await user.click(
		await screen.findByRole("button", { name: "Editar rotina" })
	);
	const edit = within(
		await screen.findByRole("dialog", { name: "Editar meta semanal" })
	);
	await user.type(edit.getByLabelText("Nome"), " cedo");
	await user.click(edit.getByRole("button", { name: "Salvar" }));
	await waitFor(() =>
		expect(written).toMatchObject([
			{ type: "weekly.update", changes: { name: "Nadar cedo" } },
		])
	);
});
it("creates from frequency while keeping draft values across modes", async () => {
	const { user, written } = setup("/habits");
	await user.click(await screen.findByRole("button", { name: "Novo hábito" }));
	await user.click(await screen.findByRole("button", { name: /^Frequência/ }));
	await user.click(
		screen.getByRole("button", { name: "Meta semanal flexível" })
	);
	const form = within(
		await screen.findByRole("dialog", { name: "Meta semanal flexível" })
	);
	await user.type(form.getByLabelText("Nome"), "Estudar");
	await user.click(form.getByText("Duração"));
	await user.type(form.getByLabelText("Horas"), "2");
	await user.click(form.getByText("Sessões"));
	await user.click(form.getByText("Duração"));
	await user.click(form.getByRole("button", { name: "Criar rotina" }));
	await waitFor(() =>
		expect(written).toMatchObject([
			{
				type: "weekly.create",
				name: "Estudar",
				version: { goal: { type: "duration", target: 120 } },
			},
		])
	);
});
it("opens an older day read-only until explicit unlock", async () => {
	const { user } = setup();
	await user.click(await screen.findByRole("button", { name: "Nadar" }));
	const detail = within(await screen.findByRole("dialog", { name: "Nadar" }));
	await user.click(detail.getByRole("button", { name: /domingo/i }));
	expect(detail.queryByText("Marcar")).toBeNull();
	await user.click(detail.getByText("Editar este dia"));
	expect(detail.getByText("Marcar")).toBeVisible();
});
it("asks before a second session and keeps undo inside the open dialog", async () => {
	const { user, written } = setup("/", {
		...routine,
		history: [
			{
				id: USER.id,
				effective_date: sunday,
				goal: { type: "sessions", target: 3 },
			},
		],
	});
	await user.click(await screen.findByRole("button", { name: "Nadar" }));
	const detail = within(await screen.findByRole("dialog", { name: "Nadar" }));
	await user.click(detail.getByRole("button", { name: "+1 sessão" }));
	await detail.findByText("Desfazer");
	await user.click(detail.getByRole("button", { name: "+1 sessão" }));
	await screen.findByText(/Registrar outra/);
	expect(written).toHaveLength(1);
	await user.click(screen.getByRole("button", { name: "Cancelar" }));
	await user.click(detail.getByText("Desfazer"));
	await waitFor(() => expect(written[1]?.type).toBe("weekly.reverse"));
});
it("keeps ended weekly routines searchable in both history sections", async () => {
	const { user } = setup("/habits", {
		...routine,
		lifecycle: { end_date: sunday, pauses: [] },
	});
	await user.click(await screen.findByRole("tab", { name: "Histórico (1)" }));
	await user.click(await screen.findByRole("tab", { name: "Arquivados (0)" }));
	await user.type(
		screen.getByLabelText("Buscar por nome no histórico"),
		"nadar"
	);
	expect(await screen.findByRole("button", { name: "Nadar" })).toBeVisible();
});
