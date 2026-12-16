import { screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
	apiError,
	defaultRoutes,
	habit,
	json,
	renderApp,
	TODAY,
} from "@/test/harness.tsx";

const water = habit({
	id: "0199c9a0-1111-7000-8000-000000000001",
	name: "Beber água",
});
const read = habit({ id: "0199c9a0-1111-7000-8000-000000000002", name: "Ler" });

/** A promise the test resolves by hand, to look at the optimistic state. */
function deferred<T>() {
	let resolve!: (value: T) => void;
	const promise = new Promise<T>((r) => {
		resolve = r;
	});
	return { promise, resolve };
}

function dayRoutes(
	completed: () => string[],
	put: () => Promise<Response> | Response
) {
	return defaultRoutes({
		"GET /v1/day": (request) =>
			json({
				date: new URL(request.url).searchParams.get("date"),
				possible_habits: [water, read],
				completed_habit_ids: completed(),
			}),
		[`PUT /v1/habits/${water.id}/completions/${TODAY}`]: put,
	});
}

describe("day view toggle", () => {
	it.each([false, true])(
		"undoes a delayed save from the toast and preserves order (initially checked: %s)",
		async (initial) => {
			const response = deferred<Response>();
			let saved = initial;
			let calls = 0;
			localStorage.setItem("habits.dayOrder", "pending");
			const { user, requests } = renderApp("/", {
				routes: dayRoutes(
					() => (saved ? [water.id] : []),
					() => {
						if (++calls === 1) return response.promise;
						saved = initial;
						return json({});
					}
				),
			});
			const box = await screen.findByRole("checkbox", { name: water.name });
			const order = () =>
				screen
					.getAllByRole("checkbox")
					.map((row) => row.getAttribute("aria-label"));
			expect(order()).toEqual([water.name, read.name]);
			expect(
				screen.queryByRole("combobox", { name: "Ordem de hoje" })
			).toBeNull();
			await user.click(box);
			await screen.findByText("Salvando…");
			saved = !initial;
			response.resolve(json({}));
			const undo = await screen.findByRole("button", { name: "Desfazer" });
			expect(box).toHaveAttribute("aria-checked", String(!initial));
			expect(order()).toEqual([water.name, read.name]);
			await user.click(undo);
			await screen.findByText("Alteração desfeita");
			expect(box).toHaveAttribute("aria-checked", String(initial));
			expect(order()).toEqual([water.name, read.name]);
			const puts = requests.filter((r) => r.method === "PUT");
			expect(await Promise.all(puts.map((r) => r.json()))).toEqual([
				{ completed: !initial },
				{ completed: initial },
			]);
		}
	);

	it("keeps another pending mark when one fails and retries the desired value", async () => {
		const first = deferred<Response>();
		const second = deferred<Response>();
		const saved: string[] = [];
		let attempts = 0;
		const routes = dayRoutes(
			() => saved,
			() => {
				if (++attempts === 1) return first.promise;
				saved.push(water.id);
				return json({});
			}
		);
		routes[`PUT /v1/habits/${read.id}/completions/${TODAY}`] = () =>
			second.promise;
		const { user, requests } = renderApp("/today", { routes });
		const waterBox = await screen.findByRole("checkbox", { name: water.name });
		const readBox = screen.getByRole("checkbox", { name: read.name });

		await user.click(waterBox);
		await user.click(readBox);
		expect(screen.getAllByText("Salvando…")).toHaveLength(2);
		expect(screen.queryByRole("button", { name: "Desfazer" })).toBeNull();
		first.resolve(apiError(500, "internal_error"));
		const retry = await screen.findByRole("button", {
			name: "Tentar novamente: Beber água",
		});
		expect(waterBox).not.toBeChecked();
		expect(readBox).toBeChecked();

		await user.click(retry);
		expect(waterBox).toBeChecked();
		expect(readBox).toBeChecked();
		saved.push(read.id);
		second.resolve(json({}));
		await waitFor(() => expect(screen.queryByText("Salvando…")).toBeNull());
		expect(readBox).toBeChecked();
		expect(saved).toContain(water.id);
		const retried = requests.filter(
			(request) => request.method === "PUT" && request.url.includes(water.id)
		);
		expect(await Promise.all(retried.map((request) => request.json()))).toEqual(
			[{ completed: true }, { completed: true }]
		);
	});

	it("checks at once and rolls back with a message when saving fails", async () => {
		const response = deferred<Response>();
		const { user, requests } = renderApp("/today", {
			routes: dayRoutes(
				() => [],
				() => response.promise
			),
		});

		const checkbox = await screen.findByRole("checkbox", {
			name: "Beber água",
		});
		expect(checkbox).not.toBeChecked();
		expect(screen.getByText("0 de 2 concluídos (0%)")).toBeInTheDocument();

		await user.click(checkbox);

		// Optimistic: checked before the server answers.
		expect(checkbox).toBeChecked();
		expect(screen.getByText("1 de 2 concluídos (50%)")).toBeInTheDocument();

		response.resolve(apiError(500, "internal_error"));

		await waitFor(() => expect(checkbox).not.toBeChecked());
		expect(
			await screen.findByText("Não foi possível salvar")
		).toBeInTheDocument();
		const put = requests.find((r) => r.method === "PUT");
		expect(await put?.json()).toEqual({ completed: true });
	});

	it("keeps the change when the server accepts it", async () => {
		let completed: string[] = [];
		const { user } = renderApp("/today", {
			routes: dayRoutes(
				() => completed,
				() => {
					completed = [water.id];
					return json({ completion: {} });
				}
			),
		});

		const checkbox = await screen.findByRole("checkbox", {
			name: "Beber água",
		});
		await user.click(checkbox);
		expect(checkbox).toBeChecked();
		// After the refetch the server state agrees.
		await waitFor(() => expect(completed).toEqual([water.id]));
		await waitFor(() =>
			expect(screen.getByText("1 de 2 concluídos (50%)")).toBeInTheDocument()
		);
		expect(
			screen.queryByText("Não foi possível salvar")
		).not.toBeInTheDocument();
		expect(checkbox).toBeChecked();
	});

	it("shows past days read-only", async () => {
		renderApp("/day/2026-10-01", {
			routes: dayRoutes(
				() => [read.id],
				() => json({})
			),
		});

		const checkbox = await screen.findByRole("checkbox", {
			name: "Beber água",
		});
		expect(checkbox).toBeDisabled();
		expect(screen.getByRole("checkbox", { name: "Ler" })).toBeChecked();
		expect(screen.getByText(/Somente leitura/)).toBeInTheDocument();
	});

	it("shows an empty state when nothing is scheduled on a past day", async () => {
		renderApp("/day/2026-10-01");
		expect(
			await screen.findByText("Nenhum hábito para este dia")
		).toBeInTheDocument();
		expect(
			screen.queryByRole("button", { name: "Novo hábito" })
		).not.toBeInTheDocument();
	});
});
