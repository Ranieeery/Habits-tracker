import type {
	Completion,
	DesktopOrganization,
	Habit,
	Mutation,
} from "@habits/contracts";
import { describe, expect, it } from "vitest";
import { MIGRATIONS, migrate } from "./migrations.ts";
import { createLocalStore } from "./store.ts";
import { openNodeDatabase } from "./testing/node-sql.ts";

const HABIT = "00000000-0000-7000-8000-000000000001";
const id = (n: number) =>
	`00000000-0000-7000-8000-${String(n).padStart(12, "0")}`;

function completion(
	n: number,
	overrides: Partial<Completion> = {}
): Completion {
	return {
		id: id(n),
		habit_id: HABIT,
		date: "2026-10-09",
		completed_at: 1,
		created_at: 1,
		updated_at: 1,
		deleted_at: null,
		...overrides,
	};
}

function set(n: number, completionId: string, completed = true): Mutation {
	return {
		mutation_id: id(100 + n),
		created_at: 1,
		type: "completion.set",
		id: completionId,
		habit_id: HABIT,
		date: "2026-10-09",
		completed,
	};
}

describe("local migrations", () => {
	it("adds exceptions to a v7 mirror without rewriting schedule versions or pending changes", async () => {
		const db = openNodeDatabase();
		await db.exec(
			`BEGIN; ${MIGRATIONS.slice(0, 7).join("\n")} PRAGMA user_version = 7; COMMIT;`
		);
		const schedule = { type: "weekdays", days: [1] };
		const history = [{ before: "2026-10-09", schedule }];
		await db.run(
			"INSERT INTO habits(id,name,schedule,start_date,created_at,updated_at,schedule_history) VALUES(?, 'Ler', ?, '2026-10-01', 1, 1, ?)",
			[HABIT, JSON.stringify(schedule), JSON.stringify(history)]
		);
		const pending = set(1, id(9));
		await db.run(
			"INSERT INTO outbox(mutation_id,type,habit_id,payload,created_at) VALUES(?, 'completion.set', ?, ?, 1)",
			[pending.mutation_id, HABIT, JSON.stringify(pending)]
		);
		await migrate(db);
		const store = createLocalStore(async () => db);
		const habit = (await store.readMirror()).habits[0];
		expect(habit?.schedule_history).toEqual(history);
		expect(habit?.exceptions).toBeUndefined();
		expect((await store.readOutbox())[0]?.mutation).toEqual(pending);
		await db.close();
	});
	it("preserves a v6 routine, pauses, completion and pending edit when adding schedule history", async () => {
		const db = openNodeDatabase();
		await db.exec(
			`BEGIN; ${MIGRATIONS.slice(0, 6).join("\n")} PRAGMA user_version = 6; COMMIT;`
		);
		const lifecycle = {
			end_date: "2026-11-01",
			pauses: [{ start_date: "2026-10-04", resume_date: "2026-10-07" }],
		};
		await db.run(
			"INSERT INTO habits (id,name,schedule,start_date,created_at,updated_at,lifecycle) VALUES (?, 'Ler', ?, '2026-10-01',1,1,?)",
			[
				HABIT,
				JSON.stringify({ type: "weekdays", days: [1] }),
				JSON.stringify(lifecycle),
			]
		);
		await db.run(
			"INSERT INTO completions (id,habit_id,date,completed_at,created_at,updated_at) VALUES (?,?,'2026-10-09',1,1,1)",
			[id(102), HABIT]
		);
		const pending: Mutation = {
			mutation_id: id(101),
			created_at: 10,
			habit_id: HABIT,
			type: "habit.update",
			changes: { schedule: { type: "weekdays", days: [2] } },
		};
		await db.run(
			"INSERT INTO outbox (mutation_id,type,habit_id,payload,created_at) VALUES (?, 'habit.update', ?, ?, 10)",
			[pending.mutation_id, HABIT, JSON.stringify(pending)]
		);
		await migrate(db);
		const store = createLocalStore(async () => db);
		const mirror = await store.readMirror();
		expect(mirror.habits[0]).toMatchObject({ id: HABIT, lifecycle });
		expect(mirror.habits[0]?.schedule_history).toBeUndefined();
		expect(mirror.completions[0]?.id).toBe(id(102));
		expect((await store.readOutbox())[0]?.mutation).toEqual(pending);
		await db.close();
	});
	it("upgrades v5 without changing existing records, outbox payloads or the cursor", async () => {
		const db = openNodeDatabase();
		await db.exec(
			`BEGIN; ${MIGRATIONS.slice(0, 5).join("\n")} PRAGMA user_version = 5; COMMIT;`
		);
		await db.run(
			"INSERT INTO habits (id,name,schedule,start_date,created_at,updated_at) VALUES (?, 'Ler', ?, '2026-10-01',1,1)",
			[HABIT, JSON.stringify({ type: "weekdays", days: [1] })]
		);
		const payload = JSON.stringify(set(1, id(1)));
		await db.run(
			"INSERT INTO outbox (mutation_id,type,habit_id,payload,created_at) VALUES (?, 'completion.set', ?, ?, 10)",
			[id(101), HABIT, payload]
		);
		await db.run("INSERT INTO meta (key,value) VALUES ('cursor','before')");
		await migrate(db);
		expect(await db.first("SELECT id, lifecycle FROM habits")).toEqual({
			id: HABIT,
			lifecycle: null,
		});
		expect(await db.first("SELECT payload FROM outbox")).toEqual({ payload });
		expect(await db.first("SELECT value FROM meta WHERE key='cursor'")).toEqual(
			{ value: "before" }
		);
		await db.close();
	});
	it("bring an empty database to the latest version, once", async () => {
		const db = openNodeDatabase();
		expect(await migrate(db)).toBe(MIGRATIONS.length);
		expect(await migrate(db)).toBe(MIGRATIONS.length);
		const row = await db.first<{ user_version: number }>("PRAGMA user_version");
		expect(row?.user_version).toBe(MIGRATIONS.length);
	});
});

