import type {
	WeeklyProgressEntry,
	WeeklyPullResponse,
	WeeklyRoutine,
} from "@habits/contracts";
import { weeklyProgress } from "@habits/core";
import { it, expect } from "vitest";
import { MIGRATIONS, migrate } from "./migrations.ts";
import { createLocalStore } from "./store.ts";
import { openNodeDatabase } from "./testing/node-sql.ts";

const id = (n: number) =>
	"00000000-0000-7000-8000-" + String(n).padStart(12, "0");
const sunday = "2026-12-27",
	friday = "2027-01-01",
	saturday = "2027-01-02",
	next = "2027-01-03";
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
	entries: [first, correction],
	cursor: "a",
	has_more: false,
	facts_seq: 5,
};
const reset: WeeklyPullResponse = {
	...page,
	routines: [],
	entries: [],
	cursor: "empty",
	has_more: true,
	facts_seq: 0,
	reset: true,
};

async function setup() {
	const db = openNodeDatabase();
	const open = () => createLocalStore(async () => db);
	const store = open();
	await store.ensureUser("alice");
	return { store, open, db };
}

it("upgrades v10 without changing the P2 snapshot, receipts or pending operations", async () => {
	const db = openNodeDatabase();
	await db.exec(
		`BEGIN; ${MIGRATIONS.slice(0, 10).join("\n")} PRAGMA user_version=10; COMMIT;`
	);
	await db.run(
		"INSERT INTO meta(key,value) VALUES ('user_id','alice'),('cursor','binary')"
	);
	await db.run("INSERT INTO goal_sync VALUES ('alice','old',8,0)");
	await db.run("INSERT INTO goal_states VALUES ('alice',?,1,?)", [
		routine.id,
		JSON.stringify([version]),
	]);
	const pending = {
		type: "progress.add",
		mutation_id: id(8),
		habit_id: routine.id,
		created_at: 1,
		amount: 15,
		origin_date: sunday,
		date: sunday,
		goal_version_id: version.id,
	};
	await db.run(
		"INSERT INTO goal_outbox(user_id,mutation_id,payload) VALUES('alice',?,?)",
		[pending.mutation_id, JSON.stringify(pending)]
	);
	const store = createLocalStore(async () => db);
	expect(await store.getWeeklyCursor("alice")).toBeNull();
	expect(await db.first("PRAGMA user_version")).toMatchObject({
		user_version: MIGRATIONS.length,
	});
	expect(await migrate(db)).toBe(MIGRATIONS.length);
	expect(await store.getMeta("cursor")).toBe("binary");
	expect(await store.getGoalCursor("alice")).toMatchObject({
		cursor: "old",
		facts_seq: 8,
	});
	expect(await store.readGoals("alice", routine.id)).toMatchObject({
		history: [version],
	});
	expect((await store.readGoalOutbox("alice"))[0]?.mutation).toEqual(pending);
	await db.close();
});

it("waits for the last page after restart, orders by acceptance and includes the whole overlapping week", async () => {
	const { store, open } = await setup();
	expect(
		await store.applyWeeklyPullPage(
			"alice",
			{ ...page, routines: [], entries: [first], has_more: true },
			null
		)
	).toBe(true);
	const reopened = open();
	expect(await reopened.readWeeklyRange("alice", friday, saturday)).toBeNull();
	expect(await reopened.getWeeklyCursor("alice")).toEqual({
		cursor: "a",
		facts_seq: 5,
		has_more: true,
	});
	expect(
		await reopened.applyWeeklyPullPage("alice", { ...page, cursor: "b" }, "a")
	).toBe(true);
	const range = await reopened.readWeeklyRange(
		"alice",
		friday,
		friday,
		routine.id
	);
	expect(range).toEqual({ routines: [routine], entries: [first, correction] });
	expect(
		weeklyProgress(
			{ habit: routine, history: routine.history, today: friday },
			friday,
			range!.entries
		)?.summary.total
	).toBe(30);
	expect(
		(await reopened.readWeeklyRange("alice", next, next))?.entries
	).toEqual([]);
	expect(
		await reopened.readWeeklyRange("alice", sunday, saturday, id(42))
	).toEqual({ routines: [], entries: [] });
	await expect(
		reopened.readWeeklyRange("alice", next, sunday)
	).rejects.toThrow();
});

