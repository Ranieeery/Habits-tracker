import {
	DayResponse,
	HabitListResponse,
	ArchivedTasksResponse,
	HabitResponse,
	SummaryResponse,
	SyncPullResponse,
	SyncPushResponse,
} from "@habits/contracts";
import { env } from "cloudflare:workers";
import { beforeEach, expect, it } from "vitest";
import { uuidV7 } from "../src/lib/ids.ts";
import {
	findProcessedMutations,
	loadSyncRecords,
	writeSyncChanges,
} from "../src/repos/sync.ts";
import { createUser, db, json, makeApi, resetDb } from "./helpers.ts";

const today = "2026-10-09";
const now = today + "T15:00:00Z";
const id = () => uuidV7(Date.parse(now));
const daily = {
	name: "Ler",
	schedule: { type: "weekdays", days: [0, 1, 2, 3, 4, 5, 6] },
	start_date: today,
};
const lifecycle = {
	end_date: "2026-10-12",
	pauses: [{ start_date: "2026-10-10", resume_date: "2026-10-12" }],
};

beforeEach(resetDb);

async function setup() {
	const api = makeApi(now);
	const owner = await createUser(api, "owner@example.com");
	const request = (path: string, method = "GET", body?: unknown) =>
		api.request(
			"/v1/" + path,
			json(body, {
				method,
				headers: { ...owner.auth(), "X-Habits-Schedule-Version": "3" },
			})
		);
	const post = (fields: Record<string, unknown>) =>
		request("habits", "POST", { ...daily, ...fields });
	const create = async (fields: Record<string, unknown>) => {
		const response = await post(fields);
		expect(response.status).toBe(201);
		return HabitResponse.parse(await response.json()).habit;
	};
	const patch = (habitId: string, changes: unknown) =>
		request("habits/" + habitId, "PATCH", changes);
	const pull = async (cursor?: string) =>
		SyncPullResponse.parse(
			await (
				await request("sync/pull" + (cursor ? "?cursor=" + cursor : ""))
			).json()
		);
	const push = async (mutations: unknown[]) => {
		const response = await request("sync/push", "POST", {
			protocol: 1,
			mutations,
		});
		expect(response.status).toBe(200);
		return SyncPushResponse.parse(await response.json()).results;
	};
	const day = async (date: string) =>
		DayResponse.parse(await (await request("day?date=" + date)).json());
	return { api, owner, request, post, create, patch, pull, push, day };
}

it("accepts legacy inserts, advances the sync cursor for lifecycle-only writes and preserves pauses on older edits", async () => {
	const { owner, pull, patch } = await setup();
	const habitId = id();
	await env.DB.prepare(
		"INSERT INTO habits (id, user_id, name, schedule, start_date, created_at, updated_at) VALUES (?, ?, 'Ler', ?, ?, ?, ?)"
	)
		.bind(
			habitId,
			owner.id,
			JSON.stringify(daily.schedule),
			today,
			Date.parse(now),
			Date.parse(now)
		)
		.run();
	const before = await pull();
	expect(before.changes.habits).toHaveLength(1);
	expect(before.changes.habits[0]).not.toHaveProperty("lifecycle");
	expect(before.changes.habits[0]).not.toHaveProperty("schedule_history");
	expect(
		(await patch(habitId, { lifecycle, expected_lifecycle: null })).status
	).toBe(200);
	const after = await pull(before.cursor);
	expect(after.changes.habits[0]).toMatchObject({ id: habitId, lifecycle });
	const rename = await patch(habitId, { name: "Ler mais" });
	expect(HabitResponse.parse(await rename.json()).habit).toMatchObject({
		name: "Ler mais",
		lifecycle,
	});
	expect(
		(
			await patch(habitId, {
				lifecycle: { end_date: null, pauses: [] },
				expected_lifecycle: null,
			})
		).status
	).toBe(409);
	expect((await pull(after.cursor)).changes.habits[0]?.lifecycle).toEqual(
		lifecycle
	);
});

