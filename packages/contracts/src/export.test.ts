import { expect, it } from "vitest";
import { ExportRequest, ExportPage } from "./export.ts";
const csv = { format: "csv", table: "daily" };
it("only accepts complete bounds or full history and allowlisted fields", () => {
	for (const selection of [
		csv,
		{ ...csv, from: "2022-01-01", to: "2026-12-01" },
		{ format: "json" },
	])
		expect(ExportRequest.safeParse({ selection }).success).toBe(true);
	for (const selection of [
		{ ...csv, from: "2026-12-01" },
		{ ...csv, to: "2026-12-01" },
		{ ...csv, from: "2026-12-01", to: "2026-11-01" },
		{ format: "json", table: "daily" },
		{ ...csv, table: "secrets" },
	])
		expect(ExportRequest.safeParse({ selection }).success).toBe(false);
	for (const extra of [
		{ limit: 101 },
		{ limit: 0 },
		{ user_id: "other" },
		{ cursor: "" },
	])
		expect(ExportRequest.safeParse({ selection: csv, ...extra }).success).toBe(
			false
		);
});
it("rejects unknown schedules, tombstones, transport extras and inconsistent cursors", () => {
	const today = "2026-01-01";
	const habit = {
		id: "0199c9a0-2222-7000-8000-000000000001",
		name: "A",
		schedule: { type: "once", date: today },
		start_date: today,
		created_at: 1,
		updated_at: 1,
		deleted_at: null,
		archived_at: null,
	};
	const facts = {
		habits: [habit],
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
	expect(ExportPage.parse(page).facts.habits).toHaveLength(1);
	for (const extra of [
		{ cursor: "unexpected" },
		{ has_more: true },
		{ token: "hidden" },
		{ facts: { ...facts, habits: [{ ...habit, deleted_at: 3 }] } },
		{
			facts: {
				...facts,
				habits: [{ ...habit, schedule: { type: "new", secret: 1 } }],
			},
		},
	])
		expect(ExportPage.safeParse({ ...page, ...extra }).success).toBe(false);
});
