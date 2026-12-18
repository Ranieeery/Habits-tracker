import { beforeEach, describe, expect, it } from "vitest";
import {
	GoalPullResponse,
	GOAL_VERSION_HEADER,
	SyncPullResponse,
	type Habit,
	type GoalMutation,
} from "@habits/contracts";
import { createUser, makeApi, resetDb, json } from "./helpers.ts";

beforeEach(resetDb);
const monday = "2026-12-14";
const tuesday = "2026-12-15";
const id = () => crypto.randomUUID();
async function setup() {
	const api = makeApi(monday + "T15:00:00Z", {
		ALLOW_SIGNUP: "true",
		RECURRING_OVERDUE_FROM: "2026-12-01",
	});
	const user = await createUser(api, "owner@example.com");
	const headers = { ...user.auth(), [GOAL_VERSION_HEADER]: "1" };
	const response = await api.request(
		"/v1/habits",
		json(
			{
				name: "Estudar",
				start_date: monday,
				schedule: { type: "weekdays", days: [1, 4] },
			},
			{ method: "POST", headers }
		)
	);
	expect(response.status).toBe(201);
	const { habit } = (await response.json()) as { habit: Habit };
	const version = {
		id: id(),
		effective_date: monday,
		goal: { type: "duration", target: 60, step: 15 },
	} as const;
	const base = { habit_id: habit.id, created_at: 1 };
	const set = {
		...base,
		type: "goal.set",
		version,
		expected_version_id: null,
		mutation_id: id(),
	} as const;
	const fields = {
		...base,
		goal_version_id: version.id,
		origin_date: monday,
		date: monday,
	};
	const add = (amount: number, date = monday) =>
		({
			...fields,
			type: "progress.add",
			mutation_id: id(),
			amount,
			date,
		}) as const;
	const push = (
		mutation: GoalMutation,
		h = headers as Record<string, string>
	) =>
		api.request(
			"/v1/sync/goals/push",
			json(
				{ protocol: 1, goal_version: 1, mutation },
				{ method: "POST", headers: h }
			)
		);
	async function pull(query = "", h = headers as Record<string, string>) {
		const response = await api.request("/v1/sync/goals/pull" + query, {
			headers: h,
		});
		expect(response.status).toBe(200);
		return GoalPullResponse.parse(await response.json());
	}
	async function facts(h = headers as Record<string, string>, query = "") {
		const response = await api.request("/v1/sync/pull" + query, { headers: h });
		return SyncPullResponse.parse(await response.json());
	}
	return { api, user, headers, habit, set, add, push, pull, facts, fields };
}

