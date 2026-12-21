import { it, expect } from "vitest";
import type {
	WeeklyMutation,
	WeeklyPullResponse,
	WeeklyProgressEntry,
	WeeklyRoutine,
} from "@habits/contracts";
import { createApiClient } from "@habits/api-client";
import { localWeekly } from "../local/weekly-projection.ts";
import { createLocalStore } from "../local/store.ts";
import { openNodeDatabase } from "../local/testing/node-sql.ts";
import { createFakeServer } from "../local/testing/fake-server.ts";
import { createSyncEngine } from "./engine.ts";
import { createSyncTransport, TransportError } from "./transport.ts";

const user = "alice",
	sunday = "2026-12-27",
	saturday = "2027-01-02";
const now = Date.parse("2027-01-03T15:00:00Z");
const id = () => crypto.randomUUID();
const version = {
	id: id(),
	effective_date: sunday,
	goal: { type: "duration", target: 60, step: 15 },
} as const;
const routine: WeeklyRoutine = {
	id: id(),
	name: "Ler",
	description: "",
	sort_key: "",
	start_date: sunday,
	lifecycle: { end_date: null, pauses: [] },
	archived_at: null,
	deleted_at: null,
	created_at: 1,
	updated_at: 1,
	revision: 1,
	history: [version],
	quick_step: null,
};
const add = () =>
	({
		type: "weekly.add",
		habit_id: routine.id,
		week_start: sunday,
		date: saturday,
		goal_version_id: version.id,
		mutation_id: id(),
		amount: 15,
		created_at: now - 86400000,
	}) as const;
const flags = { protocol: 1, weekly_version: 1 } as const;
const missing = new TransportError({
	kind: "rejected",
	status: 404,
	error: { code: "not_found", message: "No route" },
});
async function setup() {
	const db = openNodeDatabase();
	const open = () => createLocalStore(async () => db);
	const store = open();
	await store.ensureUser(user);
	const server = createFakeServer(now);
	const entries: WeeklyProgressEntry[] = [];
	const calls: WeeklyMutation[] = [];
	const page = (): WeeklyPullResponse => ({
		...flags,
		routines: [{ ...routine, revision: 1 + entries.length }],
		entries: [...entries],
		cursor: "w" + entries.length,
		facts_seq: 1 + entries.length,
		has_more: false,
	});
	server.weekly = {
		pull: async () => page(),
		push: async (mutation) => {
			calls.push(mutation);
			const duplicate = entries.some(
				(e) => e.mutation.mutation_id === mutation.mutation_id
			);
			if (!duplicate && mutation.type === "weekly.add")
				entries.push({ mutation, delta: mutation.amount });
			return {
				...flags,
				status: duplicate ? "duplicate" : "applied",
				revision: 1 + entries.length,
				mutation_id: mutation.mutation_id,
			};
		},
	};
	const start = (local = store) => {
		const engine = createSyncEngine({
			store: local,
			transport: server,
			owner: id(),
			now: () => now,
			random: () => 0.5,
			timers: { setTimeout: () => 0, clearTimeout: () => {} },
			onUnauthorized: () => {},
			onDataChanged: () => {},
		});
		engine.start();
		return engine;
	};
	const engine = start();
	expect(await engine.sync("launch")).toBe("synced");
	return {
		open,
		start,
		engine,
		store,
		weekly: server.weekly,
		page,
		calls,
		entries,
	};
}

it("retries a lost receipt after restart on Sunday with the original Saturday and ID", async () => {
	const { store, open, start, engine, weekly, calls } = await setup();
	const mutation = add();
	await store.enqueueWeekly(user, mutation);
	const push = weekly.push;
	weekly.push = async (m) => {
		await push(m);
		throw new TypeError("Disconnected");
	};
	expect(await engine.sync("manual")).toBe("offline");
	await engine.stop();
	weekly.push = push;
	const local = open();
	expect(await start(local).sync("network")).toBe("synced");
	expect(calls).toEqual([mutation, mutation]);
	expect(await local.readWeeklyOutbox(user)).toEqual([]);
	expect(
		(await local.readWeeklyRange(user, saturday, saturday))?.entries
	).toEqual([{ mutation, delta: 15 }]);
});

