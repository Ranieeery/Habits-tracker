import { screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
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
describe("today's display order", () => {
	const names = () =>
		screen
			.getAllByRole("checkbox")
			.map((box) => box.getAttribute("aria-label"));
	const order = () => screen.findByRole("combobox", { name: "Ordem de hoje" });
	const completed = (count: number) =>
		screen.findByRole("button", { name: `Concluídos (${count})` });

	it("groups by default, collapses completed and saves only a local display preference", async () => {
		const { user, requests } = renderApp("/today", {
			routes: dayRoutes(
				() => [water.id],
				() => json({})
			),
		});
		const select = await order();
		expect(select).toHaveValue("pending");
		expect(names()).toEqual([read.name, water.name]);
		const disclosure = await completed(1);
		expect(disclosure).toHaveAttribute("aria-expanded", "true");
		await user.click(disclosure);
		expect(disclosure).toHaveAttribute("aria-expanded", "false");
		expect(names()).toEqual([read.name]);
		expect(screen.getByText("1 de 2 concluídos (50%)")).toBeInTheDocument();
		await user.selectOptions(select, "custom");
		expect(names()).toEqual([water.name, read.name]);
		expect(localStorage.getItem("habits.dayOrder")).toBe("custom");
		expect(requests.filter((r) => r.method !== "GET")).toHaveLength(0);
	});

	it("restores custom ordering even with completed rows", async () => {
		localStorage.setItem("habits.dayOrder", "custom");
		renderApp("/today", {
			routes: dayRoutes(
				() => [water.id],
				() => json({})
			),
		});
		expect(await order()).toHaveValue("custom");
		expect(names()).toEqual([water.name, read.name]);
		expect(screen.queryByRole("button", { name: /Concluídos/ })).toBeNull();
	});

	it("checks in place, then advances keyboard focus and restores failed rows", async () => {
		const response = deferred<Response>();
		const { user } = renderApp("/today", {
			routes: dayRoutes(
				() => [],
				() => response.promise
			),
		});
		const first = await screen.findByRole("checkbox", { name: water.name });
		first.focus();
		await user.keyboard(" ");
		expect(first).toBeChecked();
		expect(names()).toEqual([water.name, read.name]);
		await completed(1);
		expect(screen.getByRole("checkbox", { name: read.name })).toHaveFocus();
		expect(names()).toEqual([read.name, water.name]);
		response.resolve(apiError(500, "internal_error"));
		await screen.findByText("Não foi possível salvar");
		expect(names()).toEqual([water.name, read.name]);
		expect(
			screen.getByRole("checkbox", { name: water.name })
		).not.toBeChecked();
	});

	it("keeps focus on a completed item when keyboard undo returns it to the pending list", async () => {
		const response = deferred<Response>();
		let done = [water.id];
		const { user } = renderApp("/today", {
			routes: dayRoutes(
				() => done,
				() => response.promise
			),
		});
		await completed(1);
		screen.getByRole("checkbox", { name: water.name }).focus();
		await user.keyboard(" ");
		expect(names()).toEqual([water.name, read.name]);
		expect(screen.getByRole("checkbox", { name: water.name })).toHaveFocus();
		done = [];
		response.resolve(json({}));
		await waitFor(() => expect(screen.queryByText("Salvando…")).toBeNull());
		expect(screen.getByRole("checkbox", { name: water.name })).toHaveFocus();
	});

	it("moves immediately with reduced motion and focuses the disclosure after the last pending item", async () => {
		const original = window.matchMedia;
		vi.spyOn(window, "matchMedia").mockImplementation((query) => ({
			...original(query),
			matches: query.includes("prefers-reduced-motion"),
		}));
		const done = [read.id];
		const { user } = renderApp("/today", {
			routes: dayRoutes(
				() => done,
				() => {
					done.push(water.id);
					return json({});
				}
			),
		});
		await user.click(await completed(1));
		const first = screen.getByRole("checkbox", { name: water.name });
		first.focus();
		await user.keyboard(" ");
		expect(
			screen.getByRole("button", { name: "Concluídos (2)" })
		).toHaveFocus();
		expect(screen.queryByRole("checkbox")).toBeNull();
		await user.click(await completed(2));
		expect(names()).toEqual([water.name, read.name]);
	});
});