it("applies a legacy schedule edit on the account day and preserves preceding dates and pauses", async () => {
	const { api, create, day, request, patch, pull } = await setup();
	const habit = await create({ start_date: "2026-10-05", lifecycle });
	const before = await pull();
	// Still Friday 9 October in São Paulo.
	api.setNow("2026-10-10T01:00:00Z");
	const schedule = { type: "weekdays", days: [1] };
	const response = await patch(habit.id, { schedule });
	expect(response.status).toBe(200);
	const history = [{ before: today, schedule: daily.schedule }];
	expect(HabitResponse.parse(await response.json()).habit).toMatchObject({
		schedule,
		schedule_history: history,
		lifecycle,
	});
	expect((await day("2026-10-08")).possible_habits.map((h) => h.id)).toEqual([
		habit.id,
	]);
	expect((await day(today)).possible_habits).toEqual([]);
	expect((await day("2026-10-10")).possible_habits).toEqual([]);
	const list = HabitListResponse.parse(await (await request("habits")).json());
	expect(list.schedule_history_supported).toBe(true);
	expect(list.habits[0]?.schedule_history).toEqual(history);
	expect(
		(await pull(before.cursor)).changes.habits[0]?.schedule_history
	).toEqual(history);
	const correction = {
		schedule: { type: "weekdays", days: [2] },
		schedule_edit: {
			effective_from: habit.start_date,
			expected_schedule: schedule,
			expected_history: history,
		},
	};
	expect((await patch(habit.id, correction)).status).toBe(200);
	expect((await day("2026-10-08")).possible_habits).toEqual([]);
	expect(
		(await patch(habit.id, { ...correction, schedule: daily.schedule })).status
	).toBe(409);
	expect((await pull()).changes.habits[0]?.lifecycle).toEqual(lifecycle);
});

it("keeps an offline schedule edit's local day, rejects a stale snapshot, and accepts old renames", async () => {
	const { create, push, pull, day } = await setup();
	const habit = await create({ start_date: "2026-10-05" });
	const before = await pull();
	const effective_from = "2026-10-08";
	const schedule = { type: "weekdays", days: [1] };
	const edit = {
		type: "schedule.update",
		habit_id: habit.id,
		mutation_id: id(),
		created_at: Date.parse("2026-10-08T15:00:00Z"),
		changes: {
			schedule,
			schedule_edit: {
				effective_from,
				expected_schedule: daily.schedule,
				expected_history: [],
			},
		},
	};
	const result = await push([
		edit,
		{
			...edit,
			mutation_id: id(),
			changes: { ...edit.changes, schedule: { type: "weekdays", days: [2] } },
		},
		{
			...edit,
			type: "habit.update",
			mutation_id: id(),
			changes: { name: "Ler mais" },
		},
	]);
	expect(result.map((r) => r.status)).toEqual([
		"applied",
		"rejected",
		"applied",
	]);
	expect(result[1]?.error?.code).toBe("conflict");
	expect((await push([edit]))[0]?.status).toBe("duplicate");
	expect((await pull(before.cursor)).changes.habits[0]).toMatchObject({
		name: "Ler mais",
		schedule,
		schedule_history: [{ before: effective_from, schedule: daily.schedule }],
	});
	expect((await day("2026-10-07")).possible_habits.map((h) => h.id)).toEqual([
		habit.id,
	]);
	expect((await day(effective_from)).possible_habits).toEqual([]);
});

it("keeps earlier routine checks out of the converted deadline and reuse picker", async () => {
	const { create, patch, request, day } = await setup();
	const habit = await create({ start_date: "2026-10-05" });
	const complete = async (date: string) =>
		expect(
			(
				await request("habits/" + habit.id + "/completions/" + date, "PUT", {
					completed: true,
				})
			).status
		).toBe(200);
	await complete("2026-10-08");
	expect(
		(
			await patch(habit.id, {
				schedule: { type: "deadline", due_date: "2026-10-15" },
			})
		).status
	).toBe(200);
	const list = async () =>
		HabitListResponse.parse(await (await request("habits")).json());
	const picker = async () =>
		ArchivedTasksResponse.parse(
			await (await request("habits/archived-tasks")).json()
		);
	expect((await list()).deadline_completions).toEqual([]);
	expect((await picker()).tasks).toEqual([]);
	expect((await day(today)).deadline?.map((row) => row.habit.id)).toEqual([
		habit.id,
	]);
	expect((await day("2026-10-08")).completed_habit_ids).toEqual([habit.id]);
	await complete(today);
	expect((await list()).deadline_completions).toEqual([
		{ habit_id: habit.id, date: today },
	]);
	expect((await picker()).tasks.map((row) => row.habit.id)).toEqual([habit.id]);
});