describe("local store", () => {
	const open = () => createLocalStore(async () => openNodeDatabase());

	it("keeps the server's id when a pulled completion has the same habit and date", async () => {
		const store = open();
		await store.applyPullPage({
			changes: { habits: [], completions: [completion(1)] },
			cursor: "1.1",
			has_more: false,
		});
		await store.applyPullPage({
			changes: {
				habits: [],
				completions: [completion(2, { deleted_at: 5 })],
			},
			cursor: "1.2",
			has_more: false,
		});
		const { completions } = await store.readMirror();
		expect(completions).toEqual([completion(2, { deleted_at: 5 })]);
		expect(await store.getMeta("cursor")).toBe("1.2");
	});

	it("keeps applied entries until the last page of a pull, then drops them", async () => {
		const store = open();
		const entry = set(1, id(1));
		await store.enqueue(entry, 1);
		const sent = await store.readOutbox();
		await store.applyPushResults(sent, [
			{
				mutation_id: entry.mutation_id,
				status: "applied",
				canonical_id: id(1),
			},
		]);
		expect((await store.readOutbox())[0]?.state).toBe("applied");
		expect(await store.counts()).toEqual({ pending: 0, failed: 0 });

		const page = { changes: { habits: [], completions: [] }, cursor: "1.3" };
		await store.applyPullPage({ ...page, has_more: true });
		expect(await store.readOutbox()).toHaveLength(1);
		await store.applyPullPage({ ...page, has_more: false });
		expect(await store.readOutbox()).toEqual([]);
	});

	it("replaces a local completion id with the canonical one in kept entries", async () => {
		const store = open();
		const first = set(1, id(1));
		const later = set(2, id(1), false);
		await store.enqueue(first, 1);
		await store.enqueue(later, 2);
		const [sent] = await store.readOutbox();
		await store.applyPushResults(
			[sent!],
			[
				{
					mutation_id: first.mutation_id,
					status: "applied",
					canonical_id: id(9),
				},
			]
		);
		const outbox = await store.readOutbox();
		expect(
			outbox.map((e) => [e.state, (e.mutation as { id: string }).id])
		).toEqual([
			["applied", id(9)],
			["pending", id(9)],
		]);
	});

	it("records rejections as failures, and retry puts them back in place", async () => {
		const store = open();
		const entry = set(1, id(1));
		await store.enqueue(entry, 1);
		await store.applyPushResults(await store.readOutbox(), [
			{
				mutation_id: entry.mutation_id,
				status: "rejected",
				error: { code: "date_out_of_range", message: "Too old" },
			},
		]);
		expect(await store.counts()).toEqual({ pending: 0, failed: 1 });
		const [failed] = await store.readOutbox();
		expect(failed).toMatchObject({ state: "failed", attempts: 1 });
		expect(failed?.lastError?.code).toBe("date_out_of_range");

		await store.retry([entry.mutation_id]);
		expect(await store.counts()).toEqual({ pending: 1, failed: 0 });
		await store.discard([entry.mutation_id]);
		expect(await store.readOutbox()).toEqual([]);
	});

	it("wipes everything for another user, nothing for the same one", async () => {
		const store = open();
		expect(await store.ensureUser("a")).toBe(false);
		await store.enqueue(set(1, id(1)), 1);
		expect(await store.ensureUser("a")).toBe(false);
		expect(await store.readOutbox()).toHaveLength(1);
		expect(await store.ensureUser("b")).toBe(true);
		expect(await store.readOutbox()).toEqual([]);
		expect(await store.getMeta("user_id")).toBe("b");
		await store.wipe();
		expect(await store.getMeta("user_id")).toBeNull();
	});

	it("lends the lease to one owner at a time until it expires", async () => {
		const store = open();
		expect(await store.acquireLease("app", 1000, 60_000)).toBe(true);
		expect(await store.acquireLease("task", 2000, 60_000)).toBe(false);
		expect(await store.acquireLease("app", 3000, 60_000)).toBe(true);
		// A crashed holder's lease runs out.
		expect(await store.acquireLease("task", 63_001, 60_000)).toBe(true);
		await store.releaseLease("app"); // not the holder: no effect
		expect(await store.acquireLease("app", 63_002, 60_000)).toBe(false);
	});
});

