import { it, expect } from "vitest";
import {
	weeklyReorder,
	weeklyProgress,
	createWeeklyRoutine,
} from "@habits/core";
import type { WeeklyMutation } from "@habits/contracts";
import type { WeeklyOutboxEntry } from "./weekly-outbox.ts";
import { createLocalStore } from "./store.ts";
import { openNodeDatabase } from "./testing/node-sql.ts";
import { localWeekly, projectWeekly } from "./weekly-projection.ts";

const zone = "America/Sao_Paulo";
const week = "2026-12-27",
	sat = "2027-01-02",
	sun = "2027-01-03";
const late = Date.parse("2027-01-03T02:59:00Z"),
	next = late + 120000;
const id = (n: number) =>
	"00000000-0000-7000-8000-" + String(n).padStart(12, "0");
const version = {
	id: id(1),
	effective_date: week,
	goal: { type: "duration", target: 60, step: 15 },
} as const;
const base = { habit_id: id(2), created_at: late };
const create = {
	...base,
	type: "weekly.create",
	name: "Estudar",
	mutation_id: id(3),
	start_date: sat,
	version,
} as const;
const add = {
	...base,
	type: "weekly.add",
	date: sat,
	week_start: week,
	amount: 15,
	goal_version_id: version.id,
	mutation_id: id(4),
} as const;
const edit = {
	...base,
	type: "weekly.set",
	expected_version_id: version.id,
	version: {
		...version,
		id: id(5),
		effective_date: sun,
		goal: { type: "days", target: 4 },
	},
	mutation_id: id(6),
} as const;
const habit = createWeeklyRoutine(create, sat, late)!;
const row = (mutation: WeeklyMutation): WeeklyOutboxEntry => ({
	mutation,
	state: "pending",
	originalGoal: null,
	originalName: null,
	seq: 1,
	error: null,
	revision: null,
});
async function setup() {
	const db = openNodeDatabase();
	const open = () => createLocalStore(async () => db);
	const store = open();
	await store.ensureUser("alice");
	await store.setSettings({
		timezone: zone,
		reminder_time: null,
		morning_digest_enabled: true,
		show_titles_in_notifications: true,
		created_at: 1,
		updated_at: 1,
	});
	await store.commitWeeklyPull("alice", null, [
		{
			protocol: 1,
			weekly_version: 1,
			routines: [],
			entries: [],
			cursor: "a",
			facts_seq: 0,
			has_more: false,
		},
	]);
	return { store, open };
}

it("retains a weekly reorder and its progress across an offline restart", async () => {
	const { store, open } = await setup();
	const other = {
		...create,
		habit_id: id(11),
		mutation_id: id(12),
		name: "Ler",
		version: { ...version, id: id(13) },
	};
	for (const m of [create, add, other])
		await localWeekly(store, "alice", sat, sat, late, m.habit_id, m);
	const before = await localWeekly(store, "alice", sat, sat, late);
	const target = before.routines[1]!;
	let seq = 20;
	const changes = weeklyReorder(
		before.routines,
		target.id,
		0,
		() => id(seq++),
		late
	);
	for (const op of changes)
		await localWeekly(store, "alice", sat, sat, late, op.habit_id, op);
	const after = await localWeekly(open(), "alice", sat, sat, late);
	expect(after.routines.map((r) => r.id)).toEqual([
		target.id,
		before.routines[0]!.id,
	]);
	expect(after.entries).toEqual(before.entries);
	expect(after.pending).toHaveLength(3 + changes.length);
	expect(after.blocked).toEqual([]);
});

it("projects offline creation, progress and a version change across restart and local Sunday", async () => {
	const { store, open } = await setup();
	for (const m of [create, add, edit])
		await localWeekly(store, "alice", sat, sat, late, habit.id, m);
	const reopened = open();
	const view = await localWeekly(reopened, "alice", sun, sun, next);
	expect(view.pending).toHaveLength(3);
	expect(view.blocked).toEqual([]);
	expect(view.entries).toHaveLength(0);
	expect(view.routines[0]?.history).toEqual([version, edit.version]);
	const previous = await localWeekly(reopened, "alice", sat, sat, next);
	expect(
		weeklyProgress(
			{ habit, history: previous.routines[0]!.history, today: sun },
			sat,
			previous.entries
		)?.summary
	).toMatchObject({ phase: "closed", total: 15 });
	expect(await reopened.readWeeklyRange("alice", sat, sun)).toEqual({
		routines: [],
		entries: [],
	});
});

