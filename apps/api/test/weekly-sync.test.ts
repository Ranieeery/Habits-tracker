import { weeklyView, weeklyHistory } from "@habits/core";
import { beforeEach, describe, expect, it } from "vitest";
import {
	WEEKLY_VERSION_HEADER,
	WeeklyPullResponse,
	WeeklyPushResponse,
	SyncPullResponse,
	type WeeklyMutation,
	type WeeklyGoal,
} from "@habits/contracts";
import { createUser, makeApi, resetDb, json } from "./helpers.ts";

beforeEach(resetDb);

const sunday = "2026-12-27",
	saturday = "2027-01-02",
	next = "2027-01-03";
const pullPath = "/v1/sync/weekly/pull";
const rangePath = "/v1/weekly?from=2027-01-01&to=2027-01-02";
const id = () => crypto.randomUUID();
const at = (day: string) => day + "T15:00:00Z";

async function setup(
	goal: WeeklyGoal = { type: "duration", target: 60, step: 15 }
) {
	const api = makeApi(at(sunday), { ALLOW_SIGNUP: "true" });
	const owner = await createUser(api, "owner@example.com");
	const headers = { ...owner.auth(), [WEEKLY_VERSION_HEADER]: "1" };
	const base = { habit_id: id(), created_at: 1 };
	const version = { id: id(), effective_date: sunday, goal };
	const create = {
		...base,
		mutation_id: id(),
		type: "weekly.create",
		name: "Treinar",
		start_date: sunday,
		version,
	} as const;
	const week = { ...base, week_start: sunday, goal_version_id: version.id };
	const add = (amount: number, date = sunday) =>
		({ ...week, type: "weekly.add", mutation_id: id(), amount, date }) as const;
	const push = (
		mutation: WeeklyMutation,
		h: Record<string, string> = headers
	) =>
		api.request(
			"/v1/sync/weekly/push",
			json(
				{ protocol: 1, weekly_version: 1, mutation },
				{ method: "POST", headers: h }
			)
		);
	async function apply(m: WeeklyMutation) {
		const res = await push(m);
		expect(res.status).toBe(200);
		const receipt = WeeklyPushResponse.parse(await res.json());
		expect(receipt).toMatchObject({
			mutation_id: m.mutation_id,
			status: "applied",
		});
		return receipt;
	}
	async function read(path = pullPath, h: Record<string, string> = headers) {
		const response = await api.request(path, { headers: h });
		expect(response.status).toBe(200);
		return WeeklyPullResponse.parse(await response.json());
	}
	return { api, owner, headers, create, week, add, push, apply, read };
}