describe("local migration 2 (2.4.0)", () => {
	it("adds sort_key to a version 1 database, keeping its habits with an empty key", async () => {
		const db = openNodeDatabase();
		await db.exec(`BEGIN; ${MIGRATIONS[0]} PRAGMA user_version = 1; COMMIT;`);
		await db.run(
			"INSERT INTO habits (id, name, schedule, start_date, archived_at, created_at, updated_at, deleted_at) VALUES ('h1', 'Ler', '{\"type\":\"weekdays\",\"days\":[1]}', '2026-10-01', NULL, 1, 1, NULL)"
		);
		expect(await migrate(db)).toBe(MIGRATIONS.length);
		const row = await db.first<{ sort_key: string }>(
			"SELECT sort_key FROM habits WHERE id = 'h1'"
		);
		expect(row?.sort_key).toBe("");
	});
});

describe("local migration 3 (2.12.0)", () => {
	it("adds description to a version 2 database, keeping its habits with none", async () => {
		const db = openNodeDatabase();
		await db.exec(
			`BEGIN; ${MIGRATIONS[0]} ${MIGRATIONS[1]} PRAGMA user_version = 2; COMMIT;`
		);
		await db.run(
			"INSERT INTO habits (id, name, schedule, start_date, archived_at, sort_key, created_at, updated_at, deleted_at) VALUES ('h1', 'Ler', '{\"type\":\"weekdays\",\"days\":[1]}', '2026-10-01', NULL, 'a0', 1, 1, NULL)"
		);
		expect(await migrate(db)).toBe(MIGRATIONS.length);
		const row = await db.first<{ description: string; sort_key: string }>(
			"SELECT description, sort_key FROM habits WHERE id = 'h1'"
		);
		expect(row).toEqual({ description: "", sort_key: "a0" });
	});

	it("keeps a pulled description through the mirror", async () => {
		const store = createLocalStore(async () => openNodeDatabase());
		await store.ensureUser("user-1");
		await store.applyPullPage({
			cursor: "1.1",
			has_more: false,
			changes: {
				habits: [
					{
						id: "0199c9a0-6666-7000-8000-000000000001",
						name: "Ler",
						description: "**Duna**\n- cap 12",
						schedule: { type: "weekdays", days: [1] },
						start_date: "2026-10-01",
						archived_at: null,
						sort_key: "a0",
						created_at: 1,
						updated_at: 1,
						deleted_at: null,
					},
				],
				completions: [],
			},
		});
		const [habit] = (await store.readMirror("habits")).habits;
		expect(habit?.description).toBe("**Duna**\n- cap 12");
	});
});

