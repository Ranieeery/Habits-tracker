import type {
	WeeklyProgressEntry,
	WeeklyPullResponse,
	WeeklyRoutine,
} from "@habits/contracts";

import { it, expect } from "vitest";
import { MIGRATIONS } from "./migrations.ts";
import { createLocalStore } from "./store.ts";
import { openNodeDatabase } from "./testing/node-sql.ts";

const id = (n: number) =>
	"00000000-0000-7000-8000-" + String(n).padStart(12, "0");
const sunday = "2026-12-27";
const version = {
	id: id(2),
	effective_date: sunday,
	goal: { type: "duration", target: 60, step: 15 },
} as const;
const routine: WeeklyRoutine = {
	id: id(1),
	name: "Estudar",
	description: "",
	sort_key: "a1",
	start_date: sunday,
	lifecycle: { end_date: null, pauses: [] },
	archived_at: null,
	deleted_at: null,
	created_at: 1,
	updated_at: 2,
	revision: 3,
	history: [version],
	quick_step: null,
};
const fields = {
	habit_id: routine.id,
	week_start: sunday,
	goal_version_id: version.id,
	date: sunday,
};
const first: WeeklyProgressEntry = {
	mutation: {
		...fields,
		created_at: 20,
		type: "weekly.add",
		amount: 45,
		mutation_id: id(3),
	},
	delta: 45,
};
const correction: WeeklyProgressEntry = {
	mutation: {
		...fields,
		created_at: 10,
		type: "weekly.correct",
		total: 30,
		expected_total: 45,
		expected_revision: 1,
		mutation_id: id(4),
	},
	delta: -15,
};
const page: WeeklyPullResponse = {
	protocol: 1,
	weekly_version: 1,
	routines: [routine],
	entries: [],
	cursor: "a",
	has_more: false,
	facts_seq: 5,
};

