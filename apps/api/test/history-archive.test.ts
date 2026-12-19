import type { Habit } from "@habits/contracts";
import { eq } from "drizzle-orm";
import { beforeEach, expect, it } from "vitest";
import { habits, syncState } from "../src/db/schema.ts";
import {
	createUser,
	db,
	json,
	makeApi,
	resetDb,
	type TestUser,
} from "./helpers.ts";
const path = "/v1/history-archive";
const api = makeApi("2026-10-08T15:00:00Z", { ALLOW_SIGNUP: "true" });
beforeEach(async () => {
	await resetDb();
});
function read(user: TestUser) {
	return api.request(path, { headers: user.auth() });
}
function put(user: TestUser, body: unknown) {
	return api.request(path, json(body, { method: "PUT", headers: user.auth() }));
}
async function create(user: TestUser, name: string) {
	const result = await api.request(
		"/v1/habits",
		json(
			{
				name,
				start_date: "2026-10-08",
				schedule: { type: "weekdays", days: [4] },
			},
			{ method: "POST", headers: user.auth() }
		)
	);
	expect(result.status).toBe(201);
	return ((await result.json()) as { habit: Habit }).habit.id;
}
it("requires a session, rejects invalid placements and scopes writes to live habits", async () => {
	expect((await api.request(path)).status).toBe(401);
	const owner = await createUser(api, "owner@example.com");
	const other = await createUser(api, "other@example.com");
	const habitId = await create(owner, "Ler");
	const body = { version: 0, habitId, archived: true };
	expect((await put(owner, { ...body, archived: 1 })).status).toBe(422);
	expect((await put(other, body)).status).toBe(404);
	await db.update(habits).set({ deleted_at: 1 }).where(eq(habits.id, habitId));
	expect((await put(owner, body)).status).toBe(404);
	expect(await (await read(owner)).json()).toEqual({
		version: 0,
		placements: {},
	});
});
it("keeps independent explicit choices and rejects stale writes without changing habits or sync", async () => {
	const owner = await createUser(api, "owner@example.com");
	const other = await createUser(api, "other@example.com");
	const first = await create(owner, "Ler"),
		second = await create(owner, "Estudar");
	const before = await db.select().from(habits);
	const cursors = await db.select().from(syncState);
	const change = { version: 0, habitId: first, archived: true };
	const writes = await Promise.all([put(owner, change), put(owner, change)]);
	expect(writes.map((r) => r.status).sort()).toEqual([200, 409]);
	expect(
		(await put(owner, { ...change, version: 1, habitId: second })).status
	).toBe(200);
	expect(
		(await put(owner, { ...change, version: 1, archived: false })).status
	).toBe(409);
	const updated = await put(owner, { ...change, version: 2, archived: false });
	const snapshot = {
		version: 3,
		placements: { [first]: false, [second]: true },
	};
	expect(await updated.json()).toEqual(snapshot);
	expect(await (await read(owner)).json()).toEqual(snapshot);
	expect(await (await read(other)).json()).toEqual({
		version: 0,
		placements: {},
	});
	expect(await db.select().from(habits)).toEqual(before);
	expect(await db.select().from(syncState)).toEqual(cursors);
});

it("accepts a weekly placement only for its owner", async () => {
	const owner = await createUser(api, "owner@example.com");
	const other = await createUser(api, "other@example.com");
	const habitId = crypto.randomUUID();
	const response = await api.request(
		"/v1/sync/weekly/push",
		json(
			{
				protocol: 1,
				weekly_version: 1,
				mutation: {
					type: "weekly.create",
					name: "Nadar",
					habit_id: habitId,
					mutation_id: crypto.randomUUID(),
					created_at: 1,
					start_date: "2026-10-04",
					version: {
						id: crypto.randomUUID(),
						effective_date: "2026-10-04",
						goal: { type: "days", target: 3 },
					},
				},
			},
			{
				method: "POST",
				headers: { ...owner.auth(), "X-Habits-Weekly-Version": "1" },
			}
		)
	);
	expect(response.status).toBe(200);
	const body = { habitId, version: 0, archived: true };
	expect((await put(other, body)).status).toBe(404);
	expect((await put(owner, body)).status).toBe(200);
	expect(
		(await put(owner, { ...body, archived: false, version: 1 })).status
	).toBe(200);
});
