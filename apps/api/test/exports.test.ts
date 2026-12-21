import { ExportPage, type Habit } from "@habits/contracts";
import { beforeEach, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import {
	archivedTaskReuses,
	desktopOrganization,
	historyArchive,
	habits,
} from "../src/db/schema.ts";
import { createUser, db, json, makeApi, resetDb } from "./helpers.ts";

beforeEach(resetDb);
const date = "2026-12-27",
	path = "/v1/exports";
const request = { selection: { format: "json" }, limit: 1 };
async function setup() {
	const api = makeApi(date + "T15:00:00Z", { ALLOW_SIGNUP: "true" });
	const owner = await createUser(api, "owner@example.com");
	const headers = owner.auth();
	async function habit(name: string) {
		const response = await api.request(
			"/v1/habits",
			json(
				{
					name,
					start_date: date,
					schedule: { type: "weekdays", days: [0] },
				},
				{ method: "POST", headers }
			)
		);
		expect(response.status).toBe(201);
		return ((await response.json()) as { habit: Habit }).habit;
	}
	const send = (body: unknown, auth = headers) =>
		api.request(path, json(body, { method: "POST", headers: auth }));
	async function read(cursor?: string) {
		const response = await send({ ...request, cursor });
		expect(response.status).toBe(200);
		expect(response.headers.get("cache-control")).toContain("no-store");
		return ExportPage.parse(await response.json());
	}
	return { api, owner, habit, send, read };
}

it("protects exports, rejects invalid ranges and returns an empty snapshot", async () => {
	const { send, read } = await setup();
	expect((await send(request, {})).status).toBe(401);
	for (const body of [
		{ ...request, limit: 101 },
		{ ...request, cursor: "bogus" },
		{
			selection: {
				format: "csv",
				table: "entries",
				from: date,
				to: "2026-12-28",
			},
		},
	])
		expect((await send(body)).status).toBe(422);
	expect(await read()).toMatchObject({
		today: date,
		metadata: { groups: [], classifications: {}, placements: {} },
		reuses: [],
		facts: { habits: [] },
		has_more: false,
	});
});

it("binds a cursor to the owner, selection, account day and all revisions", async () => {
	const { api, owner, habit, send, read } = await setup();
	await habit("A");
	await habit("B");
	const other = await createUser(api, "other@example.com");
	const { cursor } = await read();
	expect(cursor).toBeTruthy();
	const next = { ...request, cursor };
	expect((await send(next, other.auth())).status).toBe(409);
	expect(
		(await send({ ...next, selection: { format: "csv", table: "daily" } }))
			.status
	).toBe(409);
	expect((await send({ ...next, limit: 2 })).status).toBe(409);
	api.setNow("2026-12-28T12:00:00Z");
	expect((await send(next)).status).toBe(409);
	api.setNow(date + "T15:00:00Z");
	await db
		.insert(historyArchive)
		.values({ user_id: owner.id, version: 1, placements: {} });
	expect((await send(next)).status).toBe(409);
	const beforeOrg = await read();
	await db.insert(desktopOrganization).values({
		user_id: owner.id,
		version: 1,
		classifications: {},
		groups: "[]",
	});
	expect((await send({ ...next, cursor: beforeOrg.cursor })).status).toBe(409);
	const beforeTimezone = await read();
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
	expect((await send({ ...next, cursor: beforeTimezone.cursor })).status).toBe(
		409
	);
	const beforeEdit = await read();
	await habit("C");
	expect((await send({ ...next, cursor: beforeEdit.cursor })).status).toBe(409);
});

it("returns only live references, keeps reuse links on the right page and omits private fields", async () => {
	const { api, owner, habit, read } = await setup();
	const a = await habit("A"),
		b = await habit("B"),
		removed = await habit("Removed");
	const other = await createUser(api, "other@example.com");
	await db
		.update(habits)
		.set({ deleted_at: 10, updated_at: 10 })
		.where(and(eq(habits.user_id, owner.id), eq(habits.id, removed.id)));
	await db.insert(historyArchive).values({
		user_id: owner.id,
		version: 1,
		placements: { [a.id]: true, [removed.id]: true },
	});
	const group = { id: crypto.randomUUID(), name: "Grupo", habitIds: [a.id] };
	await db.insert(desktopOrganization).values({
		user_id: owner.id,
		version: 1,
		classifications: { [b.id]: "task", [removed.id]: "task" },
		groups: JSON.stringify([
			{ ...group, secret: "hidden", habitIds: [a.id, removed.id] },
		]),
	});
	await db.insert(archivedTaskReuses).values({
		user_id: owner.id,
		habit_id: b.id,
		source_id: a.id,
		created_at: 1,
		fingerprint: "hidden",
	});
	const first = await read();
	expect(first.metadata).toEqual({
		groups: [group],
		placements: { [a.id]: true },
		classifications: { [b.id]: "task" },
	});
	expect(first.reuses).toEqual([]);
	api.setNow(date + "T16:00:00Z");
	const second = await read(first.cursor);
	expect(second.reference).toBe(first.reference);
	expect(second.generated_at).toBe(first.generated_at);
	expect(second.metadata).toBeUndefined();
	expect(second.has_more).toBe(false);
	expect(second.reuses).toEqual([
		{ habit_id: b.id, source_id: a.id, created_at: 1 },
	]);
	const serialized = JSON.stringify([first, second]);
	for (const value of [
		owner.email,
		other.id,
		owner.token,
		removed.id,
		"hidden",
		"fingerprint",
		"server_seq",
	])
		expect(serialized).not.toContain(value);
});

it("keeps concurrent continuations independent across retry, another account's write and owner edits", async () => {
	const { api, habit, read, send } = await setup();
	const other = await createUser(api, "other@example.com");
	const a = await habit("A");
	const b = await habit("B");
	const c = await habit("C");
	const first = await read();
	expect(first.facts.habits.map((h) => h.id)).toEqual([a.id]);
	const response = await api.request(
		"/v1/habits",
		json(
			{
				name: "Private",
				start_date: date,
				schedule: { type: "weekdays", days: [0] },
			},
			{ method: "POST", headers: other.auth() }
		)
	);
	expect(response.status).toBe(201);
	const [second, retry] = await Promise.all([
		read(first.cursor),
		read(first.cursor),
	]);
	expect(retry).toEqual(second);
	expect(second.facts.habits.map((h) => h.id)).toEqual([b.id]);
	const last = await read(second.cursor);
	expect(last.facts.habits.map((h) => h.id)).toEqual([c.id]);
	expect(last.has_more).toBe(false);
	await habit("D");
	for (const cursor of [first.cursor, second.cursor]) {
		const stale = await send({ ...request, cursor });
		expect(stale.status).toBe(409);
		expect(await stale.json()).not.toHaveProperty("facts");
	}
});
