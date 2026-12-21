import { screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import {
	defaultRoutes,
	fakeAuth,
	json,
	renderApp,
	TODAY,
	USER,
} from "@/test/harness.tsx";

const page = {
	reference: "one",
	user_id: USER.id,
	timezone: "UTC",
	today: TODAY,
	generated_at: 1,
	has_more: false,
	facts: {
		habits: [],
		completions: [],
		reschedules: [],
		goalStates: [],
		goalEntries: [],
		weeklyRoutines: [],
		weeklyEntries: [],
		merges: [],
	},
	reuses: [],
	metadata: { groups: [], placements: {}, classifications: {} },
};
async function openExport(
	handler: () => Response | Promise<Response> = () => json(page)
) {
	const auth = fakeAuth();
	const view = renderApp("/settings", {
		auth,
		routes: defaultRoutes({ "POST /v1/exports": handler }),
	});
	await view.user.click(
		await screen.findByRole("button", { name: "Exportar" })
	);
	return { ...view, auth };
}
afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

it("generates the default 30-day CSV on demand and releases its download", async () => {
	const create = vi.fn(() => "blob:export");
	const revoke = vi.fn();
	class TestURL extends URL {
		static override createObjectURL = create;
		static override revokeObjectURL = revoke;
	}
	vi.stubGlobal("URL", TestURL);
	const click = vi
		.spyOn(HTMLAnchorElement.prototype, "click")
		.mockImplementation(() => {});
	const { user, requests } = await openExport();
	const reads = () =>
		requests.filter((request) => request.url.endsWith("/v1/exports"));
	expect(reads()).toHaveLength(0);
	await user.click(screen.getByText("Gerar arquivo"));
	expect(await screen.findByText(/apenas os cabeçalhos/)).toBeVisible();
	expect(await reads()[0]?.json()).toEqual({
		selection: { format: "csv", table: "daily", from: "2026-09-10", to: TODAY },
	});
	expect(create).not.toHaveBeenCalled();
	await user.click(screen.getByText("Baixar arquivo"));
	expect(await screen.findByText("Download iniciado")).toBeVisible();
	expect(click).toHaveBeenCalledTimes(1);
	expect(reads()).toHaveLength(1);
	await waitFor(() => expect(revoke).toHaveBeenCalledWith("blob:export"), {
		timeout: 2500,
	});
});

it("rejects invalid ranges, retries conflicts and checks the account before download", async () => {
	let count = 0;
	const { user, auth, router } = await openExport(() =>
		++count === 1 ? json({}, 409) : json(page)
	);
	await user.selectOptions(screen.getByLabelText("Período"), "custom");
	await user.clear(screen.getByLabelText("Data inicial"));
	expect(screen.getByText("Gerar arquivo")).toBeDisabled();
	await user.selectOptions(screen.getByLabelText("Formato"), "json");
	expect(screen.queryByLabelText("Tabela")).toBeNull();
	await user.click(screen.getByText("Gerar arquivo"));
	expect(await screen.findByText(/Os dados mudaram/)).toBeVisible();
	await user.click(screen.getByText("Sincronizar e tentar novamente"));
	const download = await screen.findByText("Baixar arquivo");
	vi.mocked(auth.getSession).mockResolvedValue({ ...USER, id: "other" });
	await user.click(download);
	await waitFor(() => expect(router.state.location.pathname).toBe("/login"));
	expect(screen.queryByText("Baixar arquivo")).toBeNull();
});

it("aborts an active read and ignores a late response", async () => {
	let resolve!: (response: Response) => void;
	const late = new Promise<Response>((done) => {
		resolve = done;
	});
	const { user, requests } = await openExport(() => late);
	await user.click(screen.getByText("Gerar arquivo"));
	await screen.findByText("Lendo dados…");
	await user.click(screen.getByText("Cancelar"));
	expect(
		requests.find((req) => req.url.endsWith("/v1/exports"))?.signal.aborted
	).toBe(true);
	resolve(json(page));
	expect(screen.getByText("Gerar arquivo")).toBeEnabled();
});

it("requires login after a 401", async () => {
	const { user, router } = await openExport(() => json({}, 401));
	await user.click(screen.getByText("Gerar arquivo"));
	await waitFor(() => expect(router.state.location.pathname).toBe("/login"));
});

it("retains the prepared file after a blocked download and retries without rereading", async () => {
	const revoke = vi.fn();
	class TestURL extends URL {
		static override createObjectURL = vi.fn(() => "blob:retry");
		static override revokeObjectURL = revoke;
	}
	vi.stubGlobal("URL", TestURL);
	const click = vi
		.spyOn(HTMLAnchorElement.prototype, "click")
		.mockImplementationOnce(() => {
			throw Error("private");
		})
		.mockImplementation(() => {});
	const { user, requests } = await openExport();
	await user.selectOptions(screen.getByLabelText("Formato"), "json");
	await user.click(screen.getByText("Gerar arquivo"));
	await user.click(await screen.findByText("Baixar arquivo"));
	expect(
		await screen.findByText(/Não foi possível iniciar o download/)
	).toBeVisible();
	expect(screen.queryByText("Download iniciado")).toBeNull();
	await user.click(screen.getByText("Baixar arquivo"));
	expect(await screen.findByText("Download iniciado")).toBeVisible();
	expect(click).toHaveBeenCalledTimes(2);
	expect(requests.filter((r) => r.url.endsWith("/v1/exports"))).toHaveLength(1);
	await waitFor(() => expect(revoke).toHaveBeenCalledTimes(2), {
		timeout: 2500,
	});
});