it("excludes pauses and days after the end from the day and year without losing a completion", async () => {
	const { api, create, day, request } = await setup();
	const habit = await create({ lifecycle });
	expect(habit.lifecycle).toEqual(lifecycle);
	expect(
		(
			await request("habits/" + habit.id + "/completions/" + today, "PUT", {
				completed: true,
			})
		).status
	).toBe(200);
	api.setNow("2026-10-13T15:00:00Z");
	expect((await day("2026-10-10")).possible_habits).toEqual([]);
	expect((await day("2026-10-12")).possible_habits).toEqual([habit]);
	expect((await day("2026-10-13")).possible_habits).toEqual([]);
	const summary = SummaryResponse.parse(
		await (await request("summary?year=2026")).json()
	);
	expect(summary.days.filter((day) => day.possible)).toEqual([
		{ date: today, possible: 1, completed: 1 },
		{ date: "2026-10-12", possible: 1, completed: 0 },
	]);
});

it("rejects invalid periods, including changing a bounded routine to a task without clearing the period", async () => {
	const { create, post, patch, pull } = await setup();
	const invalid = { end_date: "2026-10-08", pauses: [] };
	expect((await post({ lifecycle: invalid })).status).toBe(422);
	const once = { type: "once", date: today };
	const deadline = { type: "deadline", due_date: today };
	for (const schedule of [once, deadline]) {
		expect((await post({ schedule, lifecycle })).status).toBe(422);
	}
	const habit = await create({ lifecycle });
	expect((await patch(habit.id, { lifecycle: invalid })).status).toBe(422);
	expect((await patch(habit.id, { schedule: once })).status).toBe(422);
	expect((await pull()).changes.habits).toEqual([habit]);
	expect(
		(
			await patch(habit.id, {
				schedule: once,
				lifecycle: { end_date: null, pauses: [] },
			})
		).status
	).toBe(200);
});

it("applies offline edits per field and rejects stale or invalid mutations independently", async () => {
	const { pull, push } = await setup();
	const habit_id = id();
	const created_at = Date.parse(now);
	const creation = {
		...daily,
		type: "lifecycle.create",
		id: habit_id,
		mutation_id: id(),
		created_at,
		lifecycle,
	};
	expect((await push([creation]))[0]?.status).toBe("applied");
	const { cursor, changes } = await pull();
	expect(changes.habits[0]?.lifecycle).toEqual(lifecycle);
	const update = (changes: object) => ({
		type: "lifecycle" in changes ? "lifecycle.update" : "habit.update",
		mutation_id: id(),
		habit_id,
		created_at,
		changes,
	});
	const extended = { ...lifecycle, end_date: "2026-10-30" };
	const change = update({ lifecycle: extended, expected_lifecycle: lifecycle });
	const results = await push([
		change,
		update({
			lifecycle: { end_date: null, pauses: [] },
			expected_lifecycle: lifecycle,
		}),
		update({
			lifecycle: { end_date: "2026-10-08", pauses: [] },
			expected_lifecycle: extended,
		}),
		update({ description: "Treino" }),
	]);
	expect(results.map((result) => result.status)).toEqual([
		"applied",
		"rejected",
		"rejected",
		"applied",
	]);
	expect(results[1]?.error?.code).toBe("conflict");
	expect((await push([change]))[0]?.status).toBe("duplicate");
	expect((await pull(cursor)).changes.habits[0]).toMatchObject({
		id: habit_id,
		lifecycle: extended,
		description: "Treino",
	});
});

it("rolls back the sync batch and receipt if a competing update wins after validation", async () => {
	const { owner, create, patch, pull } = await setup();
	const habit = await create({});
	const { habitVersions } = await loadSyncRecords(db, owner.id, [habit.id], {
		from: today,
		to: today,
	});
	const mutation_id = id();
	const competing = { end_date: "2026-11-15", pauses: [] };
	expect((await patch(habit.id, { lifecycle: competing })).status).toBe(200);
	await expect(
		writeSyncChanges(
			db,
			owner.id,
			{
				newHabits: [],
				habitUpdates: [
					{
						habit: { ...habit, lifecycle },
						changes: { lifecycle },
						version: habitVersions.get(habit.id)!,
					},
				],
				completions: [],
				processed: [{ mutation_id, canonical_id: habit.id }],
			},
			Date.parse(now)
		)
	).rejects.toThrow();
	expect((await findProcessedMutations(db, owner.id, [mutation_id])).size).toBe(
		0
	);
	expect((await pull()).changes.habits[0]?.lifecycle).toEqual(competing);
});

