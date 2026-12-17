import { createApiClient } from "@habits/api-client";
import { goalTouchedOrigins } from "@habits/core";
import { describe, expect, it } from "vitest";
import {
	apiError,
	fakeApi,
	habit,
	json,
	TODAY,
	USER,
} from "@/test/harness.tsx";
import { readGoals, readPreviewFacts, writeGoal } from "./goals.ts";

const id = USER.id;
const mutation_id = "0199c9a0-0000-7000-8000-000000000001";
const version = {
	id: "0199c9a0-0000-7000-8000-000000000002",
	effective_date: TODAY,
	goal: { type: "duration", target: 30, step: 10 },
} as const;
const mutation = {
	type: "goal.set",
	habit_id: id,
	mutation_id,
	version,
	expected_version_id: null,
	created_at: 10,
} as const;
const page = {
	protocol: 1,
	goal_version: 1,
	states: [],
	entries: [],
	has_more: false,
	cursor: "g1",
	facts_seq: 1,
};
const pull = "GET /v1/sync/goals/pull";
const push = "POST /v1/sync/goals/push";
function client(routes: Parameters<typeof fakeApi>[0]) {
	const fake = fakeApi(routes);
	return {
		api: createApiClient({
			baseUrl: "http://app.test/api",
			fetch: fake.fetch,
			quantitativeGoals: true,
		}),
		requests: fake.requests,
	};
}
describe("web goal ledger", () => {
	it("reads all pages, keeps the last snapshot on interruption and drops purged data on reset", async () => {
		const pages = [
			json({
				...page,
				states: [{ habit_id: id, history: [version], revision: 1 }],
				has_more: true,
			}),
			json({ ...page, cursor: "g2" }),
			json({
				...page,
				cursor: "g3",
				has_more: true,
				states: [{ habit_id: id, history: [], revision: 2 }],
			}),
			apiError(503, "unknown"),
			json({ ...page, reset: true, has_more: true, cursor: "g0" }),
			json(page),
		];
		const { api, requests } = client({ [pull]: () => pages.shift()! });
		const first = await readGoals(api);
		expect(first?.cursor).toBe("g2");
		await expect(readGoals(api, first)).rejects.toMatchObject({ status: 503 });
		expect(first?.habits[id]?.history).toEqual([version]);
		expect((await readGoals(api, first))?.habits).toEqual({});
		expect(
			requests.map((r) => new URL(r.url).searchParams.get("cursor"))
		).toEqual([null, "g1", "g2", "g3", "g2", "g0"]);
	});
	it("falls back only on a first 404 and rejects an incompatible or stalled feed", async () => {
		const { api } = client({ [pull]: () => apiError(404, "not_found") });
		expect(await readGoals(api)).toBeNull();
		await expect(
			readGoals(api, { cursor: "g1", habits: {} })
		).rejects.toMatchObject({ status: 404 });
		await expect(
			readGoals(
				client({ [pull]: () => json({ ...page, goal_version: 2 }) }).api
			)
		).rejects.toThrow();
		await expect(
			readGoals(client({ [pull]: () => json({ ...page, has_more: true }) }).api)
		).rejects.toThrow("stalled");
	});
	it("verifies the receipt and surfaces a conflict reason", async () => {
		const { api, requests } = client({
			[push]: () => json({ ...page, status: "applied", mutation_id: id }),
		});
		await expect(writeGoal(api, mutation)).rejects.toThrow("receipt");
		expect(requests[0]?.headers.get("X-Habits-Goal-Version")).toBe("1");
		const conflict = client({
			[push]: () =>
				json(
					{
						error: {
							code: "conflict",
							message: "Changed",
							details: { reason: "stale_goal" },
						},
					},
					409
				),
		});
		await expect(writeGoal(conflict.api, mutation)).rejects.toMatchObject({
			status: 409,
			details: { reason: "stale_goal" },
		});
	});
	it("keeps a cleared binary completion in the edit preview", async () => {
		const { api } = client({
			"GET /v1/sync/pull": () =>
				json({
					cursor: "s1",
					has_more: false,
					changes: {
						habits: [habit({ id, name: "Ler" })],
						completions: [
							{
								id: mutation_id,
								habit_id: id,
								date: TODAY,
								created_at: 0,
								completed_at: 0,
								updated_at: 1,
								deleted_at: 1,
							},
						],
					},
				}),
		});
		const facts = await readPreviewFacts(api);
		expect(
			goalTouchedOrigins(facts.habits[id], Object.values(facts.completions), [])
		).toEqual([TODAY]);
	});
});
