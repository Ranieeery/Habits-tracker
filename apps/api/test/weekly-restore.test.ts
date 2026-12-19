import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import {
	GOAL_VERSION_HEADER,
	WEEKLY_VERSION_HEADER,
	WeeklyPullResponse,
	type WeeklyMutation,
	type GoalMutation,
	type Habit,
} from "@habits/contracts";
import { orderForRestore, splitStatements } from "../scripts/sql-dump.ts";
import { createUser, json, makeApi, resetDb } from "./helpers.ts";

const date = "2026-12-27";
const id = () => crypto.randomUUID();
const db = env.DB;
const migration = env.TEST_MIGRATIONS.find((m) => m.name.startsWith("0017"))!;
const execute = (queries: string[]) =>
	db.batch(queries.map((sql) => db.prepare(sql)));

// Only the two tables introduced by 0017 in the disposable Vitest binding.
// Recreate the prior schema before seeding data through the P2 routes.
async function priorSchema() {
	await execute(["DROP TABLE weekly_entries", "DROP TABLE weekly_routines"]);
}

async function previousData() {
	const tables = ["habits", "completions", "goal_entries", "goal_states"];
	return Promise.all(
		tables.map((table) =>
			db.prepare("SELECT * FROM " + table + " ORDER BY server_seq").raw()
		)
	);
}

// Exercise the same statement ordering as restore-prepare. Interleave each
// CREATE TABLE with its rows in export order (child before parent). SQL quote()
// preserves the serialized mutation and every original server sequence.
async function weeklyDump() {
	const statements = ["PRAGMA defer_foreign_keys=ON;"];
	for (const table of ["weekly_entries", "weekly_routines"]) {
		const schema = await db
			.prepare("SELECT sql FROM sqlite_master WHERE name=? AND type='table'")
			.bind(table)
			.first<string>("sql");
		statements.push(schema + ";");
		const columns = await db
			.prepare("PRAGMA table_info(" + table + ")")
			.all<{ name: string }>();
		const values = columns.results
			.map((c) => "quote(" + c.name + ")")
			.join(",");
		const rows = await db
			.prepare("SELECT " + values + " FROM " + table + " ORDER BY server_seq")
			.raw();
		for (const row of rows)
			statements.push(
				"INSERT INTO " + table + " VALUES(" + row.join(",") + ");"
			);
	}
	const objects = await db
		.prepare(
			"SELECT sql FROM sqlite_master WHERE tbl_name IN ('weekly_entries','weekly_routines') AND type IN ('index','trigger') AND sql IS NOT NULL ORDER BY name"
		)
		.all<{ sql: string }>();
	for (const { sql } of objects.results) statements.push(sql + ";");
	return statements.join("\n");
}

it("migrates P2 data and restores P3 receipts through a legacy client rollback", async () => {
	await resetDb();
	await priorSchema();
	const api = makeApi(date + "T15:00:00Z", { ALLOW_SIGNUP: "true" });
	const owner = await createUser(api, "owner@example.com");
	const headers = owner.auth();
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
	const { habit } = (await response.json()) as { habit: Habit };
	const version = {
		id: id(),
		effective_date: date,
		goal: { type: "duration", target: 60, step: 15 },
	} as const;
	const goal = (mutation: GoalMutation) =>
		api.request(
			"/v1/sync/goals/push",
			json(
				{ protocol: 1, goal_version: 1, mutation },
				{ method: "POST", headers: { ...headers, [GOAL_VERSION_HEADER]: "1" } }
			)
		);
	const daily = { habit_id: habit.id, created_at: 1 };
	expect(
		(
			await goal({
				...daily,
				type: "goal.set",
				mutation_id: id(),
				version,
				expected_version_id: null,
			})
		).status
	).toBe(200);
	const completed = {
		...daily,
		type: "progress.add",
		date,
		origin_date: date,
		amount: 60,
		mutation_id: id(),
		goal_version_id: version.id,
	} as const;
	expect((await goal(completed)).status).toBe(200);
	const before = await previousData();
	expect(before.map((rows) => rows.length)).toEqual([1, 1, 2, 1]);
	await execute(migration.queries);
	expect(await previousData()).toEqual(before);

	const push = async (mutation: WeeklyMutation) => {
		const reply = await api.request(
			"/v1/sync/weekly/push",
			json(
				{ protocol: 1, weekly_version: 1, mutation },
				{
					method: "POST",
					headers: { ...headers, [WEEKLY_VERSION_HEADER]: "1" },
				}
			)
		);
		expect(reply.status).toBe(200);
		return reply.json();
	};
	const pull = async (cursor?: string) =>
		WeeklyPullResponse.parse(
			await (
				await api.request(
					"/v1/sync/weekly/pull" + (cursor ? "?cursor=" + cursor : ""),
					{ headers }
				)
			).json()
		);
	const base = { habit_id: id(), created_at: 2 };
	const weekly = { ...version, id: id() };
	await push({
		...base,
		mutation_id: id(),
		type: "weekly.create",
		name: "Nadar; d'água",
		version: weekly,
		start_date: date,
	});
	const entry = {
		...base,
		type: "weekly.add",
		date,
		week_start: date,
		amount: 15,
		goal_version_id: weekly.id,
		mutation_id: id(),
	} as const;
	expect(await push(entry)).toMatchObject({ revision: 2, status: "applied" });
	await push({
		...base,
		type: "weekly.set",
		expected_version_id: weekly.id,
		mutation_id: id(),
		version: {
			id: id(),
			effective_date: "2027-01-03",
			goal: { type: "sessions", target: 2 },
		},
	});
	const snapshot = await pull();
	const dump = await weeklyDump();
	const ordered = orderForRestore(dump);
	expect(ordered.counts).toMatchObject({
		table: 2,
		row: 4,
		trigger: 3,
		index: 3,
		other: 0,
	});
	// An offline retry must still work if the backup predates the acceptance.
	const pending = { ...entry, mutation_id: id() };
	await push(pending);
	const ahead = await pull();
	await priorSchema();
	await db
		.prepare("UPDATE sync_state SET seq=? WHERE user_id=?")
		.bind(snapshot.facts_seq, owner.id)
		.run();
	await execute(splitStatements(ordered.sql));
	expect(await weeklyDump()).toEqual(dump);
	expect(await db.prepare("PRAGMA foreign_key_check").raw()).toEqual([]);
	expect(await db.prepare("PRAGMA quick_check").raw()).toEqual([["ok"]]);
	expect(await pull(ahead.cursor)).toMatchObject({ reset: true });

	// A binary-only client can read daily data but cannot toggle a weekly ID.
	expect(
		await (await api.request("/v1/day?date=" + date, { headers })).json()
	).toMatchObject({ possible_habits: [] });
	expect(
		(
			await api.request(
				"/v1/habits/" + base.habit_id + "/completions/" + date,
				json({ completed: true }, { method: "PUT", headers })
			)
		).status
	).toBe(404);
	expect(await (await goal(completed)).json()).toMatchObject({
		status: "duplicate",
	});
	expect(await push(entry)).toMatchObject({ status: "duplicate", revision: 2 });
	expect(await pull()).toEqual(snapshot);
	expect(await push(pending)).toMatchObject({ status: "applied", revision: 4 });
	expect(await push(pending)).toMatchObject({
		status: "duplicate",
		revision: 4,
	});
	const restored = await pull();
	expect(restored.facts_seq).toBe(snapshot.facts_seq + 2);
	expect(restored.entries.map((e) => e.delta)).toEqual([15, 15]);
	expect(restored.routines[0]?.history).toHaveLength(2);
	expect(await previousData()).toEqual(before);
});