describe("goal synchronization", () => {
	it("negotiates the extension, rejects unsupported requests and isolates accounts", async () => {
		const { api, user, push, pull, set, add } = await setup();
		expect((await api.request("/v1/sync/goals/pull")).status).toBe(401);
		expect(await pull()).toMatchObject({
			protocol: 1,
			goal_version: 1,
			states: [],
			entries: [],
		});
		expect((await push(set, user.auth())).status).toBe(422);
		expect((await push(set)).status).toBe(200);
		expect(await (await push(set)).json()).toMatchObject({
			status: "duplicate",
		});
		expect(
			(await push({ ...set, version: { ...set.version, id: id() } })).status
		).toBe(409);
		const other = await createUser(api, "other@example.com");
		const h = { ...other.auth(), [GOAL_VERSION_HEADER]: "1" };
		expect((await push(add(10), h)).status).toBe(404);
		expect(await pull("", h)).toMatchObject({ states: [], entries: [] });
		expect((await push(add(-1))).status).toBe(422);
		expect((await push({ ...add(10), goal_version_id: id() })).status).toBe(
			409
		);
	});
	it("combines concurrent increments, detects a stale correction and retracts just one contribution", async () => {
		const { push, pull, facts, add, set, fields } = await setup();
		expect((await push(set)).status).toBe(200);
		const a = add(45),
			b = add(15);
		const results = await Promise.all([push(a), push(b)]);
		expect(results.map((r) => r.status)).toEqual([200, 200]);
		expect(await (await push(a)).json()).toMatchObject({ status: "duplicate" });
		expect((await facts()).changes.completions).toMatchObject([
			{ date: monday, deleted_at: null },
		]);
		const correct = {
			...fields,
			mutation_id: id(),
			type: "progress.correct",
			expected_revision: 1,
			expected_total: 45,
			total: 20,
		} as const;
		expect((await push(correct)).status).toBe(409);
		const reverse = {
			...fields,
			mutation_id: id(),
			type: "progress.reverse",
			entry_id: a.mutation_id,
		} as const;
		expect((await push(reverse)).status).toBe(200);
		expect((await push({ ...reverse, mutation_id: id() })).status).toBe(409);
		expect((await facts()).changes.completions[0]?.deleted_at).toEqual(
			expect.any(Number)
		);
		const snapshot = await pull();
		expect(snapshot.entries.map((e) => e.delta).sort((x, y) => x - y)).toEqual([
			-45, 15, 45,
		]);
		expect(snapshot.states[0]?.revision).toBe(4);
		expect(await pull("?cursor=" + snapshot.cursor)).toMatchObject({
			states: [],
			entries: [],
			has_more: false,
		});
	});
	it("credits the recovery, then moves the completion back without double counting", async () => {
		const { api, push, set, add, fields, facts, pull } = await setup();
		await push(set);
		await push(add(45));
		api.setNow(tuesday + "T15:00:00Z");
		expect((await push(add(15, tuesday))).status).toBe(200);
		expect((await facts()).changes.completions).toMatchObject([
			{ date: tuesday, deleted_at: null },
		]);
		expect(
			(
				await push({
					...fields,
					mutation_id: id(),
					type: "progress.correct",
					expected_revision: 2,
					expected_total: 45,
					total: 60,
				})
			).status
		).toBe(200);
		const completions = (await facts()).changes.completions;
		expect(
			completions.filter((r) => r.deleted_at === null).map((r) => r.date)
		).toEqual([monday]);
		expect(completions.find((r) => r.date === tuesday)?.deleted_at).toEqual(
			expect.any(Number)
		);
		const entries = [];
		let query = "?limit=1";
		for (let i = 0; i < 4; i++) {
			const page = await pull(query);
			expect(page.entries.length + page.states.length).toBe(1);
			entries.push(...page.entries);
			expect(page.has_more).toBe(i !== 3);
			query = "?limit=1&cursor=" + page.cursor;
		}
		expect(entries).toHaveLength(3);
		expect((await pull("?cursor=1.100")).reset).toBe(true);
		expect((await pull("?cursor=g1.9999999.0")).reset).toBe(true);
	});
	it("keeps a partial through postponement, undo, exceptions, pause and ending", async () => {
		const { api, habit, headers, push, set, add, pull, facts } = await setup();
		const path = "/v1/habits/" + habit.id;
		const post = (suffix: string, body: unknown, method = "POST") =>
			api.request(path + suffix, json(body, { headers, method }));
		expect((await push(set)).status).toBe(200);
		expect((await push(add(45))).status).toBe(200);
		const move = id();
		expect(
			(
				await post("/reschedules", {
					id: move,
					original_date: monday,
					from_date: monday,
					to_date: tuesday,
					sequence: 1,
				})
			).status
		).toBe(201);
		expect((await push(add(15))).status).toBe(409);
		expect(
			(
				await api.request(path + "/reschedules/" + move, {
					headers,
					method: "DELETE",
				})
			).status
		).toBe(200);
		for (const kind of ["excused", "missed"]) {
			const exception = { kind, date: monday };
			expect(
				(await post("/exceptions", { date: monday, exception, expected: null }))
					.status
			).toBe(200);
			expect((await push(add(15))).status).toBe(409);
			expect(
				(
					await post("/exceptions", {
						date: monday,
						exception: null,
						expected: exception,
					})
				).status
			).toBe(200);
		}
		const pause = {
			end_date: null,
			pauses: [{ start_date: monday, resume_date: tuesday }],
		};
		expect(
			(await post("", { lifecycle: pause, expected_lifecycle: null }, "PATCH"))
				.status
		).toBe(200);
		expect((await push(add(15))).status).toBe(409);
		expect(
			(
				await post(
					"",
					{
						lifecycle: { ...pause, end_date: monday },
						expected_lifecycle: pause,
					},
					"PATCH"
				)
			).status
		).toBe(200);
		api.setNow(tuesday + "T15:00:00Z");
		expect((await push(add(15, tuesday))).status).toBe(409);
		expect((await pull()).entries.map((e) => e.delta)).toEqual([45]);
		expect((await facts()).changes.completions).toHaveLength(0);
	});
	it("credits surplus once, reopens on correction and preserves previous units when reverting to binary", async () => {
		const { api, habit, headers, push, set, add, pull, facts, fields } =
			await setup();
		await push(set);
		for (const n of [45, 15, 10]) expect((await push(add(n))).status).toBe(200);
		expect((await facts()).changes.completions).toMatchObject([
			{ date: monday, deleted_at: null },
		]);
		expect(
			(
				await push({
					...fields,
					mutation_id: id(),
					type: "progress.correct",
					expected_revision: 3,
					expected_total: 70,
					total: 50,
				})
			).status
		).toBe(200);
		expect((await facts()).changes.completions[0]?.deleted_at).toEqual(
			expect.any(Number)
		);
		const thursday = "2026-12-17";
		const distance = {
			id: id(),
			effective_date: thursday,
			goal: { type: "quantity", unit: "km", target: 300, step: 100 },
		} as const;
		expect(
			(
				await push({
					...set,
					mutation_id: id(),
					expected_version_id: set.version.id,
					version: distance,
				})
			).status
		).toBe(200);
		api.setNow(thursday + "T15:00:00Z");
		for (const n of [100, 200])
			expect(
				(
					await push({
						...add(n, thursday),
						goal_version_id: distance.id,
						origin_date: thursday,
					})
				).status
			).toBe(200);
		const next = "2026-12-21";
		const binary = {
			id: id(),
			effective_date: next,
			goal: { type: "binary" },
		} as const;
		expect(
			(
				await push({
					...set,
					mutation_id: id(),
					expected_version_id: distance.id,
					version: binary,
				})
			).status
		).toBe(200);
		api.setNow(next + "T15:00:00Z");
		const toggle = (date: string) =>
			api.request(
				"/v1/habits/" + habit.id + "/completions/" + date,
				json({ completed: true }, { method: "PUT", headers })
			);
		expect((await toggle(thursday)).status).toBe(409);
		expect((await toggle(next)).status).toBe(200);
		expect((await pull()).states[0]?.history).toEqual([
			set.version,
			distance,
			binary,
		]);
		expect((await pull()).entries.map((e) => e.delta)).toEqual([
			45, 15, 10, -20, 100, 200,
		]);
		expect(
			(await facts()).changes.completions
				.filter((c) => c.deleted_at === null)
				.map((c) => c.date)
		).toEqual([thursday, next]);
	});
	it("locks the version once touched even after a reversal", async () => {
		const { push, set, add, fields, pull } = await setup();
		await push(set);
		const first = add(10);
		await push(first);
		await push({
			...fields,
			type: "progress.reverse",
			mutation_id: id(),
			entry_id: first.mutation_id,
		});
		const edit = {
			...set,
			mutation_id: id(),
			expected_version_id: set.version.id,
			version: {
				...set.version,
				id: id(),
				goal: { ...set.version.goal, target: 75 },
			},
		};
		expect((await push(edit)).status).toBe(409);
		expect(
			(
				await push({
					...edit,
					version: { ...edit.version, effective_date: "2026-12-17" },
				})
			).status
		).toBe(200);
		expect(
			(await pull()).states[0]?.history.map((v) => v.effective_date)
		).toEqual([monday, "2026-12-17"]);
	});
	it("removes the old binary row on a legacy pull and prevents direct or queued toggles", async () => {
		const { api, user, headers, habit, push, set, facts } = await setup();
		const before = await facts(user.auth());
		expect(before.changes.habits[0]?.deleted_at).toBeNull();
		expect((await push(set)).status).toBe(200);
		const legacy = await facts(user.auth(), "?cursor=" + before.cursor);
		expect(legacy.changes.habits[0]?.deleted_at).toEqual(expect.any(Number));
		expect((await facts()).changes.habits[0]?.deleted_at).toBeNull();
		for (const h of [user.auth(), headers]) {
			const toggle = await api.request(
				"/v1/habits/" + habit.id + "/completions/" + monday,
				json({ completed: true }, { method: "PUT", headers: h })
			);
			expect([404, 409]).toContain(toggle.status);
			const queued = await api.request(
				"/v1/sync/push",
				json(
					{
						protocol: 1,
						mutations: [
							{
								type: "completion.set",
								mutation_id: id(),
								created_at: 1,
								id: id(),
								habit_id: habit.id,
								date: monday,
								completed: true,
							},
						],
					},
					{ method: "POST", headers: h }
				)
			);
			expect(await queued.json()).toMatchObject({
				results: [{ status: "rejected" }],
			});
		}
		expect((await facts()).changes.completions).toHaveLength(0);
	});
});
