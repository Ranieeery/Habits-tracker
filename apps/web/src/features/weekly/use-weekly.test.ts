import { it, expect } from "vitest";
import { createApiClient } from "@habits/api-client";
import { apiError, fakeApi, json, USER } from "@/test/harness.tsx";
import { readWeekly, writeWeekly } from "./use-weekly.ts";
const page = {
	protocol: 1,
	weekly_version: 1,
	facts_seq: 1,
	cursor: "a",
	has_more: false,
	entries: [],
	routines: [],
};
const pull = "GET /v1/sync/weekly/pull";
const push = "POST /v1/sync/weekly/push";
function setup(routes: Parameters<typeof fakeApi>[0]) {
	const { fetch, requests } = fakeApi(routes);
	return {
		api: createApiClient({ baseUrl: "http://app.test/api", fetch }),
		requests,
	};
}
it("negotiates support and leaves old APIs alone", async () => {
	expect(await readWeekly(setup({}).api)).toBeNull();
});
it("reads all pages and never publishes a partial reset", async () => {
	const pages = [
		json({ ...page, has_more: true }),
		json({ ...page, cursor: "b" }),
		json({ ...page, reset: true, has_more: true }),
		apiError(500, "internal_error"),
	];
	const { api, requests } = setup({ [pull]: () => pages.shift()! });
	const original = await readWeekly(api);
	expect(original?.cursor).toBe("b");
	expect(requests[1]!.url).toContain("cursor=a");
	await expect(readWeekly(api, original)).rejects.toThrow();
	expect(original?.cursor).toBe("b");
});
it("rejects stalled cursors and range responses", async () => {
	await expect(
		readWeekly(setup({ [pull]: () => json({ ...page, has_more: true }) }).api)
	).rejects.toThrow("stalled");
	await expect(
		readWeekly(setup({ [pull]: () => json({ ...page, range: true }) }).api)
	).rejects.toThrow("range");
});
it("uses the weekly header and verifies receipts", async () => {
	const m = {
		type: "weekly.update",
		habit_id: USER.id,
		mutation_id: "0199c9a0-1111-7000-8000-000000000003",
		created_at: 1,
		expected_revision: 1,
		changes: { name: "Correr" },
	} as const;
	const { api, requests } = setup({
		[push]: () =>
			json({
				protocol: 1,
				weekly_version: 1,
				revision: 2,
				mutation_id: USER.id,
				status: "applied",
			}),
	});
	await expect(writeWeekly(api, m)).rejects.toThrow("receipt");
	expect(requests[0]?.headers.get("X-Habits-Weekly-Version")).toBe("1");
});