describe("local migration 4 (2.16.0)", () => {
	const row = {
		id: id(50),
		habit_id: HABIT,
		original_date: "2026-10-09",
		from_date: "2026-10-09",
		to_date: "2026-10-16",
		sequence: 1,
		created_at: 1,
		updated_at: 1,
		deleted_at: null,
	};

	it("adds the postponements table to a version 3 database", async () => {
		const db = openNodeDatabase();
		await db.exec(
			`BEGIN; ${MIGRATIONS[0]} ${MIGRATIONS[1]} ${MIGRATIONS[2]} PRAGMA user_version = 3; COMMIT;`
		);
		expect(await migrate(db)).toBe(MIGRATIONS.length);
		expect(
			await db.first<{ n: number }>("SELECT COUNT(*) AS n FROM reschedules")
		).toEqual({ n: 0 });
	});

	it("mirrors pulled postponements, keeps their habit's completions in any range, and resets", async () => {
		const store = createLocalStore(async () => openNodeDatabase());
		await store.ensureUser("user-1");
		await store.applyPullPage({
			cursor: "1.2",
			has_more: false,
			changes: {
				habits: [],
				completions: [completion(1, { date: "2026-10-12" })],
				reschedules: [row],
			},
		});
		const mirror = await store.readMirror({
			from: "2026-10-16",
			to: "2026-10-16",
		});
		expect(mirror.reschedules).toEqual([row]);
		// Outside the range, but it may fulfill the occurrence early.
		expect(mirror.completions.map((c) => c.date)).toEqual(["2026-10-12"]);
		// An older API sends no key: nothing breaks.
		await store.applyPullPage({
			cursor: "1.3",
			has_more: false,
			changes: { habits: [], completions: [] },
		});
		await store.resetMirror();
		expect((await store.readMirror()).reschedules).toEqual([]);
	});
});

