import {
	GOAL_VERSION_HEADER,
	SCHEDULE_VERSION_HEADER,
	WEEKLY_VERSION_HEADER,
	InsightRangeResponse,
	ExportPage,
	type GoalMutation,
	type WeeklyMutation,
	type Habit,
} from "@habits/contracts";
import { insightDetail } from "@habits/core";
import { it, expect, beforeEach } from "vitest";
import {
	bearerOf,
	signIn,
	createUser,
	makeApi,
	json,
	resetDb,
} from "./helpers.ts";
beforeEach(resetDb);
const date = "2026-12-27";
const id = () => crypto.randomUUID();
const versions = {
	[GOAL_VERSION_HEADER]: "1",
	[WEEKLY_VERSION_HEADER]: "1",
	[SCHEDULE_VERSION_HEADER]: "3",
};
const path = "/v1/insights/range?from=" + date + "&to=" + date;
async function setup() {
	const api = makeApi(date + "T15:00:00Z", { ALLOW_SIGNUP: "true" });
	const owner = await createUser(api, "owner@example.com");
	const headers = { ...owner.auth(), ...versions };
	async function habit() {
		const response = await api.request(
			"/v1/habits",
			json(
				{
					name: "Ler",
					start_date: date,
					schedule: { type: "weekdays", days: [0] },
				},
				{ method: "POST", headers }
			)
		);
		expect(response.status).toBe(201);
		return ((await response.json()) as { habit: Habit }).habit;
	}
	async function read(url = path) {
		const response = await api.request(url, { headers });
		expect(response.status).toBe(200);
		return InsightRangeResponse.parse(await response.json());
	}
	return { api, owner, headers, habit, read };
}

it("protects the range route and preserves legacy insights", async () => {
	const { api, owner, headers, read } = await setup();
	expect((await api.request(path)).status).toBe(401);
	expect((await api.request(path, { headers: owner.auth() })).status).toBe(422);
	expect(
		(await api.request("/v1/insights", { headers: owner.auth() })).status
	).toBe(200);
	for (const range of [
		"from=2024-01-01&to=2025-01-01",
		"from=2026-12-26&to=2026-12-28",
		"from=2026-12-25&to=2026-01-01",
	]) {
		expect(
			(await api.request("/v1/insights/range?" + range, { headers })).status
		).toBe(422);
	}
	expect(
		await read("/v1/insights/range?from=2024-01-01&to=2024-12-31")
	).toMatchObject({ facts: { habits: [] }, has_more: false });
});

it("rejects mixed accounts, different ranges, and edits between pages", async () => {
	const { api, headers, habit, read } = await setup();
	await habit();
	await habit();
	const { cursor } = await read(path + "&limit=1");
	expect(cursor).toBeTruthy();
	const next = path + "&cursor=" + cursor;
	const other = await createUser(api, "other@example.com");
	const otherHeaders = { ...other.auth(), ...versions };
	expect((await api.request(next, { headers: otherHeaders })).status).toBe(409);
	expect(
		await (await api.request(path, { headers: otherHeaders })).json()
	).toMatchObject({ facts: { habits: [] } });
	expect(
		(await api.request(next.replace(date, "2026-12-26"), { headers })).status
	).toBe(409);
	await habit();
	expect((await api.request(next, { headers })).status).toBe(409);
});