it("reopens a cancelled task with the same identity and deadline", async () => {
	const { create, patch, day } = await setup();
	const schedule = { type: "deadline", due_date: "2026-10-12" };
	const task = await create({ schedule });
	expect((await patch(task.id, { archived: true })).status).toBe(200);
	expect((await day(today)).deadline ?? []).toEqual([]);
	const reopened = HabitResponse.parse(
		await (await patch(task.id, { archived: false })).json()
	);
	expect(reopened.habit).toMatchObject({
		id: task.id,
		archived_at: null,
		schedule,
	});
	expect((await day(today)).deadline?.map((entry) => entry.habit.id)).toEqual([
		task.id,
	]);
});

it("drops a cancelled one-off from today immediately and restores it on reopen", async () => {
	const { create, patch, day } = await setup();
	const task = await create({ schedule: { type: "once", date: today } });
	expect((await patch(task.id, { archived: true })).status).toBe(200);
	expect((await day(today)).possible_habits).toEqual([]);
	expect((await patch(task.id, { archived: false })).status).toBe(200);
	expect((await day(today)).possible_habits).toEqual([
		{ ...task, lifecycle: { end_date: null, pauses: [] } },
	]);
});

it("preserves cancellations over sync without treating legacy archives as cancellations", async () => {
	const { create, push, pull, day, owner } = await setup();
	const task = await create({ schedule: { type: "once", date: today } });
	const update = (archived: boolean) => ({
		type: "habit.update",
		mutation_id: id(),
		habit_id: task.id,
		created_at: Date.parse(now),
		changes: { archived },
	});
	expect((await push([update(true)]))[0]?.status).toBe("applied");
	const after = await pull();
	expect(after.changes.habits[0]?.lifecycle?.cancelled).toBe(true);
	expect((await day(today)).possible_habits).toEqual([]);
	expect((await push([update(false)]))[0]?.status).toBe("applied");
	const [reopened] = (await pull(after.cursor)).changes.habits;
	expect(reopened).toMatchObject({ id: task.id, archived_at: null });
	expect(reopened?.lifecycle?.cancelled).toBeUndefined();
	expect((await day(today)).possible_habits).toEqual([reopened]);

	// Legacy rows kept the archive date as an obligation. Preserve this on upgrade.
	await env.DB.prepare(
		"UPDATE habits SET archived_at = ?, lifecycle = NULL WHERE user_id = ? AND id = ?"
	)
		.bind(Date.parse(now), owner.id, task.id)
		.run();
	expect((await day(today)).possible_habits.map((habit) => habit.id)).toEqual([
		task.id,
	]);
});