it("replays corrections in the original week when editing the next week", async () => {
	const { store } = await setup();
	for (const m of [create, add])
		await localWeekly(store, "alice", sat, sat, late, habit.id, m);
	await localWeekly(store, "alice", sun, sun, next, habit.id, {
		...base,
		type: "weekly.correct",
		date: sat,
		week_start: week,
		goal_version_id: version.id,
		expected_revision: 1,
		expected_total: 15,
		total: 25,
		created_at: next,
		mutation_id: id(7),
	});
	const view = await localWeekly(store, "alice", sun, sun, next, habit.id, {
		...base,
		type: "weekly.update",
		changes: { name: "Ler" },
		expected_revision: 3,
		mutation_id: id(8),
		created_at: next,
	});
	expect(view.routines[0]).toMatchObject({ revision: 4, name: "Ler" });
	expect(
		(await localWeekly(store, "alice", sat, sat, next)).entries.map(
			(e) => e.delta
		)
	).toEqual([15, 10]);
});

it("blocks only the conflicting routine and leaves confirmed history unchanged", () => {
	const other = { ...habit, id: id(10) };
	const snapshot = { routines: [habit, other], entries: [] };
	const stale = row({
		...base,
		type: "weekly.update",
		expected_revision: 2,
		changes: { name: "Outra" },
		mutation_id: id(7),
	});
	const view = projectWeekly(
		snapshot,
		[stale, row(add), row({ ...add, habit_id: other.id, mutation_id: id(11) })],
		zone,
		late
	);
	expect(view.blocked).toEqual([habit.id]);
	expect(view.entries.map((e) => e.mutation.habit_id)).toEqual([other.id]);
	expect(snapshot.entries).toEqual([]);
	expect(other.revision).toBe(1);
	expect(() =>
		projectWeekly(snapshot, [{ ...stale, state: "failed" }], zone, late, add)
	).toThrow(/Sincronização/);
});
it("does not double count a receipt or an already mirrored entry", () => {
	const snapshot = {
		routines: [{ ...habit, revision: 2 }],
		entries: [{ mutation: add, delta: 15 }],
	};
	const view = projectWeekly(
		snapshot,
		[{ ...row(create), state: "applied", revision: 1 }, row(add)],
		zone,
		late
	);
	expect(view.blocked).toEqual([]);
	expect(view.routines).toEqual(snapshot.routines);
	expect(view.entries).toEqual(snapshot.entries);
});
it("keeps a conflicting addition out of the balance after a pause", () => {
	const paused = {
		...habit,
		lifecycle: {
			end_date: null,
			pauses: [{ start_date: sat, resume_date: sun }],
		},
	};
	const view = projectWeekly(
		{ routines: [paused], entries: [] },
		[row(add)],
		zone,
		late
	);
	expect(view.entries).toEqual([]);
	expect(view.blocked).toEqual([habit.id]);
});
it("guards account changes, stale effective dates and servers without weekly support", async () => {
	const { store } = await setup();
	await localWeekly(store, "alice", sat, sat, late, habit.id, create);
	await expect(
		localWeekly(store, "alice", sun, sun, next, habit.id, edit)
	).rejects.toMatchObject({ kind: "conflict" });
	await store.setWeeklyUnavailable("alice");
	expect((await localWeekly(store, "alice", sat, sat, late)).supported).toBe(
		false
	);
	await expect(
		localWeekly(store, "alice", sat, sat, late, habit.id, add)
	).rejects.toMatchObject({ kind: "invalid" });
	expect(await store.readWeeklyOutbox("alice")).toHaveLength(1);
	await store.ensureUser("bob");
	await expect(
		localWeekly(store, "alice", sat, sat, late)
	).rejects.toMatchObject({ kind: "invalid" });
});
it("projects a resumption outside the mirrored routine period", async () => {
	const { store } = await setup();
	await store.commitWeeklyPull("alice", "a", [
		{
			protocol: 1,
			weekly_version: 1,
			routines: [{ ...habit, lifecycle: { end_date: sat, pauses: [] } }],
			entries: [],
			cursor: "b",
			facts_seq: 1,
			has_more: false,
		},
	]);
	const result = await localWeekly(store, "alice", sun, sun, next, habit.id, {
		...base,
		type: "weekly.update",
		changes: { lifecycle: { end_date: null, pauses: [] } },
		expected_revision: 1,
		mutation_id: id(9),
		created_at: next,
	});
	expect(result.pending).toHaveLength(1);
	expect(result.routines[0]).toMatchObject({
		revision: 2,
		lifecycle: { end_date: null },
	});
	expect((await localWeekly(store, "alice", sun, sun, next)).routines).toEqual(
		result.routines
	);
});
