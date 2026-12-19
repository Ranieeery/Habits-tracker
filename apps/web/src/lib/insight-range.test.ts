import { createApiClient } from "@habits/api-client";
import {
	GOAL_VERSION_HEADER,
	WEEKLY_VERSION_HEADER,
	type InsightFacts,
} from "@habits/contracts";
import { insightMetrics } from "@habits/core";
import { describe, expect, it } from "vitest";
import {
	apiError,
	fakeApi,
	habit,
	json,
	USER,
	TODAY,
} from "@/test/harness.tsx";
import { readInsightReport, insightReportQuery } from "./insight-range.ts";

const range = { from: "2026-10-01", to: "2026-10-05" };
const older = { from: "2025-10-01", to: "2025-10-05" };
const cursor = "i1.1." + "a".repeat(64);
const id = USER.id;
const facts: InsightFacts = {
	habits: [habit({ id, name: "Ler", sort_key: "a" })],
	completions: [],
	reschedules: [],
	weeklyRoutines: [],
	weeklyEntries: [],
	merges: [],
	goalEntries: [],
	goalStates: [],
};
const context = { userId: id, today: TODAY, timeZone: "America/Sao_Paulo" };
const page = {
	user_id: id,
	today: TODAY,
	timezone: context.timeZone,
	...range,
	facts,
	facts_seq: 5,
	organization_version: 0,
	has_more: false,
};
const more = { ...page, has_more: true, cursor };
function client(...responses: Response[]) {
	const fake = fakeApi({ "GET /v1/insights/range": () => responses.shift()! });
	return {
		api: createApiClient({ baseUrl: "http://app.test/api", fetch: fake.fetch }),
		requests: fake.requests,
	};
}
describe("range reads", () => {
	it("assembles a complete report with both capabilities and no duplicate facts", async () => {
		const { api, requests } = client(
			json(more),
			json({
				...page,
				facts: {
					...facts,
					completions: [{ habit_id: id, date: range.from, deleted_at: null }],
				},
			})
		);
		const report = await readInsightReport(api, context, range);
		expect(report?.current.habits).toHaveLength(1);
		expect(
			insightMetrics(report!.current, {
				...range,
				today: TODAY,
				timeZone: "America/Sao_Paulo",
			}).planned
		).toEqual({ completed: 1, possible: 5, ratio: 0.2 });
		expect(requests[0]!.headers.get(GOAL_VERSION_HEADER)).toBe("1");
		expect(requests[0]!.headers.get(WEEKLY_VERSION_HEADER)).toBe("1");
		expect(new URL(requests[1]!.url).searchParams.get("cursor")).toBe(cursor);
	});
	it("discards both windows and retries once if a concurrent edit changes the snapshot", async () => {
		const { api, requests } = client(
			json(page),
			json({ ...page, ...older, facts_seq: 6 }),
			json({ ...page, facts_seq: 6 }),
			json({ ...page, ...older, facts_seq: 6 })
		);
		expect(
			(await readInsightReport(api, context, range, older))?.previous
		).toMatchObject(facts);
		expect(requests).toHaveLength(4);
	});
	it("discards stale pages and never publishes a mixed organization", async () => {
		const { api, requests } = client(
			json(more),
			apiError(409, "conflict"),
			json(more),
			json({ ...page, organization_version: 2 })
		);
		await expect(readInsightReport(api, context, range)).rejects.toThrow();
		expect(new URL(requests[2]!.url).searchParams.has("cursor")).toBe(false);
	});
	it("distinguishes an old API from a broken or interrupted read", async () => {
		expect(
			await readInsightReport(
				client(apiError(404, "not_found")).api,
				context,
				range
			)
		).toBeNull();
		for (const last of [
			json(more),
			json({ ...page, ...older }),
			json({}),
			apiError(500, "internal_error"),
		]) {
			await expect(
				readInsightReport(client(json(more), last).api, context, range)
			).rejects.toThrow();
		}
		const controller = new AbortController();
		controller.abort();
		const { api, requests } = client();
		await expect(
			readInsightReport(api, context, range, undefined, controller.signal)
		).rejects.toThrow();
		expect(requests).toHaveLength(0);
	});
	it("rejects account, date and zone switches even at equal sequence numbers", async () => {
		for (const change of [
			{ user_id: "other" },
			{ today: "2026-10-10" },
			{ timezone: "UTC" },
		]) {
			const { api } = client(
				json(page),
				json({ ...page, ...older, ...change })
			);
			await expect(
				readInsightReport(api, context, range, older)
			).rejects.toThrow("context changed");
		}
	});
	it("isolates cache keys by account, date, time zone and reference", () => {
		const { api } = client();
		const keys = [
			insightReportQuery(api, id, "UTC", TODAY, range),
			insightReportQuery(api, "other", "UTC", TODAY, range),
			insightReportQuery(api, id, "Asia/Tokyo", TODAY, range),
			insightReportQuery(api, id, "UTC", "2026-10-10", range),
			insightReportQuery(api, id, "UTC", TODAY, range, older),
		];
		expect(new Set(keys.map((k) => JSON.stringify(k.queryKey))).size).toBe(
			keys.length
		);
	});
});
