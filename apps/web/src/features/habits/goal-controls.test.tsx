import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
	defaultRoutes,
	habit,
	json,
	renderApp,
	TODAY,
} from "@/test/harness.tsx";
import { goalRoutes } from "@/test/goals.ts";
import type { QuantitativeGoal } from "@habits/contracts";

const water = habit({
	id: "0199c9a0-1111-7000-8000-000000000001",
	name: "Beber água",
});
const quantity: QuantitativeGoal = {
	type: "quantity",
	unit: "ml",
	target: 500000,
	step: 250000,
};
function setup(
	goal: QuantitativeGoal = quantity,
	retry: boolean | "conflict" = false,
	path = "/"
) {
	const routes = goalRoutes([
		{
			habit_id: water.id,
			revision: 1,
			history: [
				{
					id: "0199c9a0-1111-7000-8000-000000000002",
					effective_date: TODAY,
					goal,
				},
			],
		},
	]);
	const push = "POST /v1/sync/goals/push";
	return renderApp(path, {
		routes: defaultRoutes({
			...routes,
			"GET /v1/habits": () => json({ habits: [water] }),
			"GET /v1/day": () =>
				json({
					date: TODAY,
					possible_habits: [water],
					completed_habit_ids: [],
				}),
			[push]: async (req) => {
				if (retry === "conflict") {
					retry = false;
					return json(
						{
							error: {
								code: "conflict",
								message: "Retry",
								details: { reason: "retry" },
							},
						},
						409
					);
				}
				const response = await routes[push](req);
				if (retry) {
					retry = false;
					return new Response(null, { status: 503 });
				}
				return response;
			},
		}),
	});
}

describe("quantitative progress", () => {
	it("adds without opening the form, hides the shortcut on completion and undoes only the last entry", async () => {
		const { user } = setup();
		const add = await screen.findByRole("button", {
			name: "Adicionar 250 ml a Beber água",
		});
		expect(
			screen.queryByRole("checkbox", { name: /Beber água/ })
		).not.toBeInTheDocument();
		await user.click(add);
		expect(await screen.findByText("250 ml de 500 ml")).toBeVisible();
		await user.click(add);
		expect(await screen.findByText("Meta atingida")).toBeVisible();
		expect(add).not.toBeInTheDocument();
		await user.click(await screen.findByRole("button", { name: "Desfazer" }));
		expect(await screen.findByText("250 ml de 500 ml")).toBeVisible();
	});
	it.each(["/habits", "/habits/" + water.id])(
		"adds the exact remaining amount from %s",
		async (path) => {
			const { user } = setup(quantity, false, path);
			await user.click(
				await screen.findByRole("button", {
					name: "Ver progresso de Beber água",
				})
			);
			const dialog = within(await screen.findByRole("dialog"));
			await user.click(
				dialog.getByRole("button", { name: /Adicionar o que falta/ })
			);
			await user.click(dialog.getByRole("button", { name: "Registrar" }));
			expect(await screen.findByText("Meta atingida")).toBeVisible();
		}
	);
	it("retries a transient write conflict with the same mutation and preserves focus on completion", async () => {
		const { user, requests } = setup(
			{ ...quantity, step: quantity.target },
			"conflict"
		);
		const add = await screen.findByRole("button", {
			name: "Adicionar 500 ml a Beber água",
		});
		await user.click(add);
		const retry = await screen.findByRole("button", {
			name: "Tentar novamente",
		});
		expect(add).toBeDisabled();
		await user.click(retry);
		expect(await screen.findByText("Meta atingida")).toBeVisible();
		const writes = requests.filter((r) => r.url.endsWith("/sync/goals/push"));
		expect(writes).toHaveLength(2);
		expect(await writes[0]!.json()).toEqual(await writes[1]!.json());
		expect(
			screen.getByRole("button", { name: /Beber água.*Meta atingida/ })
		).toHaveFocus();
	});
	it("replays the same entry after a lost response", async () => {
		const { user } = setup(quantity, true);
		await user.click(
			await screen.findByRole("button", {
				name: "Adicionar 250 ml a Beber água",
			})
		);
		await user.click(
			await screen.findByRole("button", { name: "Tentar novamente" })
		);
		expect(await screen.findByText("250 ml de 500 ml")).toBeVisible();
	});
	it("accepts hours and minutes, confirms a correction reopening the occurrence and lists reversals", async () => {
		const { user } = setup({ type: "duration", target: 60, step: 15 });
		await user.click(await screen.findByText("0 min de 60 min"));
		const dialog = within(await screen.findByRole("dialog"));
		await user.type(dialog.getByLabelText("Horas"), "1");
		await user.type(dialog.getByLabelText("Valor em minutos"), "5");
		await user.click(dialog.getByRole("button", { name: "Registrar" }));
		await user.click(await screen.findByText("65 min de 60 min"));
		const edit = within(await screen.findByRole("dialog"));
		await user.click(edit.getByRole("button", { name: "Corrigir total" }));
		await user.type(edit.getByLabelText("Total em minutos"), "30");
		await user.click(edit.getByRole("button", { name: "Revisar alteração" }));
		await user.click(edit.getByRole("button", { name: "Confirmar alteração" }));
		await user.click(await screen.findByText("30 min de 60 min"));
		const history = within(await screen.findByRole("dialog"));
		await user.click(
			history.getByText(/ · 30 min de 60 min/, { selector: "summary" })
		);
		await user.click(history.getAllByRole("button", { name: "Estornar" })[0]!);
		expect(await history.findByText("Estorno · +35 min")).toBeVisible();
	});
});
