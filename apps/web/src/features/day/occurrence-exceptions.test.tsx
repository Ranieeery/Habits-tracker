import { ExceptionChange, type Habit } from "@habits/contracts";
import {
	changeException,
	dayView,
	NO_RESCHEDULES,
	todayView,
} from "@habits/core";
import { screen, waitFor, within } from "@testing-library/react";
import { expect, it } from "vitest";
import {
	apiError,
	defaultRoutes,
	habit,
	json,
	NOW,
	renderApp,
	TIME_ZONE,
	TODAY,
} from "@/test/harness.tsx";

const past = "2026-10-08";
const setup = (
	overrides: Partial<Habit> = {},
	path = "/today",
	conflict = false
) => {
	let item = habit({
		id: "0199c9a0-1111-7000-8000-000000000001",
		name: "Ler",
		...overrides,
	});
	const changes: ExceptionChange[] = [];
	const options = { timeZone: TIME_ZONE, reschedules: NO_RESCHEDULES };
	const routes = defaultRoutes({
		"GET /v1/habits": () => json({ habits: [item] }),
		"GET /v1/day": (request) => {
			const date = new URL(request.url).searchParams.get("date") ?? TODAY;
			return json(
				(date === TODAY ? todayView : dayView)([item], [], date, options)
			);
		},
		[`POST /v1/habits/${item.id}/exceptions`]: async (request) => {
			const change = ExceptionChange.parse(await request.json());
			changes.push(change);
			const updated = changeException(item, change, TODAY, options, [], NOW);
			if (!updated || conflict) return apiError(409, "conflict");
			item = updated;
			return json({ habit: item });
		},
	});
	const { user } = renderApp(path, { routes });
	async function open(name: RegExp) {
		await user.click(
			await screen.findByRole("button", { name: "Mais opções de Ler" })
		);
		await user.click(await screen.findByRole("menuitem", { name }));
		return within(await screen.findByRole("dialog"));
	}
	return { user, open, changes };
};

it("removes an excused occurrence from the denominator and restores it", async () => {
	const { user, open, changes } = setup();
	const dialog = await open(/Dispensar/);
	expect(dialog.queryByRole("textbox")).toBeNull();
	await user.click(
		dialog.getByRole("button", { name: "Dispensar ocorrência" })
	);
	const undo = await screen.findByRole("button", {
		name: "Desfazer dispensa de Ler",
	});
	expect(screen.queryByRole("progressbar")).toBeNull();
	expect(screen.queryByRole("checkbox")).toBeNull();
	expect(screen.queryByText("Nenhum hábito previsto para hoje.")).toBeNull();
	await user.click(undo);
	expect(
		await screen.findByRole("checkbox", { name: "Ler" })
	).not.toBeChecked();
	expect(screen.getByRole("progressbar")).toHaveAttribute(
		"aria-valuetext",
		"0 de 1 hábitos concluídos"
	);
	expect(changes[1]).toEqual({
		date: TODAY,
		expected: { date: TODAY, kind: "excused" },
		exception: null,
	});
});

it.each(["", "  Chuva  "])(
	"counts a missed occurrence with optional reason %j",
	async (reason) => {
		const { user, open, changes } = setup();
		const dialog = await open(/Registrar falta/);
		if (reason) await user.type(dialog.getByRole("textbox"), reason);
		await user.click(dialog.getByRole("button", { name: "Registrar falta" }));
		const undo = await screen.findByRole("button", {
			name: "Desfazer falta de Ler",
		});
		expect(screen.getByRole("progressbar")).toHaveAttribute(
			"aria-valuetext",
			"0 de 1 hábitos concluídos"
		);
		if (reason) expect(screen.getByText("Chuva")).toBeInTheDocument();
		expect(changes[0]?.exception?.reason).toBe(reason.trim() || undefined);
		await user.click(undo);
		expect(
			await screen.findByRole("checkbox", { name: "Ler" })
		).not.toBeChecked();
	}
);

it("targets the missed deadline and can undo directly from today's toast", async () => {
	const { user, open, changes } = setup({
		schedule: { type: "deadline", due_date: past },
	});
	const dialog = await open(/Dispensar/);
	expect(dialog.getByText(/08\/10\/2026/)).toBeInTheDocument();
	await user.click(
		dialog.getByRole("button", { name: "Dispensar ocorrência" })
	);
	await user.click(await screen.findByRole("button", { name: "Desfazer" }));
	await waitFor(() => expect(changes).toHaveLength(2));
	expect(changes.map((change) => change.date)).toEqual([past, past]);
	expect(changes[1]?.exception).toBeNull();
});

it("keeps a past day with only exceptions locked until confirmation", async () => {
	const { user } = setup(
		{ exceptions: [{ date: past, kind: "missed" }] },
		"/day/" + past
	);
	await screen.findByText("Falta registrada");
	expect(screen.queryByRole("button", { name: /Desfazer falta/ })).toBeNull();
	await user.click(screen.getByRole("button", { name: "Editar este dia" }));
	await user.click(
		within(await screen.findByRole("alertdialog")).getByRole("button", {
			name: "Editar",
		})
	);
	await user.click(
		await screen.findByRole("button", { name: "Desfazer falta de Ler" })
	);
	expect(await screen.findByRole("checkbox", { name: "Ler" })).toBeEnabled();
});

it("keeps the reason and error visible after a conflict", async () => {
	const { user, open } = setup({}, "/today", true);
	const dialog = await open(/Registrar falta/);
	await user.type(dialog.getByRole("textbox"), "Chuva");
	await user.click(dialog.getByRole("button", { name: "Registrar falta" }));
	expect(await dialog.findByText(/Houve um conflito/)).toBeInTheDocument();
	expect(dialog.getByRole("textbox")).toHaveValue("Chuva");
});
