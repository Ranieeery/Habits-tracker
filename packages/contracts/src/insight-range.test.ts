import { expect, it } from "vitest";
import { InsightRangeQuery, InsightRangeResponse } from "./index.ts";
const range = { from: "2024-02-29", to: "2024-03-01" };
it("accepts calendar dates and bounded page sizes and keeps sync cursors separate", () => {
	expect(InsightRangeQuery.parse({ ...range, limit: "1" }).limit).toBe(1);
	for (const bad of [
		{ from: "2023-02-29" },
		{ from: "2024-03-02" },
		{ limit: 0 },
		{ limit: 101 },
		{ cursor: "1.2" },
	]) {
		expect(InsightRangeQuery.safeParse({ ...range, ...bad }).success).toBe(
			false
		);
	}
});
it("never accepts a truncated report without a continuation or malformed ledger entries", () => {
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
		...range,
		user_id: "owner",
		today: range.to,
		timezone: "UTC",
		facts,
		facts_seq: 0,
		organization_version: 0,
		has_more: false,
	};
	expect(InsightRangeResponse.parse(page)).toEqual(page);
	expect(
		InsightRangeResponse.safeParse({ ...page, has_more: true }).success
	).toBe(false);
	expect(
		InsightRangeResponse.safeParse({
			...page,
			facts: { ...facts, weeklyEntries: [{}] },
		}).success
	).toBe(false);
});