it("retains a stale offline reorder for review after a remote edit and progress on another device", async () => {
	const { store, open, start, engine, weekly, entries, page } = await setup();
	const change = {
		type: "weekly.update",
		habit_id: routine.id,
		mutation_id: id(),
		created_at: now,
		expected_revision: 1,
		changes: { sort_key: "a1" },
	} as const;
	await localWeekly(store, user, saturday, saturday, now, routine.id, change);
	await engine.stop();
	const local = open();
	expect(
		(await localWeekly(local, user, saturday, saturday, now)).routines[0]
			?.sort_key
	).toBe("a1");
	entries.push({ mutation: add(), delta: 15 });
	weekly.pull = async () => ({
		...page(),
		routines: [
			{ ...routine, name: "Changed remotely", revision: 3, sort_key: "a2" },
		],
	});
	let attempts = 0;
	weekly.push = async () => {
		attempts++;
		throw new TransportError({
			kind: "rejected",
			status: 409,
			error: {
				code: "conflict",
				message: "Changed",
				details: { reason: "stale_revision" },
			},
		});
	};
	const restarted = start(local);
	expect(await restarted.sync("network")).toBe("synced");
	expect(await restarted.sync("manual")).toBe("synced");
	expect(attempts).toBe(1);
	const view = await localWeekly(local, user, saturday, saturday, now);
	expect(view.routines[0]).toMatchObject({
		name: "Changed remotely",
		sort_key: "a2",
	});
	expect(view.entries).toEqual(entries);
	expect(view.blocked).toEqual([routine.id]);
	expect(view.pending).toMatchObject([{ state: "failed", mutation: change }]);
});

it("keeps conflicting edits for review and blocks later operations for that routine", async () => {
	const { store, engine, weekly } = await setup();
	await store.enqueueWeekly(user, add());
	await store.enqueueWeekly(user, add());
	let pushes = 0;
	weekly.push = async () => {
		pushes++;
		throw new TransportError({
			kind: "rejected",
			status: 409,
			error: {
				code: "conflict",
				message: "Changed",
				details: { reason: "stale_goal" },
			},
		});
	};
	expect(await engine.sync("network")).toBe("synced");
	expect(await engine.sync("manual")).toBe("synced");
	expect(pushes).toBe(1);
	expect(engine.getStatus()).toMatchObject({ failed: 1, pending: 1 });
	expect(await store.readWeeklyOutbox(user)).toMatchObject([
		{ state: "failed" },
		{ state: "pending" },
	]);
});

it("preserves queued writes and cached weeks when the server rolls back", async () => {
	const { store, engine, weekly, calls } = await setup();
	const pull = weekly.pull;
	weekly.pull = async () => {
		throw missing;
	};
	expect(await engine.sync("network")).toBe("synced");
	expect(await store.getMeta("weekly_version")).not.toBe("1");
	weekly.pull = pull;
	expect(await engine.sync("network")).toBe("synced");
	await store.enqueueWeekly(user, add());
	weekly.pull = async () => {
		throw missing;
	};
	expect(await engine.sync("manual")).toBe("failed");
	expect(calls).toEqual([]);
	expect(await store.readWeeklyOutbox(user)).toMatchObject([
		{ state: "pending" },
	]);
	expect(await store.getWeeklyCursor(user)).toMatchObject({ cursor: "w0" });
});