describe("weekly synchronization", () => {
	it("negotiates weekly support and keeps weekly routines out of daily views and binary writes", async () => {
		const { api, owner, create, apply, push, read, add } = await setup();
		const headers = owner.auth();
		expect((await api.request(pullPath)).status).toBe(401);
		expect(await read(pullPath, headers)).toMatchObject({
			protocol: 1,
			weekly_version: 1,
			routines: [],
			entries: [],
		});
		expect((await api.request(rangePath, { headers })).status).toBe(422);
		expect((await push(create, headers)).status).toBe(422);
		await apply(create);
		await apply(add(60));
		const facts = SyncPullResponse.parse(
			await (await api.request("/v1/sync/pull", { headers })).json()
		);
		expect(facts.changes).toMatchObject({ habits: [], completions: [] });
		expect(
			await (await api.request("/v1/day?date=" + sunday, { headers })).json()
		).toMatchObject({ possible_habits: [], completed_habit_ids: [] });
		expect(
			(
				await api.request(
					"/v1/habits/" + create.habit_id + "/completions/" + sunday,
					json({ completed: true }, { method: "PUT", headers })
				)
			).status
		).toBe(404);
		expect((await read()).entries).toHaveLength(1);
	});

	it("scopes receipts, weekly queries and mutation IDs by account", async () => {
		const { api, create, apply, push, read, add } = await setup();
		await apply(create);
		const entry = add(15);
		await apply(entry);
		const stranger = await createUser(api, "other@example.com");
		const headers = { ...stranger.auth(), [WEEKLY_VERSION_HEADER]: "1" };
		expect((await push(entry, headers)).status).toBe(404);
		expect(await read(pullPath, headers)).toMatchObject({
			routines: [],
			entries: [],
		});
		expect(
			await read(rangePath + "&habit_id=" + create.habit_id, headers)
		).toMatchObject({ routines: [], entries: [] });
		const independent = await push(
			{ ...create, habit_id: id(), name: "Outra rotina" },
			headers
		);
		expect(await independent.json()).toMatchObject({ status: "applied" });
		expect((await read()).routines).toMatchObject([{ name: create.name }]);
	});

	it("combines concurrent additions, preserves receipts across changes and rejects stale corrections", async () => {
		const { create, apply, push, week, read, add } = await setup();
		await apply(create);
		const a = add(45),
			b = add(15);
		const receipts = await Promise.all([apply(a), apply(b)]);
		expect(receipts.map((r) => r.revision).sort()).toEqual([2, 3]);
		for (const [index, mutation] of [a, b].entries()) {
			expect(await (await push(mutation)).json()).toMatchObject({
				status: "duplicate",
				revision: receipts[index]!.revision,
			});
		}
		expect((await push({ ...a, amount: 20 })).status).toBe(409);
		expect((await push({ ...a, habit_id: id() })).status).toBe(409);
		const correct = {
			...week,
			type: "weekly.correct",
			date: sunday,
			mutation_id: id(),
			expected_total: 60,
			total: 30,
			expected_revision: 1,
		} as const;
		expect((await push(correct)).status).toBe(409);
		await apply({ ...correct, expected_revision: 2, mutation_id: id() });
		const undo = {
			...week,
			type: "weekly.reverse",
			date: sunday,
			mutation_id: id(),
			entry_id: a.mutation_id,
		} as const;
		expect((await push(undo)).status).toBe(409);
		const valid = { ...undo, mutation_id: id(), entry_id: b.mutation_id };
		await apply(valid);
		expect((await push({ ...valid, mutation_id: id() })).status).toBe(409);
		const result = await read();
		expect(result.entries.map((e) => e.delta).sort((x, y) => x - y)).toEqual([
			-30, -15, 15, 45,
		]);
		expect(result.routines[0]?.revision).toBe(5);
	});

	it("paginates across the year boundary in acceptance order and returns the complete overlapping week", async () => {
		const { api, create, apply, read, add } = await setup();
		await apply(create);
		api.setNow(at(saturday));
		await apply({ ...add(5, saturday), created_at: 200 });
		await apply({ ...add(10, sunday), created_at: 100 });
		api.setNow(at(next));
		await apply({ ...add(30, next), week_start: next });
		await apply({
			...create,
			habit_id: id(),
			mutation_id: id(),
			version: { ...create.version, id: id(), effective_date: next },
			start_date: next,
		});
		const range = rangePath + "&habit_id=" + create.habit_id;
		const selected = await read(range);
		expect(selected.routines.map((r) => r.id)).toEqual([create.habit_id]);
		expect(selected.entries.map((e) => e.delta)).toEqual([5, 10]);
		for (const [path, expected, pages] of [
			[range, [5, 10], 3],
			[pullPath, [5, 10, 30], 5],
		] as const) {
			const deltas: number[] = [];
			let cursor = "";
			for (let i = 0; i < pages; i++) {
				const page = await read(
					path +
						(path.includes("?") ? "&" : "?") +
						"limit=1" +
						(cursor ? "&cursor=" + encodeURIComponent(cursor) : "")
				);
				expect(page.has_more).toBe(i < pages - 1);
				expect(page.entries.length + page.routines.length).toBe(1);
				expect(page.cursor).not.toBe(cursor);
				cursor = page.cursor;
				deltas.push(...page.entries.map((e) => e.delta));
			}
			expect(deltas).toEqual(expected);
		}
		const snapshot = await read();
		expect(
			await read(pullPath + "?cursor=" + encodeURIComponent(snapshot.cursor))
		).toMatchObject({ entries: [], routines: [], has_more: false });
		expect((await read(pullPath + "?cursor=unknown")).reset).toBe(true);
	});

	it("protects routine edits and keeps the original unit on late entries", async () => {
		const { api, create, week, add, push, apply, read } = await setup();
		await apply(create);
		const update = {
			habit_id: week.habit_id,
			created_at: 1,
			type: "weekly.update",
			mutation_id: id(),
			expected_revision: 1,
			changes: { name: "Estudar", quick_step: 30 },
		} as const;
		await apply(update);
		expect(
			(
				await push({
					...update,
					mutation_id: id(),
					changes: { name: "Conflito" },
				})
			).status
		).toBe(409);
		const set = {
			type: "weekly.set",
			habit_id: week.habit_id,
			created_at: 1,
			mutation_id: id(),
			expected_version_id: create.version.id,
			version: {
				id: id(),
				effective_date: next,
				goal: { type: "quantity", target: 15000, unit: "km", step: 1000 },
			},
		} as const;
		await apply(set);
		expect(
			(
				await push({
					...set,
					mutation_id: id(),
					version: { ...set.version, id: id() },
				})
			).status
		).toBe(409);
		api.setNow(at(next));
		await apply(add(60, saturday));
		expect((await push({ ...add(60, next), week_start: next })).status).toBe(
			409
		);
		await apply({
			...add(1000, next),
			week_start: next,
			goal_version_id: set.version.id,
		});
		expect((await read()).routines).toMatchObject([
			{ name: "Estudar", history: [create.version, set.version] },
		]);
		expect((await read()).entries.map((e) => e.delta)).toEqual([60, 1000]);
	});

	it("counts concurrent marks once and preserves the balance through an excuse", async () => {
		const { create, week, push, apply, read } = await setup({
			type: "days",
			target: 3,
		});
		await apply(create);
		const mark = {
			...week,
			type: "weekly.mark",
			mutation_id: id(),
			date: sunday,
			marked: true,
			expected_revision: 0,
		} as const;
		const same = { ...mark, mutation_id: id() };
		expect(
			(await Promise.all([push(mark), push(same)])).map((r) => r.status)
		).toEqual([200, 200]);
		expect((await read()).entries.map((e) => e.delta)).toEqual([1]);
		const excuse = {
			...week,
			type: "weekly.excuse",
			mutation_id: id(),
			excused: true,
			expected_revision: 1,
		} as const;
		await apply(excuse);
		expect(
			(
				await push({
					...mark,
					mutation_id: id(),
					marked: false,
					expected_revision: 2,
				})
			).status
		).toBe(409);
		await apply({
			...excuse,
			mutation_id: id(),
			excused: false,
			expected_revision: 2,
		});
		expect((await read()).entries.map((e) => e.delta)).toEqual([1, 0, 0]);
	});
});