it("paginates P2, P3 and daily facts together without duplicating receipts or dropping a boundary week", async () => {
	const { api, headers, habit, read } = await setup();
	const daily = { habit_id: (await habit()).id, created_at: 1 };
	const weekly = { habit_id: id(), created_at: 1 };
	const version = {
		id: id(),
		effective_date: date,
		goal: { type: "duration", target: 60, step: 15 },
	} as const;
	const weeklyVersion = { ...version, id: id() };
	async function apply(mutation: GoalMutation | WeeklyMutation) {
		const isWeekly = mutation.type.startsWith("weekly.");
		const route = isWeekly ? "/v1/sync/weekly/push" : "/v1/sync/goals/push";
		const response = await api.request(
			route,
			json(
				{
					protocol: 1,
					...(isWeekly ? { weekly_version: 1 } : { goal_version: 1 }),
					mutation,
				},
				{ method: "POST", headers }
			)
		);
		expect(await response.json()).toMatchObject({ status: "applied" });
	}
	await apply({
		...daily,
		type: "goal.set",
		mutation_id: id(),
		version,
		expected_version_id: null,
	});
	await apply({
		...weekly,
		type: "weekly.create",
		mutation_id: id(),
		version: weeklyVersion,
		name: "Nadar",
		start_date: date,
	});
	await apply({
		...daily,
		type: "progress.add",
		date,
		origin_date: date,
		amount: 60,
		mutation_id: id(),
		goal_version_id: version.id,
	});
	await apply({
		...weekly,
		type: "weekly.add",
		date,
		week_start: date,
		amount: 15,
		mutation_id: id(),
		goal_version_id: weeklyVersion.id,
	});
	api.setNow("2027-01-04T15:00:00Z");
	const full = await read();
	const exported = ExportPage.parse(
		await (
			await api.request(
				"/v1/exports",
				json({ selection: { format: "json" } }, { method: "POST", headers })
			)
		).json()
	);
	expect(exported.facts).toMatchObject({
		completions: [
			{ date, completed_at: expect.any(Number), id: expect.any(String) },
		],
		goalEntries: [{ delta: 60 }],
		goalStates: [{ revision: 2 }],
		weeklyEntries: [{ delta: 15 }],
		weeklyRoutines: [{ revision: 2 }],
	});
	// Same 60/60-minute case as the paginated web and offline Android reads.
	const detail = insightDetail(
		{ current: full.facts, previous: null },
		{
			habitId: daily.habit_id,
			period: { from: date, to: date, kind: "month" },
			today: full.today,
			timeZone: full.timezone,
		}
	);
	expect(detail?.chart?.compliance.summary).toBe("1/1 · 100%");
	expect(detail?.chart?.values[0]?.summary).toBe("60 min");
	expect(full.facts).toMatchObject({
		completions: [{ date }],
		goalEntries: [{ delta: 60 }],
		goalStates: [{ revision: 2 }],
		weeklyEntries: [{ delta: 15 }],
		weeklyRoutines: [{ revision: 2 }],
	});
	const pages = [];
	let page = await read(path + "&limit=1");
	pages.push(page);
	while (page.has_more && pages.length <= 6) {
		page = await read(path + "&limit=1&cursor=" + page.cursor);
		pages.push(page);
	}
	expect(pages).toHaveLength(6);
	for (const key of [
		"habits",
		"completions",
		"goalStates",
		"goalEntries",
		"weeklyRoutines",
		"weeklyEntries",
	] as const) {
		expect(pages.flatMap<unknown>((p) => p.facts[key])).toEqual(
			full.facts[key]
		);
	}
	const boundary = await read(
		"/v1/insights/range?from=2027-01-01&to=2027-01-02"
	);
	expect(boundary.facts.weeklyEntries).toEqual(full.facts.weeklyEntries);
	expect(
		(await read("/v1/insights/range?from=2027-01-03&to=2027-01-04")).facts
			.weeklyEntries
	).toEqual([]);
});

it("reads older completions without widening the legacy 168-day window", async () => {
	const { api, headers, owner, habit } = await setup();
	const row = await habit();
	const mark = await api.request(
		`/v1/habits/${row.id}/completions/${date}`,
		json({ completed: true }, { method: "PUT", headers })
	);
	expect(mark.status).toBe(200);
	api.setNow("2027-12-27T15:00:00Z");
	const current = {
		...versions,
		Authorization: "Bearer " + bearerOf(await signIn(api, owner.email)),
	};
	expect(
		await (await api.request("/v1/insights", { headers: current })).json()
	).toMatchObject({ completions: [] });
	const page = InsightRangeResponse.parse(
		await (await api.request(path, { headers: current })).json()
	);
	expect(page.facts.completions).toEqual([
		{ habit_id: row.id, date, deleted_at: null },
	]);
});
