import { expect, it } from "vitest";
import { readExport, createApiClient } from "./index.ts";
const id = "0199c9a0-2222-7000-8000-000000000001";
const request = { userId: "self", selection: { format: "json" } } as const;
const today = "2026-12-08";
const facts = {
	habits: [],
	completions: [],
	reschedules: [],
	goalStates: [],
	goalEntries: [],
	weeklyRoutines: [],
	weeklyEntries: [],
	merges: [],
};
const page = {
	reference: "a",
	user_id: "self",
	timezone: "UTC",
	today,
	generated_at: 1,
	has_more: false,
	facts,
	reuses: [],
};
const first = {
	...page,
	metadata: { groups: [], placements: {}, classifications: {} },
	cursor: "b",
	has_more: true,
	facts: {
		...facts,
		habits: [
			{
				id,
				name: "Ler",
				start_date: today,
				schedule: { type: "once", date: today },
				created_at: 1,
				updated_at: 2,
				deleted_at: null,
				archived_at: null,
			},
		],
	},
};
const last = {
	...page,
	facts: {
		...facts,
		completions: [
			{
				id,
				habit_id: id,
				date: today,
				created_at: 1,
				updated_at: 2,
				completed_at: 2,
				deleted_at: null,
			},
		],
	},
};
function setup(...pages: unknown[]) {
	const calls: Request[] = [];
	const api = createApiClient({
		baseUrl: "https://test.invalid",
		fetch: async (input, init) => {
			calls.push(new Request(input, init));
			const body = pages.shift();
			if (typeof body === "number") return new Response("", { status: body });
			return Response.json(body);
		},
	});
	return { calls, api };
}
it("assembles one snapshot, reports progress and strips all transport metadata", async () => {
	const { calls, api } = setup(first, last);
	const progress: unknown[] = [];
	const result = await readExport(api, {
		...request,
		onProgress: (p) => progress.push(p),
	});
	expect(result.facts.habits).toHaveLength(1);
	expect(result.facts.completions).toHaveLength(1);
	expect(Object.keys(result).sort()).toEqual([
		"facts",
		"generated_at",
		"metadata",
		"reuses",
		"selection",
		"timezone",
		"today",
	]);
	expect(progress).toEqual([
		{ pages: 1, records: 1 },
		{ pages: 2, records: 2 },
	]);
	expect(calls[0]?.method).toBe("POST");
	expect(calls[0]?.url).toBe("https://test.invalid/v1/exports");
	expect(await calls[1]!.json()).toEqual({
		selection: request.selection,
		cursor: "b",
	});
});
it.each([
	first,
	page,
	{ ...last, reference: "b" },
	{ ...last, timezone: "America/Sao_Paulo" },
	{ ...last, user_id: "other" },
	{ ...last, today: "2026-12-09" },
	{ ...last, generated_at: 3 },
	409,
])("rejects cursor replay and mixed pages %#", async (response) => {
	const { api } = setup(first, response);
	await expect(readExport(api, request)).rejects.toMatchObject({ status: 409 });
});
it.each([404, 405])(
	"explains an old server without exports (%i)",
	async (status) => {
		const { api } = setup(status);
		await expect(readExport(api, request)).rejects.toMatchObject({
			code: "unsupported",
		});
	}
);
it("does not give partial data to a writer after cancellation or malformed replies", async () => {
	const { calls, api } = setup(first, last);
	const controller = new AbortController();
	await expect(
		readExport(api, {
			...request,
			signal: controller.signal,
			onProgress: () => controller.abort(),
		})
	).rejects.toMatchObject({ code: "cancelled" });
	expect(calls).toHaveLength(1);
	await expect(readExport(setup(first, {}).api, request)).rejects.toThrow();
});

it("restarts from page one after a network outage without duplicating records", async () => {
	const progress: number[] = [];
	const calls: Request[] = [];
	const api = createApiClient({
		baseUrl: "https://test.invalid",
		credentials: "include",
		fetch: async (input, init) => {
			calls.push(new Request(input, init));
			if (calls.length === 2) throw new TypeError("offline");
			return Response.json(calls.length === 4 ? last : first);
		},
	});
	const options = {
		...request,
		onProgress: ({ records }: { records: number }) => progress.push(records),
	};
	await expect(readExport(api, options)).rejects.toThrow("offline");
	const data = await readExport(api, options);
	expect(await calls[2]!.json()).toEqual({ selection: request.selection });
	expect(calls.every((r) => r.credentials === "include")).toBe(true);
	expect(data.facts.habits).toHaveLength(1);
	expect(data.facts.completions).toHaveLength(1);
	expect(progress).toEqual([1, 1, 2]);
});

it("aborts the active HTTP request and never reports a late page", async () => {
	const controller = new AbortController();
	const progress: number[] = [];
	const api = createApiClient({
		baseUrl: "https://test.invalid",
		fetch: async (input, init) => {
			if (!progress.length) return Response.json(first);
			const request = new Request(input, init);
			controller.abort();
			expect(request.signal.aborted).toBe(true);
			return Response.json(last);
		},
	});
	await expect(
		readExport(api, {
			...request,
			signal: controller.signal,
			onProgress: (p) => progress.push(p.records),
		})
	).rejects.toMatchObject({ code: "cancelled" });
	expect(progress).toEqual([1]);
});

it.each([401, 429, 500, 503])(
	"discards partial data after HTTP %i and restarts without the old cursor",
	async (status) => {
		const { api, calls } = setup(first, status, first, last);
		const progress: number[] = [];
		await expect(
			readExport(api, {
				...request,
				onProgress: (p) => progress.push(p.records),
			})
		).rejects.toMatchObject({ status });
		expect(progress).toEqual([1]);
		expect(calls).toHaveLength(2);
		const data = await readExport(api, request);
		expect(await calls[2]!.json()).toEqual({ selection: request.selection });
		expect(data.facts.habits).toHaveLength(1);
		expect(data.facts.completions).toHaveLength(1);
	}
);