it("returns one receipt for concurrent creation and protects the metadata revision", async () => {
	const { create, push, read, apply } = await setup();
	const replies = await Promise.all([push(create), push(create)]);
	const receipts = await Promise.all(
		replies.map(async (r) => WeeklyPushResponse.parse(await r.json()))
	);
	expect(receipts.map((r) => r.status).sort()).toEqual([
		"applied",
		"duplicate",
	]);
	expect(receipts.map((r) => r.revision)).toEqual([1, 1]);
	const change = {
		habit_id: create.habit_id,
		mutation_id: id(),
		created_at: 1,
		type: "weekly.update",
		expected_revision: 1,
		changes: { description: "Note", sort_key: "a0", quick_step: 25 },
	} as const;
	await apply(change);
	expect((await read()).routines[0]).toMatchObject({
		...change.changes,
		revision: 2,
		quick_step_version_id: create.version.id,
	});
	expect(await (await push(change)).json()).toMatchObject({
		revision: 2,
		status: "duplicate",
	});
	expect(
		(
			await push({
				...change,
				mutation_id: id(),
				expected_revision: 2,
				changes: { quick_step: 90 },
			})
		).status
	).toBe(422);
});

it("keeps scope-specific cursors, validates ranges and applies the 30-day window to late additions", async () => {
	const { create, push, apply, read, api, headers, add } = await setup();
	await apply(create);
	const page = await read(rangePath);
	expect(page.range).toBe(true);
	expect((await read(pullPath + "?cursor=" + page.cursor)).reset).toBe(true);
	expect(
		(
			await read(
				"/v1/weekly?from=" + next + "&to=" + next + "&cursor=" + page.cursor
			)
		).reset
	).toBe(true);
	expect(
		(await read("/v1/weekly?from=2026-12-01&to=2026-12-05")).routines
	).toHaveLength(0);
	expect(
		(
			await api.request("/v1/weekly?from=" + next + "&to=" + sunday, {
				headers,
			})
		).status
	).toBe(422);
	api.setNow(at("2027-01-26"));
	const late = add(15);
	await apply(late);
	api.setNow(at("2027-01-27"));
	expect((await push(add(10))).status).toBe(422);
	expect(await (await push(late)).json()).toMatchObject({
		status: "duplicate",
		revision: 2,
	});
	expect((await read(rangePath)).entries.map((e) => e.delta)).toEqual([15]);
});

