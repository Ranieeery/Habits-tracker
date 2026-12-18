import type {
	GoalPullResponse,
	GoalProgressEntry,
	Mutation,
} from "@habits/contracts";
import { describe, it, expect } from "vitest";
import { createLocalStore } from "./store.ts";
import { MIGRATIONS } from "./migrations.ts";
import { openNodeDatabase } from "./testing/node-sql.ts";

const id = (n: number) =>
	`00000000-0000-7000-8000-${String(n).padStart(12, "0")}`;
const habit = id(1);
const date = "2026-12-14";
const state: GoalPullResponse["states"][number] = {
	habit_id: habit,
	revision: 1,
	history: [
		{
			id: id(2),
			effective_date: date,
			goal: { type: "quantity", unit: "km", target: 1000, step: 100 },
		},
	],
};
function add(n: number): GoalProgressEntry {
	return {
		mutation: {
			type: "progress.add",
			mutation_id: id(n),
			created_at: 1,
			habit_id: habit,
			origin_date: date,
			goal_version_id: id(2),
			date,
			amount: 100,
		},
		delta: 100,
	};
}
const first: GoalPullResponse = {
	protocol: 1,
	goal_version: 1,
	states: [state],
	entries: [add(4)],
	cursor: "a",
	has_more: true,
	facts_seq: 4,
};
const second: GoalPullResponse = {
	...first,
	states: [],
	entries: [add(4), add(3)],
	cursor: "b",
	has_more: false,
	facts_seq: 5,
};
const pending: Mutation = {
	type: "completion.set",
	id: id(56),
	habit_id: habit,
	date,
	completed: true,
	mutation_id: id(55),
	created_at: 1,
};
describe("SQLite goal mirror", () => {
	it("upgrades v8 without altering the binary queue, exceptions, cursor or existing completions", async () => {
		const db = openNodeDatabase();
		await db.exec(
			`BEGIN; ${MIGRATIONS.slice(0, 8).join("\n")} PRAGMA user_version=8; COMMIT;`
		);
		await db.run(
			"INSERT INTO meta(key,value) VALUES ('user_id','alice'),('cursor','previous')"
		);
		await db.run(
			"INSERT INTO habits(id,name,schedule,start_date,created_at,updated_at,exceptions) VALUES(?, 'Run', ?, ?, 1, 1, ?)",
			[
				habit,
				JSON.stringify({ type: "weekdays", days: [1] }),
				date,
				JSON.stringify([{ date, kind: "excused" }]),
			]
		);
		await db.run(
			"INSERT INTO completions(id,habit_id,date,completed_at,created_at,updated_at) VALUES(?,?,?,1,1,1)",
			[id(12), habit, "2026-12-21"]
		);
		await db.run(
			"INSERT INTO outbox(mutation_id,type,habit_id,payload,created_at) VALUES(?, 'completion.set', ?, ?, 1)",
			[pending.mutation_id, habit, JSON.stringify(pending)]
		);
		const store = createLocalStore(async () => db);
		expect(await store.getGoalCursor("alice")).toBeNull();
		expect(await store.readGoals("alice", habit)).toBeNull();
		expect(await store.getMeta("cursor")).toBe("previous");
		const mirror = await store.readMirror();
		expect(mirror.habits[0]?.exceptions).toEqual([{ date, kind: "excused" }]);
		expect(mirror.completions[0]?.id).toBe(id(12));
		expect((await store.readOutbox())[0]?.mutation).toEqual(pending);
		await db.close();
	});
	it("persists ordered entries across restart, deduplicates and ignores stale responses", async () => {
		const db = openNodeDatabase();
		const store = createLocalStore(async () => db);
		await store.ensureUser("alice");
		expect(await store.applyGoalPullPage("alice", first, null)).toBe(true);
		const reopened = createLocalStore(async () => db);
		expect(await reopened.getGoalCursor("alice")).toEqual({
			cursor: "a",
			facts_seq: 4,
			has_more: true,
		});
		expect(await reopened.applyGoalPullPage("alice", second, "a")).toBe(true);
		expect(await reopened.applyGoalPullPage("alice", first, null)).toBe(false);
		expect(await reopened.applyGoalPullPage("alice", first, "b")).toBe(false);
		expect(await reopened.getGoalCursor("alice")).toEqual({
			cursor: "b",
			facts_seq: 5,
			has_more: false,
		});
		expect(await reopened.readGoals("alice", habit)).toEqual({
			history: state.history,
			revision: 1,
			entries: [add(4), add(3)],
		});
		expect(await reopened.readGoals("alice", id(8))).toBeNull();
		await db.close();
	});
	it("rejects stale account writes and removes previous goals, including after signing back in", async () => {
		const store = createLocalStore(async () => openNodeDatabase());
		await store.ensureUser("alice");
		await store.applyGoalPullPage("alice", first, null);
		expect(await store.readGoals("bob", habit)).toBeNull();
		await store.ensureUser("bob");
		expect(await store.applyGoalPullPage("alice", first, null)).toBe(false);
		await store.ensureUser("alice");
		expect(await store.readGoals("alice", habit)).toBeNull();
		expect(await store.getGoalCursor("alice")).toBeNull();
	});
	it("resets only goals for a feed reset, and both mirrors for a full rebuild", async () => {
		const store = createLocalStore(async () => openNodeDatabase());
		await store.ensureUser("alice");
		await store.setMeta("cursor", "other");
		await store.enqueue(pending, 1);
		await store.applyGoalPullPage("alice", first, null);
		const reset = {
			...first,
			states: [],
			entries: [],
			cursor: "restart",
			facts_seq: 0,
			reset: true,
		};
		expect(await store.applyGoalPullPage("alice", reset, null)).toBe(false);
		expect(await store.applyGoalPullPage("alice", reset, "a")).toBe(true);
		expect(await store.readGoals("alice", habit)).toBeNull();
		expect(await store.getMeta("cursor")).toBe("other");
		await store.applyGoalPullPage(
			"alice",
			{ ...first, entries: [add(3)] },
			"restart"
		);
		expect((await store.readGoals("alice", habit))?.entries).toEqual([add(3)]);
		await store.commitSyncPull({
			changes: { habits: [], completions: [] },
			reset: true,
			cursor: "fresh",
		});
		expect(await store.getGoalCursor("alice")).toBeNull();
		await store.applyGoalPullPage("alice", first, null);
		expect((await store.readGoals("alice", habit))?.entries).toEqual([add(4)]);
		await store.resetMirror();
		expect(await store.readGoals("alice", habit)).toBeNull();
		expect(await store.getGoalCursor("alice")).toBeNull();
		expect((await store.readOutbox())[0]?.mutation).toEqual(pending);
	});
	it("rolls back history and cursor if an entry cannot be inserted", async () => {
		const db = openNodeDatabase();
		const store = createLocalStore(async () => db);
		await store.ensureUser("alice");
		await store.applyGoalPullPage("alice", first, null);
		await db.exec(
			"CREATE TRIGGER fail BEFORE INSERT ON goal_entries BEGIN SELECT RAISE(ABORT, 'failed entry'); END;"
		);
		await expect(
			store.applyGoalPullPage(
				"alice",
				{ ...second, states: [{ ...state, revision: 2 }] },
				"a"
			)
		).rejects.toThrow("failed entry");
		expect((await store.getGoalCursor("alice"))?.cursor).toBe("a");
		expect((await store.readGoals("alice", habit))?.revision).toBe(1);
		await db.close();
	});
});

it("accepts entries before a later page supplies their version history", async () => {
	const store = createLocalStore(async () => openNodeDatabase());
	await store.ensureUser("alice");
	await store.applyGoalPullPage("alice", { ...first, states: [] }, null);
	expect(await store.readGoals("alice", habit)).toBeNull();
	await store.applyGoalPullPage(
		"alice",
		{ ...second, states: [state], entries: [] },
		"a"
	);
	expect((await store.readGoals("alice", habit))?.entries).toEqual(
		first.entries
	);
});
