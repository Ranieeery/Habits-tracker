import { GOAL_VERSION_HEADER } from "@habits/contracts";
import { expect, it } from "vitest";
import { createUser, db, makeApi, resetDb, json } from "./helpers.ts";
import { getGoalSeq, writeGoal } from "../src/repos/goals.ts";
import { setCompletion } from "../src/repos/completions.ts";
import { GoalSnapshotConflict, writeSyncChanges } from "../src/repos/sync.ts";
import { goalAccess } from "../src/repos/goal-access.ts";
it("retains old binary edits, retires legacy actions and guards stale batches", async () => {
	await resetDb();
	const today = "2026-10-09";
	const api = makeApi(today + "T15:00:00Z", { ALLOW_SIGNUP: "true" });
	const owner = await createUser(api, "owner@example.com");
	const headers = owner.auth();
	const capable = { ...headers, [GOAL_VERSION_HEADER]: "1" };
	const id = crypto.randomUUID();
	const path = "/v1/habits/" + id;
	const schedule = { type: "weekdays", days: [0, 1, 2, 3, 4, 5, 6] };
	const created = await api.request(
		"/v1/habits",
		json(
			{ id, name: "Ler", schedule, start_date: "2026-10-08" },
			{ method: "POST", headers }
		)
	);
	expect(created.status).toBe(201);
	const stale = await goalAccess(db, owner.id);
	const version = {
		id: crypto.randomUUID(),
		goal: { type: "duration" as const, step: 1, target: 60 },
		effective_date: today,
	};
	expect(
		await writeGoal(db, owner.id, {
			expectedSeq: await getGoalSeq(db, owner.id),
			revision: 0,
			history: [version],
			change: {
				type: "goal.set",
				version,
				mutation_id: crypto.randomUUID(),
				habit_id: id,
				expected_version_id: null,
				created_at: 1,
			},
			completions: [],
		})
	).toBe(true);
	const legacy = await api.request("/v1/insights", { headers });
	expect(await legacy.json()).toMatchObject({ habits: [] });
	const modern = await api.request("/v1/insights", { headers: capable });
	expect(await modern.json()).toMatchObject({ habits: [{ id }] });
	expect(
		(
			await api.request(
				path,
				json({ name: "Changed" }, { method: "PATCH", headers })
			)
		).status
	).toBe(404);
	expect(
		(
			await api.request(
				path,
				json(
					{ schedule: { type: "weekdays", days: [1] } },
					{ method: "PATCH", headers: capable }
				)
			)
		).status
	).toBe(409);
	expect(
		(
			await api.request(
				path + "/completions/2026-10-08",
				json({ completed: true }, { method: "PUT", headers })
			)
		).status
	).toBe(200);
	expect(
		await setCompletion(
			db,
			owner.id,
			{
				goalSeq: stale.seq,
				habitId: id,
				id: crypto.randomUUID(),
				date: today,
				completed: true,
			},
			1
		)
	).toBeNull();
	await expect(
		writeSyncChanges(
			db,
			owner.id,
			{
				goalSeq: stale.seq,
				newHabits: [],
				habitUpdates: [],
				completions: [],
				processed: [{ mutation_id: crypto.randomUUID(), canonical_id: id }],
			},
			1
		)
	).rejects.toThrow(GoalSnapshotConflict);
});