it("preserves the partial when paused and blocks rewriting prior closed periods", async () => {
	const { api, create, push, apply, read, add } = await setup();
	await apply(create);
	await apply(add(15));
	const pause = {
		type: "weekly.update",
		expected_revision: 2,
		habit_id: create.habit_id,
		created_at: 1,
		mutation_id: id(),
		changes: {
			lifecycle: {
				end_date: null,
				pauses: [{ start_date: sunday, resume_date: saturday }],
			},
		},
	} as const;
	await apply({
		...pause,
		changes: {
			lifecycle: {
				end_date: null,
				pauses: [...pause.changes.lifecycle.pauses],
			},
		},
	});
	expect((await push(add(10))).status).toBe(409);
	api.setNow(at(saturday));
	await apply(add(20, saturday));
	expect(
		(
			await push({
				...pause,
				mutation_id: id(),
				expected_revision: 4,
				changes: { lifecycle: { end_date: null, pauses: [] } },
			})
		).status
	).toBe(422);
	expect((await read()).entries.map((e) => e.delta)).toEqual([15, 20]);
});

it("preserves four of five daily completions while independent devices finish a three-day week", async () => {
	const { api, owner, create, week, apply, push, read } = await setup({
		type: "days",
		target: 3,
	});
	const headers = owner.auth();
	const tuesday = "2026-12-29";
	api.setNow(at(tuesday));
	for (let i = 0; i < 5; i++) {
		const res = await api.request(
			"/v1/habits",
			json(
				{
					name: "Ler " + i,
					start_date: tuesday,
					schedule: { type: "weekdays", days: [2] },
				},
				{ method: "POST", headers }
			)
		);
		expect(res.status).toBe(201);
		const { habit } = (await res.json()) as { habit: { id: string } };
		if (i < 4)
			expect(
				(
					await api.request(
						"/v1/habits/" + habit.id + "/completions/" + tuesday,
						json({ completed: true }, { method: "PUT", headers })
					)
				).status
			).toBe(200);
	}
	const summary = async () =>
		(await api.request("/v1/summary?year=2026", { headers })).json();
	const before = await summary();
	expect(before).toMatchObject({
		days: expect.arrayContaining([
			expect.objectContaining({ date: tuesday, completed: 4, possible: 5 }),
		]),
	});
	await apply(create);
	const mark = (date: string, expected_revision: number) =>
		({
			...week,
			type: "weekly.mark",
			date,
			expected_revision,
			marked: true,
			mutation_id: id(),
		}) as const;
	await apply(mark(sunday, 0));
	await apply(mark("2026-12-28", 1));
	const concurrent = await Promise.all([
		push(mark(tuesday, 2)),
		push(mark(tuesday, 2)),
	]);
	expect(concurrent.map((res) => res.status)).toEqual([200, 200]);
	const { routines, entries } = await read();
	expect(entries).toHaveLength(3);
	expect(
		weeklyView(routines[0]!, entries, tuesday, tuesday)?.summary
	).toMatchObject({ total: 3, completedOn: tuesday });
	expect(await summary()).toEqual(before);
});

it("sums independent session IDs on Saturday and replays one after a time zone change without rolling the credit forward", async () => {
	const { api, owner, create, apply, add, push, read } = await setup({
		type: "sessions",
		target: 2,
	});
	await apply(create);
	api.setNow("2027-01-03T02:59:59Z");
	const a = add(1, saturday),
		b = add(1, saturday);
	const results = await Promise.all([push(a), push(b)]);
	expect(results.map((r) => r.status)).toEqual([200, 200]);
	const future = { ...add(1, next), week_start: next };
	expect((await push(future)).status).toBe(422);
	expect(
		(
			await api.request(
				"/v1/settings",
				json(
					{ timezone: "Europe/Lisbon" },
					{ method: "PATCH", headers: owner.auth() }
				)
			)
		).status
	).toBe(200);
	expect(await (await push(b)).json()).toMatchObject({ status: "duplicate" });
	await apply(future);
	const { routines, entries } = await read();
	expect(entries).toHaveLength(3);
	const r = routines[0]!;
	expect(weeklyHistory(r, entries, next).rate).toMatchObject({
		completed: 1,
		possible: 1,
	});
	expect(weeklyView(r, entries, next, next)?.summary.total).toBe(1);
	expect(weeklyView(r, entries, saturday, next)?.summary.total).toBe(2);
});
