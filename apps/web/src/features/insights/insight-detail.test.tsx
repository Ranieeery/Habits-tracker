import { screen, within, waitFor } from "@testing-library/react";
import { it, expect } from "vitest";
import {
	habit,
	defaultRoutes,
	TIME_ZONE,
	TODAY,
	USER,
	json,
	renderApp,
} from "@/test/harness.tsx";
import { startOfWeek, formatDayMonthYear } from "@habits/core";
const routine = habit({ id: USER.id, name: "Meditação", sort_key: "a" });
const task = habit({
	id: "0199c9a0-0000-7000-8000-000000000002",
	name: "Enviar",
	sort_key: "b",
	schedule: { type: "once", date: "2026-10-08" },
});
const sunday = startOfWeek(TODAY);
const weekly = {
	id: "0199c9a0-0000-7000-8000-000000000003",
	name: "Treinar",
	start_date: sunday,
	description: "",
	created_at: 1,
	updated_at: 1,
	archived_at: null,
	deleted_at: null,
	lifecycle: { end_date: null, pauses: [] },
	sort_key: "",
	revision: 1,
	quick_step: null,
	history: [
		{ id: USER.id, effective_date: sunday, goal: { type: "days", target: 3 } },
	],
};
function setup(
	path = "/insights",
	old = false,
	withHistory = false,
	interruptReference = false
) {
	const weeklyStart = withHistory ? "2026-09-06" : sunday;
	const weeklyRoutine = {
		...weekly,
		start_date: weeklyStart,
		history: weekly.history.map((h) => ({ ...h, effective_date: weeklyStart })),
	};
	const facts = {
		habits: [routine, task],
		completions: [{ habit_id: USER.id, date: "2026-10-08", deleted_at: null }],
		reschedules: [],
		merges: [],
		weeklyRoutines: [weeklyRoutine],
		weeklyEntries: [],
		goalEntries: [],
		goalStates: [],
	};
	return renderApp(path, {
		routes: defaultRoutes({
			"GET /v1/habits": () => json({ habits: facts.habits }),
			"GET /v1/insights": () => json(facts),
			"GET /v1/sync/weekly/pull": () =>
				json({
					protocol: 1,
					weekly_version: 1,
					routines: [weeklyRoutine],
					entries: [],
					cursor: "w1",
					facts_seq: 1,
					has_more: false,
				}),
			"GET /v1/insights/range": (request) => {
				const params = new URL(request.url).searchParams;
				if (interruptReference && params.get("to") === "2026-09-10") {
					interruptReference = false;
					return json({}, 503);
				}
				return old
					? json({}, 404)
					: json({
							facts,
							from: params.get("from"),
							to: params.get("to"),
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
}
it("preserves the search, window and filter while opening a day and the scoped map", async () => {
	const { user, router } = setup();
	const search = await screen.findByRole("searchbox");
	await user.type(search, "meditacao");
	expect(screen.queryByText("Enviar")).toBeNull();
	await user.click(screen.getByRole("button", { name: "12 semanas" }));
	const entry = screen.getByRole("button", {
		name: "Ver evolução de Meditação",
	});
	await user.click(entry);
	const detail = within(
		await screen.findByRole("dialog", { name: "Meditação" })
	);
	await detail.findByText("1% · 1/84");
	expect(detail.getByRole("button", { name: "12 semanas" })).toHaveAttribute(
		"aria-pressed",
		"true"
	);
	await user.click(detail.getByRole("button", { name: "Cumpridas" }));
	expect(detail.queryByText("Não cumprida")).toBeNull();
	await user.click(
		detail.getByRole("button", { name: /08\/10\/2026\s*Cumprida/ })
	);
	await screen.findByRole("dialog", { name: "08/10/2026" });
	await user.keyboard("{Escape}");
	await waitFor(() =>
		expect(detail.getByRole("button", { name: "Cumpridas" })).toHaveAttribute(
			"aria-pressed",
			"true"
		)
	);
	await user.click(detail.getByRole("button", { name: "Ver no mapa" }));
	expect(await screen.findByRole("grid")).toBeVisible();
	await user.keyboard("{Escape}");
	await user.keyboard("{Escape}");
	await waitFor(() => expect(entry).toHaveFocus());
	expect(search).toHaveValue("meditacao");
	expect(router.state.location.href).toBe("/insights");
});
it("opens the timeline from management", async () => {
	const { user } = setup("/habits");
	await user.click(
		await screen.findByRole("button", { name: "Ver evolução de Enviar" })
	);
	expect(await screen.findByText("Linha do tempo")).toBeVisible();
	expect(screen.getByText("Data · 08/10/2026")).toBeVisible();
	expect(screen.queryByRole("region", { name: "Evolução" })).toBeNull();
});
it("leaves the original report usable on old servers", async () => {
	const { user } = setup("/insights", true);
	await user.click(
		await screen.findByRole("button", { name: "Ver evolução de Enviar" })
	);
	await screen.findByText(/indisponível nesta versão/);
	await user.keyboard("{Escape}");
	expect(await screen.findByText("Rotinas")).toBeVisible();
});
it("opens a weekly result and displays all subtotals", async () => {
	const { user } = setup();
	await user.click(
		await screen.findByRole("button", { name: "Ver evolução de Treinar" })
	);
	await screen.findByText("Semanas cumpridas");
	await user.click(
		screen.getByText(new RegExp(formatDayMonthYear(sunday)), {
			selector: "span",
		})
	);
	await screen.findByText("Subtotais dos sete dias");
	expect(screen.getAllByRole("definition")).toHaveLength(7);
});
it("carries a single map selection and period without replacing its filter", async () => {
	const { user } = setup("/");
	await user.click(
		await screen.findByRole("button", { name: "Filtrar por hábito" })
	);
	await user.click(await screen.findByRole("checkbox", { name: "Meditação" }));
	await user.keyboard("{Escape}");
	await user.click(screen.getByRole("button", { name: "Mês" }));
	await user.click(
		await screen.findByRole("button", { name: "Ver evolução de Meditação" })
	);
	expect(await screen.findByText("01/10/2026 a 08/10/2026")).toBeVisible();
	const chart = within(screen.getByRole("region", { name: "Evolução" }));
	expect(chart.getAllByRole("listitem")).toHaveLength(8);
	await user.keyboard("{Escape}");
	expect(screen.getByRole("button", { name: "Mês" })).toHaveAttribute(
		"aria-pressed",
		"true"
	);
});
it("reviews a closed week then opens today's week, day and weekly goal", async () => {
	const { user } = setup();
	const entry = await screen.findByRole("button", { name: "Revisão semanal" });
	await user.click(entry);
	const review = within(
		await screen.findByRole("dialog", { name: "Revisão semanal" })
	);
	await review.findByText("27/09/2026 a 03/10/2026");
	await review.findByText("0 de 7 · 0%");
	await user.click(review.getByRole("button", { name: "Semana anterior" }));
	await review.findByText("20/09/2026 a 26/09/2026");
	await user.click(review.getByRole("button", { name: "Semana atual" }));
	await review.findByText("1 de 6 · 17%");
	expect(review.getByRole("button", { name: "Próxima semana" })).toBeDisabled();
	expect(review.getByRole("button", { name: /Sáb, 10/ })).toBeDisabled();
	await user.click(review.getByRole("button", { name: /Qui, 08/ }));
	await screen.findByRole("dialog", { name: "08/10/2026" });
	await user.keyboard("{Escape}");
	await user.click(await review.findByRole("button", { name: /Treinar/ }));
	await screen.findByText("Subtotais dos sete dias");
	await user.keyboard("{Escape}");
	await user.keyboard("{Escape}");
	await waitFor(() => expect(entry).toHaveFocus());
});
it("leaves Insights usable when the weekly review requires a newer API", async () => {
	const { user } = setup("/insights", true);
	await user.click(
		await screen.findByRole("button", { name: "Revisão semanal" })
	);
	await screen.findByText(/requer uma atualização do servidor/);
	await user.keyboard("{Escape}");
	expect(await screen.findByText("Rotinas")).toBeVisible();
});
it("combines a keyboard-selected interval with result filters without changing the score", async () => {
	const { user } = setup();
	await user.click(
		await screen.findByRole("button", { name: "Ver evolução de Meditação" })
	);
	const detail = within(
		await screen.findByRole("dialog", { name: "Meditação" })
	);
	const chart = within(await detail.findByRole("region", { name: "Evolução" }));
	const bars = chart.getAllByRole("button");
	expect(bars).toHaveLength(4);
	const bar = bars[0]!;
	bar.focus();
	await user.keyboard("{Enter}");
	expect(bar).toHaveAttribute("aria-pressed", "true");
	expect(detail.getAllByText(/^(Não cumprida|Cumprida)$/)).toHaveLength(7);
	expect(detail.getByText("4% · 1/28")).toBeVisible();
	await user.click(detail.getByRole("button", { name: "Não cumpridas" }));
	expect(detail.queryByText("Cumprida")).toBeNull();
	await user.click(chart.getByRole("button", { name: "Limpar seleção" }));
	expect(bar).toHaveFocus();
	expect(detail.getAllByText("Não cumprida")).toHaveLength(27);
});
it("switches weekly goals to values with textual bars and resets selection when changing periods", async () => {
	const { user } = setup("/insights", false, true);
	await user.click(
		await screen.findByRole("button", { name: "Ver evolução de Treinar" })
	);
	const detail = within(await screen.findByRole("dialog", { name: "Treinar" }));
	const chart = within(await detail.findByRole("region", { name: "Evolução" }));
	const values = chart.getByRole("button", { name: "Valores" });
	await user.click(values);
	expect(values).toHaveAttribute("aria-pressed", "true");
	const bar = within(chart.getAllByRole("listitem")[0]!).getByRole("button");
	expect(bar).toHaveAccessibleName(/dias/);
	await user.click(bar);
	expect(chart.getByRole("button", { name: "Limpar seleção" })).toBeVisible();
	await user.click(detail.getByRole("button", { name: "12 semanas" }));
	await detail.findByRole("region", { name: "Evolução" });
	expect(detail.queryByRole("button", { name: "Limpar seleção" })).toBeNull();
});

it("preserves complete current results when the reference fails and retries both windows", async () => {
	const { user } = setup("/insights", false, false, true);
	await user.click(
		await screen.findByRole("button", { name: "Ver evolução de Meditação" })
	);
	const dialog = within(
		await screen.findByRole("dialog", { name: "Meditação" })
	);
	await dialog.findByText("Não foi possível carregar o período anterior.");
	expect(dialog.getByText("4% · 1/28")).toBeVisible();
	expect(dialog.queryByText(/Anterior ·/)).toBeNull();
	await user.click(dialog.getByRole("button", { name: "Tentar novamente" }));
	expect(await dialog.findByText(/Anterior ·/)).toBeVisible();
	expect(dialog.queryByRole("alert")).toBeNull();
});