it("publishes all pages together and resumes acknowledged writes without resending", async () => {
	const { store, engine, weekly, page, calls } = await setup();
	await store.enqueueWeekly(user, add());
	let fail = true;
	weekly.pull = async (cursor) => {
		if (cursor === "mid") {
			if (fail) throw new TypeError("offline");
			return { ...page(), routines: [] };
		}
		return { ...page(), cursor: "mid", entries: [], has_more: true };
	};
	expect(await engine.sync("manual")).toBe("offline");
	expect(await store.getWeeklyCursor(user)).toMatchObject({ cursor: "w0" });
	expect(await store.readWeeklyOutbox(user)).toMatchObject([
		{ state: "applied" },
	]);
	fail = false;
	expect(await engine.sync("network")).toBe("synced");
	expect(await store.readWeeklyOutbox(user)).toEqual([]);
	expect(calls).toHaveLength(1);
});
it("discards pages from an earlier account", async () => {
	const { store, engine, weekly, page } = await setup();
	await store.enqueueWeekly(user, add());
	weekly.pull = async () => {
		await store.ensureUser("bob");
		return page();
	};
	expect(await engine.sync("manual")).toBe("failed");
	expect(await store.getWeeklyCursor("bob")).toBeNull();
	expect(await store.readWeeklyOutbox("bob")).toEqual([]);
});
it("sends protocol 1 and the weekly capability only on weekly writes", async () => {
	const mutation = add();
	const requests: Request[] = [];
	const api = createApiClient({
		baseUrl: "https://test.invalid",
		fetch: async (input, init) => {
			const request = new Request(input, init);
			requests.push(request);
			return Response.json(
				request.method === "GET"
					? {
							...flags,
							routines: [],
							entries: [],
							has_more: false,
							cursor: "a",
							facts_seq: 1,
						}
					: {
							...flags,
							status: "applied",
							revision: 2,
							mutation_id: mutation.mutation_id,
						}
			);
		},
	});
	const { weekly } = createSyncTransport(api, {
		clockSkewMs: () => null,
		lastRetryAfterMs: () => null,
	});
	await weekly!.pull("a", 5);
	await weekly!.push(mutation);
	expect(requests[0]!.url).toContain("/v1/sync/weekly/pull?cursor=a&limit=5");
	expect(requests[1]!.headers.get("X-Habits-Weekly-Version")).toBe("1");
	expect(await requests[1]!.json()).toEqual({ ...flags, mutation });
});

it("disables new writes on a rollback after negotiation and retries the original mutation", async () => {
	const { store, engine, weekly, calls } = await setup();
	const mutation = add();
	await store.enqueueWeekly(user, mutation);
	const push = weekly.push;
	weekly.push = async () => {
		throw missing;
	};
	expect(await engine.sync("manual")).toBe("failed");
	expect(await store.getMeta("weekly_version")).not.toBe("1");
	expect(await store.readWeeklyOutbox(user)).toMatchObject([
		{ state: "pending" },
	]);
	weekly.push = push;
	expect(await engine.sync("manual")).toBe("synced");
	expect(calls).toEqual([mutation]);
});
it("keeps retryable conflicts pending and rejects a mismatched receipt", async () => {
	const { store, engine, weekly } = await setup();
	await store.enqueueWeekly(user, add());
	weekly.push = async () => {
		throw new TransportError({
			kind: "rejected",
			status: 409,
			error: {
				code: "conflict",
				message: "Busy",
				details: { reason: "retry" },
			},
		});
	};
	expect(await engine.sync("manual")).toBe("failed");
	weekly.push = async () => ({
		...flags,
		mutation_id: id(),
		status: "applied",
		revision: 2,
	});
	expect(await engine.sync("manual")).toBe("failed");
	expect(await store.readWeeklyOutbox(user)).toMatchObject([
		{ state: "pending" },
	]);
});
it("rejects stalled pagination and rebuilds after a reset", async () => {
	const { store, engine, weekly, page } = await setup();
	weekly.pull = async () => ({ ...page(), has_more: true });
	expect(await engine.sync("manual")).toBe("failed");
	weekly.pull = async (cursor) =>
		cursor === "zero"
			? { ...page(), cursor: "done" }
			: {
					...page(),
					routines: [],
					cursor: "zero",
					has_more: true,
					reset: true,
				};
	expect(await engine.sync("manual")).toBe("synced");
	expect(await store.getWeeklyCursor(user)).toMatchObject({ cursor: "done" });
});
