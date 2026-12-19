import { it, expect } from "vitest";
import {
	WeeklyPushRequest,
	WeeklyPullResponse,
	WeeklyRangeQuery,
	WeeklyPushResponse,
	WeeklyUpdateMutation,
	Mutation,
	GoalMutation,
} from "./index.ts";
const mutation = {
	type: "weekly.update",
	habit_id: "10000000-0000-4000-8000-000000000000",
	mutation_id: "10000000-0000-4000-8000-000000000001",
	created_at: 1,
	expected_revision: 1,
	changes: { name: "Ler" },
};
const flags = { protocol: 1, weekly_version: 1 };
it("requires explicit weekly capability and separate operations", () => {
	expect(WeeklyPushRequest.safeParse({ ...flags, mutation }).success).toBe(
		true
	);
	for (const body of [
		{ protocol: 1, mutation },
		{ ...flags, protocol: 2, mutation },
		{ ...flags, weekly_version: 2, mutation },
	])
		expect(WeeklyPushRequest.safeParse(body).success).toBe(false);
	for (const schema of [Mutation, GoalMutation])
		expect(schema.safeParse(mutation).success).toBe(false);
});
it("rejects empty edits and changes to immutable fields", () => {
	for (const changes of [
		{},
		{ start_date: "2026-12-13" },
		{ quick_step: 0 },
		{ name: "A", revision: 2 },
	])
		expect(
			WeeklyUpdateMutation.safeParse({ ...mutation, changes }).success
		).toBe(false);
});
it("validates receipt revisions and page watermarks", () => {
	const receipt = {
		...flags,
		mutation_id: mutation.mutation_id,
		status: "duplicate",
		revision: 1,
	};
	expect(WeeklyPushResponse.parse(receipt)).toEqual(receipt);
	expect(
		WeeklyPushResponse.safeParse({ ...receipt, revision: 0 }).success
	).toBe(false);
	const page = {
		...flags,
		routines: [],
		entries: [],
		facts_seq: 0,
		cursor: "w1.0.0",
		has_more: false,
	};
	expect(WeeklyPullResponse.parse(page)).toEqual(page);
	expect(WeeklyPullResponse.safeParse({ ...page, facts_seq: -1 }).success).toBe(
		false
	);
});
it("rejects inverted ranges", () => {
	expect(
		WeeklyRangeQuery.safeParse({ from: "2026-12-14", to: "2026-12-13" }).success
	).toBe(false);
});