it("guards stale cursors, stale revisions, invalid snapshots and account changes", async () => {
	const { store } = await setup();
	expect(
		await store.applyWeeklyPullPage("alice", { ...page, range: true }, null)
	).toBe(false);
	await store.applyWeeklyPullPage("alice", page, null);
	expect(await store.applyWeeklyPullPage("alice", reset, null)).toBe(false);
	expect(
		await store.applyWeeklyPullPage(
			"alice",
			{ ...page, cursor: "b", facts_seq: 4 },
			"a"
		)
	).toBe(false);
	expect(
		await store.applyWeeklyPullPage("alice", { ...page, has_more: true }, "a")
	).toBe(false);
	await expect(
		store.applyWeeklyPullPage(
			"alice",
			{ ...reset, routines: [{ ...routine, revision: 0 }] },
			"a"
		)
	).rejects.toThrow();
	expect(
		await store.applyWeeklyPullPage(
			"alice",
			{
				...page,
				cursor: "b",
				routines: [{ ...routine, name: "old", revision: 1 }],
			},
			"a"
		)
	).toBe(true);
	expect(
		(await store.readWeeklyRange("alice", sunday, sunday))?.routines
	).toEqual([routine]);
	expect(await store.readWeeklyRange("bob", sunday, saturday)).toBeNull();
	await store.ensureUser("bob");
	expect(await store.applyWeeklyPullPage("alice", page, null)).toBe(false);
	expect(await store.getWeeklyCursor("bob")).toBeNull();
	await store.ensureUser("alice");
	expect(await store.getWeeklyCursor("alice")).toBeNull();
	expect(await store.readWeeklyRange("alice", sunday, saturday)).toBeNull();
});

it("clears weekly data independently and during either full reset", async () => {
	const { store } = await setup();
	await store.setMeta("cursor", "daily");
	await store.applyWeeklyPullPage("alice", page, null);
	expect(await store.applyWeeklyPullPage("alice", reset, "a")).toBe(true);
	expect(await store.getMeta("cursor")).toBe("daily");
	expect(
		await store.applyWeeklyPullPage(
			"alice",
			{ ...page, routines: [], entries: [] },
			"empty"
		)
	).toBe(true);
	expect(await store.readWeeklyRange("alice", friday, saturday)).toEqual({
		routines: [],
		entries: [],
	});
	await store.commitSyncPull({
		changes: { habits: [], completions: [] },
		reset: true,
		cursor: "fresh",
	});
	expect(await store.getWeeklyCursor("alice")).toBeNull();
	await store.applyWeeklyPullPage("alice", page, null);
	await store.resetMirror();
	expect(await store.getWeeklyCursor("alice")).toBeNull();
});

it("rejects weeks outside the supported calendar", async () => {
	const { store } = await setup();
	for (const day of ["0000-01-01", "9999-12-31"]) {
		await expect(store.readWeeklyRange("alice", day, day)).rejects.toThrow(
			RangeError
		);
	}
});

it("rolls back both rows and cursor when a write fails midway", async () => {
	const { db, store } = await setup();
	await store.applyWeeklyPullPage("alice", page, null);
	await db.exec(
		"CREATE TRIGGER fail_weekly BEFORE INSERT ON weekly_entries BEGIN SELECT RAISE(ABORT,'forced'); END;"
	);
	await expect(
		store.applyWeeklyPullPage(
			"alice",
			{
				...page,
				reset: true,
				cursor: "b",
				routines: [{ ...routine, name: "new", revision: 4 }],
			},
			"a"
		)
	).rejects.toThrow("forced");
	expect(await store.getWeeklyCursor("alice")).toMatchObject({ cursor: "a" });
	expect(await store.readWeeklyRange("alice", friday, saturday)).toEqual({
		routines: [routine],
		entries: [first, correction],
	});
});

it("filters by weekly bounds, hides tombstones, and preserves manual order", async () => {
	const { store } = await setup();
	const earlier = {
		...routine,
		id: id(5),
		sort_key: "a0",
		start_date: saturday,
		lifecycle: { end_date: saturday, pauses: [] },
	};
	const later = { ...routine, id: id(6), start_date: next };
	await store.applyWeeklyPullPage(
		"alice",
		{ ...page, routines: [routine, earlier, later] },
		null
	);
	expect(
		(await store.readWeeklyRange("alice", friday, friday))?.routines
	).toEqual([earlier, routine]);
	await store.applyWeeklyPullPage(
		"alice",
		{
			...page,
			routines: [{ ...routine, revision: 4, deleted_at: 30 }],
			entries: [],
			cursor: "b",
		},
		"a"
	);
	expect(await store.readWeeklyRange("alice", next, next)).toEqual({
		routines: [later],
		entries: [],
	});
	expect(await store.readWeeklyRange("alice", sunday, saturday)).toEqual({
		routines: [earlier],
		entries: [],
	});
});