describe("local migration 5 and Phase 3 store methods", () => {
	const habit = (overrides: Partial<Habit> = {}): Habit => ({
		id: HABIT,
		name: "Ler",
		description: "",
		schedule: { type: "weekdays", days: [1] },
		start_date: "2025-01-01",
		archived_at: null,
		sort_key: "a0",
		created_at: 1,
		updated_at: 1,
		deleted_at: null,
		...overrides,
	});

	it("migrates v4 to current preserving existing pending outbox and mirror records", async () => {
		const db = openNodeDatabase();
		await db.exec(
			`BEGIN; ${MIGRATIONS[0]} ${MIGRATIONS[1]} ${MIGRATIONS[2]} ${MIGRATIONS[3]} PRAGMA user_version = 4; COMMIT;`
		);
		await db.run(
			"INSERT INTO habits (id, name, description, schedule, start_date, archived_at, sort_key, created_at, updated_at, deleted_at) VALUES (?, 'Ler', '', '{\"type\":\"weekdays\",\"days\":[1]}', '2026-10-01', NULL, 'a0', 1, 1, NULL)",
			[HABIT]
		);
		await db.run(
			"INSERT INTO outbox (mutation_id, type, habit_id, payload, state, created_at) VALUES (?, 'completion.set', ?, ?, 'pending', 10)",
			[id(101), HABIT, JSON.stringify(set(1, id(1)))]
		);

		expect(await migrate(db)).toBe(MIGRATIONS.length);
		const version = await db.first<{ user_version: number }>(
			"PRAGMA user_version"
		);
		expect(version?.user_version).toBe(MIGRATIONS.length);
		expect(
			await db.first<{ n: number }>(
				"SELECT COUNT(*) AS n FROM desktop_organization"
			)
		).toEqual({ n: 0 });
		const idx = await db.first<{ name: string }>(
			"SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'completions_habit_date_idx'"
		);
		expect(idx?.name).toBe("completions_habit_date_idx");
		expect(
			await db.first<{ n: number }>("SELECT COUNT(*) AS n FROM habits")
		).toEqual({ n: 1 });
		expect(
			await db.first<{ n: number }>(
				"SELECT COUNT(*) AS n FROM outbox WHERE state = 'pending'"
			)
		).toEqual({ n: 1 });
	});

	it("stores desktop organization with monotonic version guard unless forced", async () => {
		const store = createLocalStore(async () => openNodeDatabase());
		await store.ensureUser("user-1");
		expect(await store.getDesktopOrganization()).toEqual({
			version: 0,
			classifications: {},
			merges: [],
		});

		const orgV2: DesktopOrganization = {
			version: 2,
			classifications: { [HABIT]: "task" },
			merges: [],
		};
		await store.setDesktopOrganization(orgV2, { snapshotSeq: 42 });
		expect(await store.getDesktopOrganization()).toEqual(orgV2);

		// Stale version 1 is ignored without force.
		await store.setDesktopOrganization({
			version: 1,
			classifications: { [HABIT]: "routine" },
			merges: [],
		});
		expect(await store.getDesktopOrganization()).toEqual(orgV2);

		// force: true overrides monotonic guard.
		const orgV1Forced: DesktopOrganization = {
			version: 1,
			classifications: { [HABIT]: "routine" },
			merges: [],
		};
		await store.setDesktopOrganization(orgV1Forced, { force: true });
		expect(await store.getDesktopOrganization()).toEqual(orgV1Forced);
	});

	it("wipes desktop_organization and recurring_overdue_from on user switch and resetMirror", async () => {
		const store = createLocalStore(async () => openNodeDatabase());
		await store.ensureUser("user-1");
		await store.enqueue(set(1, id(1)), 1);
		await store.commitSyncPull({
			changes: { habits: [habit()], completions: [] },
			cursor: "1.1",
			organization: {
				version: 3,
				classifications: { [HABIT]: "task" },
				merges: [],
			},
			recurringOverdueFrom: "2026-10-01",
			snapshotSeq: 10,
		});
		expect((await store.getDesktopOrganization()).version).toBe(3);
		expect(await store.getRecurringOverdueFrom()).toBe("2026-10-01");

		// resetMirror clears org, org_synced, recurring_overdue_from, keeps outbox.
		await store.resetMirror();
		expect(await store.getDesktopOrganization()).toEqual({
			version: 0,
			classifications: {},
			merges: [],
		});
		expect(await store.getMeta("org_synced")).toBeNull();
		expect(await store.getRecurringOverdueFrom()).toBeNull();
		expect(await store.readOutbox()).toHaveLength(1);

		// Switching user wipes everything including outbox.
		await store.commitSyncPull({
			changes: { habits: [], completions: [] },
			cursor: "1.2",
			organization: {
				version: 4,
				classifications: { [HABIT]: "routine" },
				merges: [],
			},
			recurringOverdueFrom: "2026-10-05",
		});
		expect(await store.ensureUser("user-2")).toBe(true);
		expect(await store.getDesktopOrganization()).toEqual({
			version: 0,
			classifications: {},
			merges: [],
		});
		expect(await store.getRecurringOverdueFrom()).toBeNull();
		expect(await store.readOutbox()).toEqual([]);
	});

	it("commitSyncPull handles undefined vs null vs CalendarDate for recurringOverdueFrom", async () => {
		const store = createLocalStore(async () => openNodeDatabase());
		await store.ensureUser("user-1");
		await store.commitSyncPull({
			changes: { habits: [], completions: [] },
			cursor: "1.1",
			recurringOverdueFrom: "2026-10-01",
		});
		expect(await store.getRecurringOverdueFrom()).toBe("2026-10-01");

		// undefined preserves existing value (older API compatibility).
		await store.commitSyncPull({
			changes: { habits: [], completions: [] },
			cursor: "1.2",
			recurringOverdueFrom: undefined,
		});
		expect(await store.getRecurringOverdueFrom()).toBe("2026-10-01");

		// null clears it.
		await store.commitSyncPull({
			changes: { habits: [], completions: [] },
			cursor: "1.3",
			recurringOverdueFrom: null,
		});
		expect(await store.getRecurringOverdueFrom()).toBeNull();
	});

	it("replaceFailedMutation atomically replaces a failed entry with a pending one", async () => {
		const store = createLocalStore(async () => openNodeDatabase());
		const failed = set(1, id(1));
		await store.enqueue(failed, 1);
		await store.failEntries([
			{
				mutationId: failed.mutation_id,
				error: { code: "conflict", message: "Merged" },
			},
		]);
		const replacement: Mutation = {
			mutation_id: id(202),
			created_at: 2,
			type: "completion.set",
			id: id(2),
			habit_id: id(99),
			date: "2026-10-09",
			completed: true,
		};
		await store.replaceFailedMutation(failed.mutation_id, replacement, 2);
		const outbox = await store.readOutbox();
		expect(outbox).toHaveLength(1);
		expect(outbox[0]).toMatchObject({
			state: "pending",
			mutation: replacement,
		});
	});

	it("readMirror loads live monthly_days and yearly completions clamped by recurringOverdueFrom", async () => {
		const store = createLocalStore(async () => openNodeDatabase());
		await store.ensureUser("user-1");
		const MONTHLY = id(10);
		const YEARLY = id(11);
		const ARCHIVED_MONTHLY = id(12);
		await store.commitSyncPull({
			cursor: "1.10",
			changes: {
				habits: [
					habit({
						id: MONTHLY,
						schedule: { type: "monthly_days", days: [15] },
					}),
					habit({
						id: YEARLY,
						schedule: { type: "yearly", month: 1, day: 10 },
					}),
					habit({
						id: ARCHIVED_MONTHLY,
						schedule: { type: "monthly_days", days: [15] },
						archived_at: 5,
					}),
				],
				completions: [
					// monthly_days: 31d back from range.to (2026-10-10) -> 2026-09-08, clamped by recurringOverdueFrom 2026-09-12
					completion(1, { habit_id: MONTHLY, date: "2026-09-10" }), // before rollout -> excluded
					completion(2, { habit_id: MONTHLY, date: "2026-09-15" }), // live & >= rollout -> included
					completion(3, {
						habit_id: MONTHLY,
						date: "2026-09-16",
						deleted_at: 99,
					}), // tombstone -> excluded
					// yearly: 366d back from 2026-10-10 -> 2025-10-08
					completion(4, { habit_id: YEARLY, date: "2025-10-05" }), // too old -> excluded
					completion(5, { habit_id: YEARLY, date: "2026-01-10" }), // >= 2025-10-08 -> included when rollout <= 2026-01-10
					// archived monthly_days -> excluded outside range
					completion(6, { habit_id: ARCHIVED_MONTHLY, date: "2026-09-15" }),
				],
			},
		});

		const mirror = await store.readMirror(
			{ from: "2026-09-24", to: "2026-10-10" },
			{ recurringOverdueFrom: "2026-09-12" }
		);
		// id(5) is before 2026-09-12 so it is clamped out here.
		expect(mirror.completions.map((c) => c.id)).toEqual([id(2)]);

		const yearlyMirror = await store.readMirror(
			{ from: "2026-09-24", to: "2026-10-10" },
			{ recurringOverdueFrom: "2025-10-01" }
		);
		expect(yearlyMirror.completions.map((c) => c.id)).toEqual([
			id(5),
			id(1),
			id(2),
		]);
	});
});

it("keeps archive placements account-bound and ignores stale responses", async () => {
	const local = createLocalStore(async () => openNodeDatabase());
	await local.ensureUser("first");
	const snapshot = { version: 2, placements: { [HABIT]: false } };
	expect(await local.saveHistoryArchive("first", snapshot)).toBe(true);
	expect(
		await local.saveHistoryArchive("first", {
			version: 1,
			placements: { [HABIT]: true },
		})
	).toBe(false);
	expect(await local.getHistoryArchive()).toEqual({
		userId: "first",
		archive: snapshot,
	});
	await local.ensureUser("second");
	expect(await local.saveHistoryArchive("first", snapshot)).toBe(false);
	expect(await local.getHistoryArchive()).toEqual({
		userId: "second",
		archive: null,
	});
});