it("excuses one date without a penalty, guards the account and restores it on undo", async () => {
	const { api, create, day, request, pull, patch } = await setup();
	const habit = await create({});
	const path = "habits/" + habit.id + "/exceptions";
	const exception = { kind: "excused", date: today };
	const change = { date: today, exception, expected: null };
	const stranger = await createUser(
		makeApi(now, { ALLOW_SIGNUP: "true" }),
		"other@example.com"
	);
	const outside = await api.request(
		"/v1/" + path,
		json(change, { method: "POST", headers: stranger.auth() })
	);
	expect(outside.status).toBe(404);
	for (const date of ["2026-10-10", "2026-09-08"]) {
		const invalid = await request(path, "POST", {
			date,
			exception: { ...exception, date },
			expected: null,
		});
		expect(invalid.status).toBe(422);
		expect(await invalid.json()).toMatchObject({
			error: { code: "date_out_of_range" },
		});
	}
	expect(
		(
			await request(path, "POST", {
				...change,
				exception: { ...exception, reason: "invalid" },
			})
		).status
	).toBe(422);
	const before = await pull();
	expect((await request(path, "POST", change)).status).toBe(200);
	expect((await request(path, "POST", change)).status).toBe(409);
	expect((await pull(before.cursor)).changes.habits[0]?.exceptions).toEqual([
		exception,
	]);
	await patch(habit.id, { name: "Outro nome" });
	const view = await day(today);
	expect(view.possible_habits).toEqual([]);
	expect(view.exceptions?.[0]?.exceptions).toEqual([exception]);
	const summary = async () =>
		SummaryResponse.parse(await (await request("summary?year=2026")).json());
	expect((await summary()).days.filter((d) => d.possible)).toEqual([]);
	const mark = () =>
		request("habits/" + habit.id + "/completions/" + today, "PUT", {
			completed: true,
		});
	expect((await mark()).status).toBe(409);
	expect(
		(
			await request(path, "POST", {
				date: today,
				exception: null,
				expected: exception,
			})
		).status
	).toBe(200);
	expect((await day(today)).possible_habits[0]?.id).toBe(habit.id);
	expect((await summary()).days.filter((d) => d.possible)).toEqual([
		{ date: today, possible: 1, completed: 0 },
	]);
	expect((await mark()).status).toBe(200);
	expect((await request(path, "POST", change)).status).toBe(409);
});
it("keeps a missed occurrence in the rate and rejects stale offline actions", async () => {
	const { create, push, pull, request } = await setup();
	const habit = await create({});
	const before = await pull();
	const missed = { date: today, kind: "missed", reason: "Viagem" };
	const mutation = {
		type: "exception.set",
		mutation_id: id(),
		created_at: Date.parse(now),
		habit_id: habit.id,
		change: { date: today, exception: missed, expected: null },
	};
	const check = {
		type: "completion.set",
		mutation_id: id(),
		id: id(),
		habit_id: habit.id,
		date: today,
		completed: true,
		created_at: Date.parse(now),
	};
	const result = await push([mutation, check]);
	expect(result.map((row) => row.status)).toEqual(["applied", "rejected"]);
	expect((await push([mutation]))[0]?.status).toBe("duplicate");
	expect((await pull(before.cursor)).changes.habits[0]?.exceptions).toEqual([
		missed,
	]);
	const summary = SummaryResponse.parse(
		await (await request("summary?year=2026")).json()
	);
	expect(summary.days.filter((d) => d.possible)).toEqual([
		{ date: today, possible: 1, completed: 0 },
	]);
	const undo = {
		...mutation,
		mutation_id: id(),
		change: { date: today, exception: null, expected: missed },
	};
	const stale = {
		...undo,
		mutation_id: id(),
		change: { ...undo.change, expected: { ...missed, reason: "Outra" } },
	};
	const after = await push([stale, undo, { ...check, mutation_id: id() }]);
	expect(after.map((row) => row.status)).toEqual([
		"rejected",
		"applied",
		"applied",
	]);
	expect((await pull(before.cursor)).changes.habits[0]?.exceptions).toEqual([]);
});

it("keeps a legacy offline rename alongside a concurrent decision and rejects only the stale check", async () => {
	const { create, push, pull, request, day } = await setup();
	const habit = await create({ lifecycle });
	const { cursor } = await pull();
	const mutation = {
		type: "habit.update",
		habit_id: habit.id,
		mutation_id: id(),
		created_at: Date.parse(now) - 86400000,
		changes: { name: "Leitura" },
	};
	const exception = { date: today, kind: "excused" };
	const decision = await request("habits/" + habit.id + "/exceptions", "POST", {
		date: today,
		expected: null,
		exception,
	});
	expect(decision.status).toBe(200);
	const stale = {
		type: "completion.set",
		habit_id: habit.id,
		mutation_id: id(),
		id: id(),
		created_at: mutation.created_at,
		date: today,
		completed: true,
	};
	expect(await push([mutation, stale])).toMatchObject([
		{ status: "applied" },
		{ status: "rejected", error: { code: "conflict" } },
	]);
	expect(await push([mutation])).toMatchObject([{ status: "duplicate" }]);
	const { changes } = await pull(cursor);
	expect(changes.habits).toMatchObject([
		{ id: habit.id, name: "Leitura", lifecycle, exceptions: [exception] },
	]);
	expect(changes.completions).toEqual([]);
	expect((await day(today)).exceptions?.[0]?.name).toBe("Leitura");
});