async function setup() {
	const db = openNodeDatabase();
	const open = () => createLocalStore(async () => db);
	const store = open();
	await store.ensureUser("alice");
	await store.commitWeeklyPull("alice", null, [page]);
	return { store, open, db };
}
it("keeps v11 cursors on upgrade but requires a complete negotiated pull", async () => {
	const db = openNodeDatabase();
	await db.exec(
		`BEGIN; ${MIGRATIONS.slice(0, 11).join("\n")} PRAGMA user_version=11; COMMIT;`
	);
	await db.exec(
		"INSERT INTO meta(key,value) VALUES ('user_id','alice'); INSERT INTO weekly_sync VALUES ('alice','a',5,0);"
	);
	const store = createLocalStore(async () => db);
	expect(await store.getWeeklyCursor("alice")).toMatchObject({ cursor: "a" });
	await expect(store.enqueueWeekly("alice", first.mutation)).rejects.toThrow(
		"unavailable"
	);
	await expect(
		store.commitWeeklyPull("alice", "a", [
			{ ...page, cursor: "b", has_more: true },
		])
	).rejects.toThrow("Incomplete");
	await store.commitWeeklyPull("alice", "a", [page]);
	await store.enqueueWeekly("alice", first.mutation);
	await store.setWeeklyUnavailable("alice");
	await expect(
		store.enqueueWeekly("alice", correction.mutation)
	).rejects.toThrow("unavailable");
	expect(await store.counts()).toEqual({ pending: 1, failed: 0 });
	await db.close();
});
it("preserves acknowledgements through restart and reset until the receipt revision arrives", async () => {
	const { store, db, open } = await setup();
	const update = {
		type: "weekly.update",
		habit_id: routine.id,
		mutation_id: id(5),
		created_at: 2,
		expected_revision: 3,
		changes: { name: "Ler" },
	} as const;
	await store.enqueueWeekly("alice", update, version.goal, routine.name);
	await store.settleWeekly("alice", update.mutation_id, null, 4);
	await store.resetMirror();
	const reopened = open();
	expect(await reopened.getMeta("weekly_version")).toBeNull();
	await reopened.commitWeeklyPull("alice", null, [page]);
	expect(await reopened.readWeeklyOutbox("alice")).toMatchObject([
		{
			state: "applied",
			revision: 4,
			originalName: routine.name,
			originalGoal: version.goal,
		},
	]);
	expect(await reopened.counts()).toEqual({ pending: 1, failed: 0 });
	const next = {
		...page,
		cursor: "b",
		facts_seq: 6,
		routines: [{ ...routine, name: "Ler", revision: 4 }],
	};
	await expect(
		reopened.commitWeeklyPull("alice", "a", [
			{ ...next, has_more: true },
			{ ...next, range: true },
		])
	).rejects.toThrow("Stale");
	expect((await reopened.readWeeklyRoutine("alice", routine.id))?.name).toBe(
		routine.name
	);
	expect(await reopened.counts()).toEqual({ pending: 1, failed: 0 });
	await reopened.commitWeeklyPull("alice", "a", [next]);
	expect(await reopened.readWeeklyOutbox("alice")).toEqual([]);
	expect((await reopened.readWeeklyRoutine("alice", routine.id))?.name).toBe(
		"Ler"
	);
	await db.close();
});
it("resolves stale corrections in place and protects the date, total and version", async () => {
	const { store, db } = await setup();
	const m = correction.mutation;
	if (m.type !== "weekly.correct") throw new Error("Expected correction");
	await store.enqueueWeekly("alice", m);
	await store.enqueueWeekly("alice", first.mutation);
	await store.settleWeekly("alice", m.mutation_id, {
		code: "conflict",
		message: "Conflict",
	});
	expect(await store.counts()).toEqual({ pending: 1, failed: 1 });
	const next = { ...m, mutation_id: id(6), expected_revision: 2 };
	for (const change of [
		{ date: "2026-12-28" },
		{ goal_version_id: id(7) },
		{ total: 1 },
		{ mutation_id: m.mutation_id },
	])
		await expect(
			store.resolveWeekly("alice", m.mutation_id, { ...next, ...change }, "a")
		).rejects.toThrow("Stale");
	await expect(
		store.resolveWeekly("alice", m.mutation_id, next, "b")
	).rejects.toThrow("Stale");
	await store.resolveWeekly("alice", m.mutation_id, next, "a");
	expect(
		(await store.readWeeklyOutbox("alice")).map((row) => row.mutation)
	).toEqual([next, first.mutation]);
	await store.settleWeekly("alice", next.mutation_id, {
		code: "conflict",
		message: "Conflict",
	});
	await store.resolveWeekly("alice", next.mutation_id);
	expect(await store.counts()).toEqual({ pending: 1, failed: 0 });
	await db.close();
});
it("isolates accounts and discards stale writes after switching", async () => {
	const { store, db } = await setup();
	await store.enqueueWeekly("alice", first.mutation);
	await store.ensureUser("bob");
	expect(await store.readWeeklyOutbox("alice")).toEqual([]);
	expect(await store.counts()).toEqual({ pending: 0, failed: 0 });
	expect(await store.getMeta("weekly_version")).toBeNull();
	await expect(store.commitWeeklyPull("alice", "a", [page])).rejects.toThrow(
		"Account changed"
	);
	await expect(
		store.settleWeekly("alice", first.mutation.mutation_id, null, 3)
	).rejects.toThrow("Account changed");
	await db.close();
});

it("rejects a write when sync changed the snapshot between projection and enqueue", async () => {
	const { store, db } = await setup();
	await store.commitWeeklyPull("alice", "a", [
		{ ...page, cursor: "b", facts_seq: 6, routines: [], entries: [] },
	]);
	await expect(
		store.enqueueWeekly(
			"alice",
			first.mutation,
			version.goal,
			routine.name,
			"a"
		)
	).rejects.toThrow("Stale");
	expect(await store.readWeeklyOutbox("alice")).toEqual([]);
	await db.close();
});
