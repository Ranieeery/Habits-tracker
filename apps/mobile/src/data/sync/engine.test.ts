import type { Mutation } from "@habits/contracts";
import {
	dayItems,
	completionKey,
	moveHabit,
	scheduleEdit,
	uuidV7,
} from "@habits/core";
import { describe, expect, it } from "vitest";
import { createLocalRepository } from "../local/local-repository.ts";
import { createLocalStore, type LocalStore } from "../local/store.ts";
import {
	createFakeServer,
	type FakeServer,
	serverCompletion,
} from "../local/testing/fake-server.ts";
import { openNodeDatabase } from "../local/testing/node-sql.ts";
import {
	WRITE_DEBOUNCE_MS,
	BACKOFF_BASE_MS,
	backoffDelay,
	createSyncEngine,
	DEPENDENCY_FAILED_CODE,
	PULL_PAGE_SIZE,
	type Timers,
} from "./engine.ts";
import { describeFailures, habitNames } from "./failures.ts";
import { TransportError } from "./transport.ts";

const NOW = Date.parse("2026-10-09T15:00:00Z"); // 12:00 in São Paulo
const TODAY = "2026-10-09";
const DAY_MS = 24 * 60 * 60_000;
const EVERY_DAY = { type: "weekdays" as const, days: [0, 1, 2, 3, 4, 5, 6] };

function fakeTimers() {
	const pending: { callback: () => void; ms: number }[] = [];
	const timers: Timers = {
		setTimeout: (callback, ms) => {
			const timer = { callback, ms };
			pending.push(timer);
			return timer;
		},
		clearTimeout: (handle) => {
			const index = pending.indexOf(handle as (typeof pending)[number]);
			if (index >= 0) pending.splice(index, 1);
		},
	};
	return { timers, pending };
}

let counter = 0;
const randomBytes = () => {
	const bytes = new Uint8Array(16);
	new DataView(bytes.buffer).setUint32(12, ++counter);
	return bytes;
};

async function setup(
	options: { server?: FakeServer; store?: LocalStore } = {}
) {
	let now = NOW;
	const server = options.server ?? createFakeServer(NOW);
	const store =
		options.store ?? createLocalStore(async () => openNodeDatabase());
	const { timers, pending } = fakeTimers();
	const events = { unauthorized: 0, changed: 0 };
	const newId = () => uuidV7(now, randomBytes());
	const engine = createSyncEngine({
		store,
		transport: server,
		now: () => now,
		random: () => 0.5,
		timers,
		owner: "this-device",
		onUnauthorized: () => events.unauthorized++,
		onDataChanged: () => events.changed++,
	});
	const repository = createLocalRepository({
		store,
		remoteSettings: {
			getSettings: async () => server.settings,
			updateSettings: async () => server.settings,
		},
		now: () => now,
		newId,
		onWrite: () => engine.notifyLocalWrite(),
	});
	await store.ensureUser("user-1");
	engine.start();
	return {
		server,
		store,
		engine,
		repository,
		events,
		pending,
		newId,
		setNow: (ms: number) => {
			now = ms;
			server.setNow(ms);
		},
	};
}

/** A habit created on the server by another device. */
function serverHabit(server: FakeServer, name = "Ler"): string {
	const id = uuidV7(NOW, randomBytes());
	server.write({
		mutation_id: uuidV7(NOW, randomBytes()),
		created_at: NOW,
		type: "habit.create",
		id,
		name,
		schedule: EVERY_DAY,
		start_date: "2026-10-02",
	});
	return id;
}

describe("sync engine", () => {
	it.each([
		"push",
		"lost response",
		"pull",
		"settings",
		"weekly",
		"weekly storage",
	] as const)(
		"preserves today's completion across a %s failure and a restart",
		async (stage) => {
			const db = openNodeDatabase();
			const open = () => createLocalStore(async () => db);
			const server = createFakeServer(NOW);
			server.settings.timezone = "Asia/Karachi";
			const habitId = serverHabit(server);
			let failWeekly = false;
			const failure = {
				kind: "transient",
				status: 503,
				retryAfterMs: null,
			} as const;
			server.weekly = {
				pull: async () => {
					if (failWeekly) {
						failWeekly = false;
						throw new TransportError(failure);
					}
					return {
						protocol: 1,
						weekly_version: 1,
						routines: [],
						entries: [],
						facts_seq: server.state.completions.size + 1,
						cursor: "weekly",
						has_more: false,
					};
				},
				push: async () => {
					throw Error("Unexpected weekly write");
				},
			};
			const { engine, repository, store } = await setup({
				server,
				store: open(),
			});
			expect(await engine.sync("launch")).toBe("synced");
			await repository.setCompletion(habitId, TODAY, true);
			if (stage === "weekly storage") {
				await db.exec(
					"CREATE TRIGGER interrupt_weekly BEFORE INSERT ON meta WHEN NEW.key='weekly_version' BEGIN SELECT RAISE(ABORT, 'interrupted'); END;"
				);
			} else if (stage === "weekly") failWeekly = true;
			else if (stage === "lost response") server.dropNextPushResponse();
			else server.failNext(stage, failure);
			expect(await engine.sync("write")).toBe(
				stage === "lost response" ? "offline" : "failed"
			);
			expect(engine.getStatus().state).toBe(
				stage === "lost response" ? "offline" : "error"
			);
			expect((await repository.getDay(TODAY)).completed_habit_ids).toEqual([
				habitId,
			]);
			expect(server.state.completions.size).toBe(stage === "push" ? 0 : 1);
			const queued = await store.readOutbox();
			const expected =
				stage === "pull"
					? ["applied"]
					: stage === "push" || stage === "lost response"
						? ["pending"]
						: [];
			expect(queued.map((entry) => entry.state)).toEqual(expected);
			if (stage === "weekly storage")
				await db.exec("DROP TRIGGER interrupt_weekly");
			await engine.stop();
			const reopened = await setup({ server, store: open() });
			expect(
				(await reopened.repository.getDay(TODAY)).completed_habit_ids
			).toEqual([habitId]);
			expect(await reopened.engine.sync("launch")).toBe("synced");
			expect(await reopened.store.readOutbox()).toEqual([]);
			expect(server.state.completions.size).toBe(1);
			expect(
				new Set(server.calls.push.flat().map((m) => m.mutation_id)).size
			).toBe(1);
			expect(
				(await reopened.repository.getDay(TODAY)).completed_habit_ids
			).toEqual([habitId]);
			expect(reopened.engine.getStatus()).toMatchObject({
				state: "idle",
				error: null,
				pending: 0,
			});
			await reopened.engine.stop();
		}
	);

	it("keeps a completion visible when a foreground pull overlaps a write and settings fail", async () => {
		const { server, store, repository, engine, setNow } = await setup();
		const id = serverHabit(server);
		expect(await engine.sync("launch")).toBe("synced");
		const pull = server.pull.bind(server);
		const started = Promise.withResolvers<void>();
		const resume = Promise.withResolvers<void>();
		server.pull = async (...args) => {
			const page = await pull(...args);
			started.resolve();
			await resume.promise;
			return page;
		};
		server.failNext("settings", {
			kind: "transient",
			status: 503,
			retryAfterMs: null,
		});
		const foreground = engine.sync("foreground");
		await started.promise;
		await repository.setCompletion(id, TODAY, true);
		const queued = engine.sync("write");
		resume.resolve();
		expect(await foreground).toBe("failed");
		expect(await queued).toBe("skipped");
		expect(engine.getStatus()).toMatchObject({ state: "error", pending: 1 });
		expect((await repository.getDay(TODAY)).completed_habit_ids).toEqual([id]);
		expect(server.calls.push).toHaveLength(0);
		const retryAt = engine.getStatus().nextRetryAt;
		if (retryAt === null) throw Error("Missing retry");
		setNow(retryAt);
		expect(await engine.sync("retry")).toBe("synced");
		expect(engine.getStatus()).toMatchObject({
			state: "idle",
			pending: 0,
			error: null,
		});
		expect(server.calls.push.flat()).toHaveLength(1);
		expect(await store.readOutbox()).toEqual([]);
		expect((await repository.getDay(TODAY)).completed_habit_ids).toEqual([id]);
		await engine.stop();
	});

	it("leaves room for reminder undo, then returns to normal sync timing", async () => {
		const { engine, pending } = await setup();
		engine.notifyLocalWrite(6000);
		expect(pending.map((timer) => timer.ms)).toEqual([
			WRITE_DEBOUNCE_MS + 6000,
		]);
		engine.notifyLocalWrite();
		expect(pending.map((timer) => timer.ms)).toEqual([WRITE_DEBOUNCE_MS]);
		await engine.stop();
	});
	it("replays a last-to-first drag after restart without overwriting a remote rename or completion", async () => {
		const db = openNodeDatabase();
		const open = () => createLocalStore(async () => db);
		const { server, engine, repository, newId } = await setup({
			store: open(),
		});
		for (const name of ["A", "B", "C"]) serverHabit(server, name);
		expect(await engine.sync("launch")).toBe("synced");
		engine.setOnline(false);
		const original = await repository.listHabits();
		const last = original[2]!.id;
		const expected = [last, original[0]!.id, original[1]!.id];
		for (const { habit_id, sort_key } of moveHabit(original, last, 0))
			await repository.updateHabit(habit_id, { sort_key });
		await engine.stop();
		server.write({
			type: "habit.update",
			mutation_id: newId(),
			created_at: NOW,
			habit_id: last,
			changes: { name: "Renamed" },
		});
		server.write({
			type: "completion.set",
			mutation_id: newId(),
			created_at: NOW,
			id: newId(),
			habit_id: last,
			date: TODAY,
			completed: true,
		});
		const restarted = await setup({ store: open(), server });
		const order = async () =>
			(await restarted.repository.listHabits()).map((h) => h.id);
		expect(await order()).toEqual(expected);
		for (const reason of ["network", "manual"] as const) {
			expect(await restarted.engine.sync(reason)).toBe("synced");
			expect(await order()).toEqual(expected);
			expect((await restarted.repository.listHabits())[0]?.name).toBe(
				"Renamed"
			);
			expect(
				dayItems(await restarted.repository.getDay(TODAY)).items.filter(
					(i) => i.done
				)
			).toHaveLength(1);
			expect(await restarted.store.counts()).toMatchObject({
				pending: 0,
				failed: 0,
			});
		}
		expect(server.state.completions.size).toBe(1);
	});
	it("recovers an exception rejected by an older server after upgrade", async () => {
		const { engine, server, store, repository } = await setup();
		const habitId = serverHabit(server);
		await engine.sync("launch");
		engine.setOnline(false);
		const exception = { date: TODAY, kind: "missed" as const };
		await repository.setException(habitId, {
			date: TODAY,
			exception,
			expected: null,
		});
		const push = server.push.bind(server);
		server.push = async (mutations) =>
			mutations.map((m) => ({
				mutation_id: m.mutation_id,
				status: "rejected" as const,
				error: { code: "validation_error", message: "Invalid mutation" },
			}));
		engine.setOnline(true);
		await engine.sync("manual");
		const failed = await store.readOutbox();
		expect(failed).toMatchObject([
			{ state: "failed", mutation: { type: "exception.set" } },
		]);
		expect((await repository.getDay(TODAY)).possible_habits).toHaveLength(1);
		server.push = push;
		await engine.retry(failed.map((e) => e.mutation.mutation_id));
		await engine.sync("manual");
		expect(server.state.habits.get(habitId)?.exceptions).toEqual([exception]);
		expect(await store.readOutbox()).toEqual([]);
	});

	it.each(["excused", "missed"] as const)(
		"keeps a %s decision through offline replay, sync, restart and undo",
		async (kind) => {
			const { engine, store, server, repository, setNow } = await setup();
			const id = serverHabit(server);
			await engine.sync("launch");
			engine.setOnline(false);
			const exception = {
				date: TODAY,
				kind,
				...(kind === "missed" && { reason: "Consulta" }),
			};
			const change = { date: TODAY, exception, expected: null };
			await repository.setException(id, change);
			const day = dayItems(await repository.getDay(TODAY));
			expect(day.items).toEqual([]);
			expect(day.exceptions?.[0]?.exceptions).toEqual([exception]);
			expect(day.progress.possible).toBe(kind === "missed" ? 1 : 0);
			await expect(
				repository.setCompletion(id, TODAY, true)
			).rejects.toMatchObject({ kind: "conflict" });
			await expect(repository.setException(id, change)).rejects.toMatchObject({
				kind: "conflict",
			});
			expect(await store.readOutbox()).toMatchObject([
				{ mutation: { type: "exception.set", change } },
			]);
			setNow(NOW + DAY_MS);
			engine.setOnline(true);
			await engine.sync("manual");
			expect(server.state.habits.get(id)?.exceptions).toEqual([exception]);
			expect((await store.readMirror()).habits[0]?.exceptions).toEqual([
				exception,
			]);
			expect(await store.readOutbox()).toEqual([]);
			engine.stop();
			const second = await setup({ store, server });
			second.setNow(NOW + DAY_MS);
			second.engine.setOnline(false);
			await second.repository.setException(id, {
				date: TODAY,
				exception: null,
				expected: exception,
			});
			expect(
				(await second.repository.getDay(TODAY)).possible_habits
			).toHaveLength(1);
			second.engine.setOnline(true);
			await second.engine.sync("manual");
			expect(server.state.habits.get(id)?.exceptions ?? []).toEqual([]);
			expect(await store.readOutbox()).toEqual([]);
		}
	);
	it("keeps a rejected exception for retry without overwriting another device's reason", async () => {
		const { engine, server, store, repository, newId } = await setup();
		const id = serverHabit(server);
		await engine.sync("launch");
		engine.setOnline(false);
		const exception = {
			date: TODAY,
			kind: "missed" as const,
			reason: "Outra cidade",
		};
		await repository.setException(id, {
			date: TODAY,
			exception: { date: TODAY, kind: "excused" },
			expected: null,
		});
		server.write({
			type: "exception.set",
			mutation_id: newId(),
			created_at: NOW,
			habit_id: id,
			change: { date: TODAY, exception, expected: null },
		});
		engine.setOnline(true);
		await engine.sync("manual");
		expect(await store.readOutbox()).toMatchObject([
			{ state: "failed", mutation: { type: "exception.set" } },
		]);
		expect(
			(await repository.getDay(TODAY)).exceptions?.[0]?.exceptions
		).toEqual([exception]);
	});

	it("replays a pre-upgrade pending edit using the account day without rewriting its payload", async () => {
		const { engine, store, repository, server, newId } = await setup();
		const id = serverHabit(server);
		await engine.sync("launch");
		engine.setOnline(false);
		const legacy: Mutation = {
			type: "habit.update",
			mutation_id: newId(),
			created_at: NOW - DAY_MS,
			habit_id: id,
			changes: { schedule: { type: "weekdays", days: [1] } },
		};
		await store.enqueue(legacy, NOW - DAY_MS);
		const history = [{ before: TODAY, schedule: EVERY_DAY }];
		expect((await repository.listHabits())[0]?.schedule_history).toEqual(
			history
		);
		expect((await store.readOutbox())[0]?.mutation).toEqual(legacy);
		engine.setOnline(true);
		await engine.sync("manual");
		expect(server.state.habits.get(id)?.schedule_history).toEqual(history);
	});
	it("honors an explicit retroactive correction and preserves completions and pauses", async () => {
		const { engine, store, repository, server } = await setup();
		const id = serverHabit(server);
		await engine.sync("launch");
		engine.setOnline(false);
		const lifecycle = {
			end_date: null,
			pauses: [{ start_date: "2026-10-04", resume_date: "2026-10-06" }],
		};
		await repository.setCompletion(id, "2026-10-07", true);
		const current = await repository.updateHabit(id, {
			schedule: { type: "weekdays", days: [1] },
			lifecycle,
		});
		const correction = scheduleEdit(current, TODAY, true);
		await repository.updateHabit(id, {
			schedule: { type: "weekdays", days: [2] },
			schedule_edit: correction,
		});
		expect(
			(await repository.getDay("2026-10-08")).possible_habits
		).toHaveLength(0);
		expect((await repository.getDay("2026-10-07")).completed_habit_ids).toEqual(
			[id]
		);
		engine.setOnline(true);
		await engine.sync("manual");
		expect((await store.readMirror()).habits[0]).toMatchObject({
			lifecycle,
			schedule: { type: "weekdays", days: [2] },
		});
		expect(
			(await store.readMirror()).habits[0]?.schedule_history ?? []
		).toEqual([]);
		expect(await store.readOutbox()).toEqual([]);
		expect((await repository.getDay("2026-10-07")).completed_habit_ids).toEqual(
			[id]
		);
	});
	it("freezes the account day for an offline edit, preserving previous dates through a delayed sync", async () => {
		const { engine, store, repository, server, setNow } = await setup();
		const id = serverHabit(server);
		await engine.sync("launch");
		engine.setOnline(false);
		setNow(Date.parse("2026-10-10T01:30:00Z")); // Still Oct 9 in São Paulo.
		const schedule = { type: "weekdays" as const, days: [1] };
		const previous = (await repository.listHabits())[0]!;
		const edited = await repository.updateHabit(id, { schedule });
		const history = [{ before: TODAY, schedule: EVERY_DAY }];
		expect(edited.schedule_history).toEqual(history);
		expect(
			(await repository.getDay("2026-10-08")).possible_habits
		).toHaveLength(1);
		expect((await repository.getDay(TODAY)).possible_habits).toHaveLength(0);
		await expect(
			repository.updateHabit(id, {
				schedule: EVERY_DAY,
				schedule_edit: scheduleEdit(previous, TODAY, false),
			})
		).rejects.toMatchObject({ kind: "conflict" });
		expect(await store.readOutbox()).toMatchObject([
			{
				mutation: {
					type: "schedule.update",
					changes: {
						schedule_edit: {
							effective_from: TODAY,
							expected_history: [],
							expected_schedule: EVERY_DAY,
						},
					},
				},
			},
		]);
		setNow(NOW + 2 * DAY_MS);
		engine.setOnline(true);
		await engine.sync("manual");
		expect(server.state.habits.get(id)?.schedule_history).toEqual(history);
		expect((await store.readMirror()).habits[0]?.schedule_history).toEqual(
			history
		);
		expect(await store.readOutbox()).toEqual([]);
	});
	it("retains a schedule edit rejected by an older API and retries the same boundary after upgrade", async () => {
		const { engine, store, server, repository } = await setup();
		const id = serverHabit(server);
		await engine.sync("launch");
		engine.setOnline(false);
		await repository.updateHabit(id, {
			schedule: { type: "weekdays", days: [1] },
		});
		const push = server.push.bind(server);
		server.push = async (mutations) =>
			mutations.map((mutation) => ({
				mutation_id: mutation.mutation_id,
				status: "rejected" as const,
				error: { code: "validation_error", message: "Invalid mutation" },
			}));
		engine.setOnline(true);
		await engine.sync("manual");
		const failed = await store.readOutbox();
		expect(failed).toMatchObject([
			{
				state: "failed",
				mutation: {
					type: "schedule.update",
					changes: { schedule_edit: { effective_from: TODAY } },
				},
			},
		]);
		expect(server.state.habits.get(id)?.schedule).toEqual(EVERY_DAY);
		server.push = push;
		await engine.retry(failed.map((entry) => entry.mutation.mutation_id));
		await engine.sync("manual");
		expect(server.state.habits.get(id)?.schedule_history).toEqual([
			{ before: TODAY, schedule: EVERY_DAY },
		]);
		expect(await store.readOutbox()).toEqual([]);
	});
	it("sends cancellation and reopening as lifecycle changes on the same task", async () => {
		const { engine, repository, server } = await setup();
		await engine.sync("launch");
		engine.setOnline(false);
		const task = await repository.createHabit({
			name: "Renovar",
			schedule: { type: "once", date: TODAY },
			start_date: TODAY,
		});
		await repository.updateHabit(task.id, { archived: true });
		engine.setOnline(true);
		await engine.sync("manual");
		expect(server.state.habits.get(task.id)?.lifecycle?.cancelled).toBe(true);
		await repository.updateHabit(task.id, { archived: false });
		await engine.sync("manual");
		expect(server.calls.push.flat().map((m) => m.type)).toEqual([
			"habit.create",
			"lifecycle.update",
			"lifecycle.update",
		]);
		expect(server.state.habits.get(task.id)?.archived_at).toBeNull();
		expect(
			(await repository.getDay(TODAY)).possible_habits.map((h) => h.id)
		).toEqual([task.id]);
	});
	it("retains a lifecycle write rejected by an older API and can retry after upgrade", async () => {
		const { server, repository, store, engine } = await setup();
		const id = serverHabit(server);
		await engine.sync("launch");
		engine.setOnline(false);
		const lifecycle = { end_date: "2026-10-14", pauses: [] };
		await repository.updateHabit(id, { lifecycle });
		const push = server.push.bind(server);
		server.push = async (mutations) =>
			mutations.map((mutation) => ({
				mutation_id: mutation.mutation_id,
				status: "rejected" as const,
				error: { code: "validation_error", message: "Invalid mutation" },
			}));
		engine.setOnline(true);
		await engine.sync("manual");
		const failed = await store.readOutbox();
		expect(failed).toMatchObject([
			{
				state: "failed",
				mutation: {
					type: "lifecycle.update",
					changes: { lifecycle, expected_lifecycle: null },
				},
			},
		]);
		expect(server.state.habits.get(id)?.lifecycle).toBeUndefined();
		server.push = push;
		await engine.retry(failed.map((item) => item.mutation.mutation_id));
		await engine.sync("manual");
		expect(server.state.habits.get(id)?.lifecycle).toEqual(lifecycle);
		expect(await store.readOutbox()).toEqual([]);
	});
	it("round-trips a bounded routine and a vacation through offline replay and the SQLite mirror", async () => {
		const { engine, repository, server, store } = await setup();
		await engine.sync("launch");
		engine.setOnline(false);
		const lifecycle = { end_date: "2026-10-12", pauses: [] };
		const routine = await repository.createHabit({
			name: "Estudar",
			schedule: EVERY_DAY,
			start_date: TODAY,
			lifecycle,
		});
		const vacation = {
			...lifecycle,
			pauses: [{ start_date: TODAY, resume_date: "2026-10-11" }],
		};
		await repository.updateHabit(routine.id, {
			lifecycle: vacation,
			expected_lifecycle: lifecycle,
		});
		await expect(
			repository.updateHabit(routine.id, {
				lifecycle,
				expected_lifecycle: null,
			})
		).rejects.toMatchObject({ kind: "conflict" });
		expect((await repository.getDay(TODAY)).possible_habits).toHaveLength(0);
		engine.setOnline(true);
		expect(await engine.sync("manual")).toBe("synced");
		expect(server.state.habits.get(routine.id)?.lifecycle).toEqual(vacation);
		expect(server.calls.push.flat().map((m) => m.type)).toEqual([
			"lifecycle.create",
			"lifecycle.update",
		]);
		expect((await store.readMirror()).habits[0]?.lifecycle).toEqual(vacation);
		expect(
			(await repository.getDay("2026-10-11")).possible_habits
		).toHaveLength(1);
		expect(
			(await repository.getDay("2026-10-12")).possible_habits
		).toHaveLength(1);
		expect(
			(await repository.getDay("2026-10-13")).possible_habits
		).toHaveLength(0);
	});

	it("keeps a v3 mirror readable on a failed upgrade pull and retries from scratch", async () => {
		const server = createFakeServer(NOW);
		const id = serverHabit(server);
		const { store, engine, repository } = await setup({ server });
		await engine.sync("launch");
		await store.setMeta("mirror_version", "3");
		server.failNext("pull", {
			kind: "transient",
			status: 503,
			retryAfterMs: null,
		});
		expect(await engine.sync("manual")).toBe("failed");
		expect(await store.getMeta("mirror_version")).toBe("3");
		expect((await repository.listHabits()).map((h) => h.id)).toEqual([id]);
		expect(await engine.sync("manual")).toBe("synced");
		expect(server.calls.pull.at(-1)).toBeNull();
		expect(await store.getMeta("mirror_version")).toBe("5");
	});
	it("first sync pulls everything, then works offline-first", async () => {
		const server = createFakeServer(NOW);
		const habitId = serverHabit(server);
		const { engine, repository, store } = await setup({ server });

		expect(engine.getStatus().initialSyncDone).toBe(false);
		expect(await engine.sync("launch")).toBe("synced");
		expect(engine.getStatus()).toMatchObject({
			state: "idle",
			initialSyncDone: true,
			pending: 0,
		});
		expect((await repository.listHabits()).map((h) => h.id)).toEqual([habitId]);
		expect(await store.getSettings()).toEqual(server.settings);
	});

	it("marks offline, keeps the change pending, and sends it when back", async () => {
		const server = createFakeServer(NOW);
		const habitId = serverHabit(server);
		const { engine, repository } = await setup({ server });
		await engine.sync("launch");

		engine.setOnline(false);
		await repository.setCompletion(habitId, TODAY, true);
		expect((await repository.getDay(TODAY)).completed_habit_ids).toEqual([
			habitId,
		]);
		expect(await engine.sync("write")).toBe("offline");
		expect(engine.getStatus()).toMatchObject({ state: "offline", pending: 1 });
		expect(serverCompletion(server, habitId, TODAY)).toBeUndefined();

		engine.setOnline(true); // network regained: syncs at once
		await new Promise((resolve) => setTimeout(resolve, 0));
		await engine.sync("manual");
		expect(serverCompletion(server, habitId, TODAY)?.deleted_at).toBeNull();
		expect(engine.getStatus()).toMatchObject({ state: "idle", pending: 0 });
		expect((await repository.getDay(TODAY)).completed_habit_ids).toEqual([
			habitId,
		]);
	});

	it("unchecking offline and checking again sends both in order", async () => {
		const server = createFakeServer(NOW);
		const habitId = serverHabit(server);
		const { engine, repository } = await setup({ server });
		await engine.sync("launch");
		await repository.setCompletion(habitId, TODAY, true);
		await repository.setCompletion(habitId, TODAY, false);
		await repository.setCompletion(habitId, TODAY, true);
		await engine.sync("manual");
		expect(server.calls.push.at(-1)?.map((m) => m.type)).toHaveLength(3);
		expect(serverCompletion(server, habitId, TODAY)?.deleted_at).toBeNull();
	});

	it("retries transient errors with exponential backoff and jitter", async () => {
		const { engine, server, pending } = await setup();
		server.failNext("pull", {
			kind: "transient",
			status: 503,
			retryAfterMs: null,
		});
		expect(await engine.sync("launch")).toBe("failed");
		expect(engine.getStatus()).toMatchObject({
			state: "error",
			error: "server",
		});
		// random() = 0.5: half of the first window.
		expect(pending.at(-1)?.ms).toBe(backoffDelay(0, 0.5));
		expect(backoffDelay(0, 0.5)).toBe(BACKOFF_BASE_MS / 2);
		// Writes and the interval wait for the backoff; the user does not.
		expect(await engine.sync("write")).toBe("skipped");

		server.failNext("pull", {
			kind: "transient",
			status: 503,
			retryAfterMs: null,
		});
		expect(await engine.sync("manual")).toBe("failed");
		expect(pending.at(-1)?.ms).toBe(backoffDelay(1, 0.5));
		expect(pending).toHaveLength(1); // one retry timer at a time

		pending.at(-1)!.callback(); // the retry fires
		await new Promise((resolve) => setTimeout(resolve, 0));
		await engine.sync("manual");
		expect(engine.getStatus()).toMatchObject({
			state: "idle",
			nextRetryAt: null,
		});
	});

	it("waits at least what Retry-After asks", async () => {
		const { engine, server, pending } = await setup();
		server.failNext("pull", {
			kind: "transient",
			status: 429,
			retryAfterMs: 120_000,
		});
		await engine.sync("launch");
		expect(pending.at(-1)?.ms).toBe(120_000);
	});

	it("runs one sync at a time and queues one more for calls in between", async () => {
		const { engine, server } = await setup();
		const [a, b, c] = await Promise.all([
			engine.sync("launch"),
			engine.sync("foreground"),
			engine.sync("manual"),
		]);
		expect([a, b, c]).toEqual(["synced", "synced", "synced"]);
		// The first run, plus one re-run for the calls made while it ran.
		expect(server.calls.pull).toHaveLength(2);
	});

	it("does not run while another context holds the database lease", async () => {
		const { engine, store } = await setup();
		await store.acquireLease("background-task", NOW, 60_000);
		expect(await engine.sync("manual")).toBe("busy");
		await store.releaseLease("background-task");
		expect(await engine.sync("manual")).toBe("synced");
	});

	it("accumulates multi-page pulls in memory and commits atomically on completion", async () => {
		const server = createFakeServer(NOW);
		const habitId = serverHabit(server);
		for (let day = 1; day <= 5; day++) {
			server.write({
				mutation_id: uuidV7(NOW, randomBytes()),
				created_at: NOW,
				type: "completion.set",
				id: uuidV7(NOW, randomBytes()),
				habit_id: habitId,
				date: `2026-10-0${day + 3}`,
				completed: true,
			});
		}
		const { engine, store } = await setup({ server });
		// Small pages: fail on the second page before has_more === false.
		const pull = server.pull.bind(server);
		let calls = 0;
		server.pull = async (cursor) => {
			calls += 1;
			if (calls === 2) throw new TransportError({ kind: "offline" });
			return pull(cursor, 2);
		};
		expect(await engine.sync("launch")).toBe("offline");
		// Nothing partial was published to SQLite.
		expect(await store.getMeta("cursor")).toBeNull();
		expect((await store.readMirror()).completions).toEqual([]);

		await engine.sync("manual");
		// Retries cleanly from null and commits all pages atomically at the end.
		expect(calls).toBe(5);
		expect(server.calls.pull).toEqual([null, null, "1.2", "1.4"]);
		expect(await store.getMeta("cursor")).toBe("1.6");
		const { completions } = await store.readMirror();
		expect(completions).toHaveLength(5);
		expect(PULL_PAGE_SIZE).toBeGreaterThan(2);
	});

	it("resends a push whose response was lost without duplicating it", async () => {
		const server = createFakeServer(NOW);
		const habitId = serverHabit(server);
		const { engine, repository, store } = await setup({ server });
		await engine.sync("launch");
		await repository.setCompletion(habitId, TODAY, true);
		server.dropNextPushResponse();
		expect(await engine.sync("manual")).toBe("offline");
		expect(engine.getStatus().pending).toBe(1);

		await engine.sync("manual");
		const sent = server.calls.push.flat().map((m) => m.mutation_id);
		expect(sent).toHaveLength(2);
		expect(new Set(sent).size).toBe(1); // same mutation_id, answered duplicate
		expect(await store.readOutbox()).toEqual([]);
		expect(server.state.completions.size).toBe(1);
	});

	it("reconciles a local completion id with the server's canonical id", async () => {
		const server = createFakeServer(NOW);
		const habitId = serverHabit(server);
		const { engine, repository, store } = await setup({ server });
		await engine.sync("launch");
		// Offline on this device; another device marks the same day first.
		engine.setOnline(false);
		await repository.setCompletion(habitId, TODAY, true);
		await repository.setCompletion(habitId, TODAY, false);
		const local = (await store.readOutbox()).map((e) => e.mutation);
		const localId = (local[0] as Extract<Mutation, { type: "completion.set" }>)
			.id;
		const other = server.write({
			mutation_id: uuidV7(NOW, randomBytes()),
			created_at: NOW,
			type: "completion.set",
			id: uuidV7(NOW, randomBytes()),
			habit_id: habitId,
			date: TODAY,
			completed: true,
		});
		expect(other.canonical_id).not.toBe(localId);

		engine.setOnline(true);
		await engine.sync("manual");
		const { completions } = await store.readMirror();
		expect(completions.map((c) => c.id)).toEqual([other.canonical_id]);
		expect(completions[0]?.deleted_at).not.toBeNull(); // our uncheck came last
		expect(await store.readOutbox()).toEqual([]);
	});

	it("moves a permanent rejection to the failures without blocking the rest", async () => {
		const server = createFakeServer(NOW);
		const habitId = serverHabit(server);
		const { engine, repository, store, setNow } = await setup({ server });
		await engine.sync("launch");
		// Marked "today" offline, synced 31 days later: out of the window.
		engine.setOnline(false);
		await repository.setCompletion(habitId, TODAY, true);
		setNow(NOW + 31 * DAY_MS);
		await repository.setCompletion(habitId, "2026-11-09", true);
		engine.setOnline(true);
		await engine.sync("manual");

		expect(engine.getStatus()).toMatchObject({ pending: 0, failed: 1 });
		const [failed] = (await store.readOutbox()).filter(
			(e) => e.state === "failed"
		);
		expect(failed?.lastError?.code).toBe("date_out_of_range");
		expect(serverCompletion(server, habitId, "2026-11-09")).toBeDefined();
		// The rejected change no longer shows; the data is kept until discarded.
		expect((await repository.getDay(TODAY)).completed_habit_ids).toEqual([]);

		await engine.discard([failed!.mutation.mutation_id]);
		expect(engine.getStatus().failed).toBe(0);
	});

	it("syncs a past day edited up to 30 days back, refuses older ones, loses nothing", async () => {
		const server = createFakeServer(NOW);
		const habitId = serverHabit(server);
		const { engine, repository, store, setNow } = await setup({ server });
		await engine.sync("launch");
		engine.setOnline(false);
		// Past days edited offline today: 30 days back (the limit) and 25.
		await repository.setCompletion(habitId, "2026-09-09", true);
		await repository.setCompletion(habitId, "2026-09-14", true);
		// Older than the window: refused before it reaches the outbox.
		await expect(
			repository.setCompletion(habitId, "2026-09-08", true)
		).rejects.toMatchObject({ kind: "out_of_range" });
		// The phone stays offline 5 more days: 09/09 is now 35 days back.
		setNow(NOW + 5 * DAY_MS);
		engine.setOnline(true);
		await engine.sync("manual");

		expect(serverCompletion(server, habitId, "2026-09-14")).toBeDefined();
		expect(serverCompletion(server, habitId, "2026-09-09")).toBeUndefined();
		const outbox = await store.readOutbox();
		const failed = outbox.filter((e) => e.state === "failed");
		expect(failed.map((e) => [e.mutation.type, e.lastError?.code])).toEqual([
			["completion.set", "date_out_of_range"],
		]);
		// Kept for "Tentar de novo"/"Descartar", no longer shown on the day.
		expect(failed[0]?.mutation).toMatchObject({ date: "2026-09-09" });
		expect((await repository.getDay("2026-09-09")).completed_habit_ids).toEqual(
			[]
		);
		expect((await repository.getDay("2026-09-14")).completed_habit_ids).toEqual(
			[habitId]
		);
		expect(engine.getStatus()).toMatchObject({ pending: 0, failed: 1 });
	});

	it("ties the changes of a habit whose creation failed to that failure", async () => {
		const { engine, repository, store, server, setNow } = await setup();
		await engine.sync("launch");
		engine.setOnline(false);
		const habit = await repository.createHabit({
			name: "Correr",
			schedule: EVERY_DAY,
			start_date: TODAY,
		});
		await repository.setCompletion(habit.id, TODAY, true);
		// Synced 31 days later: start_date is now too old for the server.
		setNow(NOW + 31 * DAY_MS);
		engine.setOnline(true);
		await engine.sync("manual");

		const outbox = await store.readOutbox();
		expect(outbox.map((e) => [e.mutation.type, e.lastError?.code])).toEqual([
			["habit.create", "date_out_of_range"],
			["completion.set", DEPENDENCY_FAILED_CODE],
		]);
		// The failures list groups them: one retry or discard for both.
		const create = outbox[0]!.mutation.mutation_id;
		expect(outbox[1]?.lastError?.details).toEqual({ mutation_id: create });
		expect(server.calls.push).toHaveLength(1);
	});

	it("does not send changes of a habit whose creation already failed", async () => {
		const { engine, repository, store, server } = await setup();
		await engine.sync("launch");
		engine.setOnline(false);
		const habit = await repository.createHabit({
			name: "Correr",
			schedule: EVERY_DAY,
			start_date: TODAY,
		});
		await repository.setCompletion(habit.id, TODAY, true);
		const [create] = await store.readOutbox();
		await store.failEntries([
			{
				mutationId: create!.mutation.mutation_id,
				error: { code: "conflict", message: "Habit id already in use" },
			},
		]);
		engine.setOnline(true);
		await engine.sync("manual");
		const outbox = await store.readOutbox();
		expect(outbox.map((e) => e.lastError?.code)).toEqual([
			"conflict",
			DEPENDENCY_FAILED_CODE,
		]);
		expect(server.calls.push).toEqual([]);
	});

	it("isolates a mutation when the whole batch is refused", async () => {
		const server = createFakeServer(NOW);
		const habitId = serverHabit(server);
		const { engine, repository } = await setup({ server });
		await engine.sync("launch");
		await repository.setCompletion(habitId, TODAY, true);
		await repository.setCompletion(habitId, "2026-10-08", true);
		const refused = {
			kind: "rejected" as const,
			status: 413,
			error: { code: "validation_error", message: "Too large" },
		};
		server.failNext("push", refused); // the batch of 2
		server.failNext("push", refused); // the first alone
		await engine.sync("manual");
		expect(server.calls.push.map((batch) => batch.length)).toEqual([2, 1, 1]);
		expect(engine.getStatus()).toMatchObject({ failed: 1, pending: 0 });
		expect(serverCompletion(server, habitId, "2026-10-08")).toBeDefined();
	});

	it("starts over when the server asks for a reset, keeping pending changes", async () => {
		const server = createFakeServer(NOW);
		const habitId = serverHabit(server);
		const { engine, repository, store } = await setup({ server });
		await engine.sync("launch");
		engine.setOnline(false);
		await repository.setCompletion(habitId, TODAY, true);
		engine.setOnline(true);
		server.resetNextPull();
		await engine.sync("manual");
		expect(server.calls.pull).toEqual([null, "1.1", null, "1.2"]);
		const { completions } = await store.readMirror();
		expect(completions.map((c) => c.habit_id)).toEqual([habitId]);
	});

	it("signs out on 401 and keeps the outbox", async () => {
		const server = createFakeServer(NOW);
		const habitId = serverHabit(server);
		const { engine, repository, events } = await setup({ server });
		await engine.sync("launch");
		await repository.setCompletion(habitId, TODAY, true);
		server.failNext("push", { kind: "unauthorized" });
		expect(await engine.sync("manual")).toBe("failed");
		expect(events.unauthorized).toBe(1);
		expect(engine.getStatus()).toMatchObject({
			error: "unauthorized",
			pending: 1,
		});
	});

	it("never mixes users: another user signing in wipes the device", async () => {
		const server = createFakeServer(NOW);
		const habitId = serverHabit(server);
		const { engine, repository, store } = await setup({ server });
		await engine.sync("launch");
		await repository.setCompletion(habitId, TODAY, true);
		expect(await store.ensureUser("user-1")).toBe(false);
		expect(await store.ensureUser("user-2")).toBe(true);
		expect(await store.readOutbox()).toEqual([]);
		expect((await store.readMirror()).habits).toEqual([]);
		expect(await store.getMeta("initial_sync_done")).toBeNull();
	});

	it("shows a habit created offline at once and its completion with it", async () => {
		const { engine, repository, server } = await setup();
		await engine.sync("launch");
		engine.setOnline(false);
		const habit = await repository.createHabit({
			name: "Meditar",
			schedule: EVERY_DAY,
			start_date: TODAY,
		});
		await repository.setCompletion(habit.id, TODAY, true);
		const day = await repository.getDay(TODAY);
		expect(day.completed_habit_ids).toEqual([habit.id]);

		engine.setOnline(true);
		await engine.sync("manual");
		expect(server.state.habits.get(habit.id)?.name).toBe("Meditar");
		expect(
			server.state.completions.get(completionKey(habit.id, TODAY))
		).toBeDefined();
	});

	it("reports the device clock offset from the server", async () => {
		const { engine, server } = await setup();
		server.skewMs = 3 * 60 * 60_000;
		await engine.sync("launch");
		expect(engine.getStatus().clockSkewMs).toBe(3 * 60 * 60_000);
	});
});

describe("deleting habits (2.11.0)", () => {
	async function archivedOnServer(server: FakeServer, name = "Ler") {
		const habitId = serverHabit(server, name);
		server.write({
			mutation_id: uuidV7(NOW, randomBytes()),
			created_at: NOW,
			type: "habit.update",
			habit_id: habitId,
			changes: { archived: true },
		});
		return habitId;
	}

	it("deletes offline at once, everywhere, and syncs the tombstone", async () => {
		const server = createFakeServer(NOW);
		const live = serverHabit(server, "Correr");
		const habitId = await archivedOnServer(server);
		server.write({
			mutation_id: uuidV7(NOW, randomBytes()),
			created_at: NOW,
			type: "completion.set",
			id: uuidV7(NOW, randomBytes()),
			habit_id: habitId,
			date: "2026-10-05",
			completed: true,
		});
		const { engine, repository, store } = await setup({ server });
		await engine.sync("launch");
		const before = await repository.getYearSummary(2026);

		engine.setOnline(false);
		await repository.deleteHabit(habitId);

		expect((await repository.listHabits()).map((h) => h.id)).toEqual([live]);
		const oct5 = await repository.getDay("2026-10-05");
		expect(oct5.possible_habits.map((h) => h.id)).toEqual([live]);
		expect(oct5.completed_habit_ids).toEqual([]);
		expect(await repository.getYearSummary(2026)).not.toEqual(before);
		expect((await store.readOutbox()).map((e) => e.mutation.type)).toEqual([
			"habit.delete",
		]);

		engine.setOnline(true);
		await engine.sync("manual");
		expect(server.state.habits.get(habitId)?.deleted_at).toBe(NOW);
		expect(engine.getStatus()).toMatchObject({ pending: 0, failed: 0 });
		expect((await repository.listHabits()).map((h) => h.id)).toEqual([live]);
	});

	it("delete then Desfazer before syncing leaves the server as it was", async () => {
		const server = createFakeServer(NOW);
		const habitId = await archivedOnServer(server);
		const { engine, repository } = await setup({ server });
		await engine.sync("launch");
		const before = await repository.getYearSummary(2026);
		const original = server.state.habits.get(habitId);

		engine.setOnline(false);
		await repository.deleteHabit(habitId);
		await repository.restoreHabit(habitId);
		expect((await repository.listHabits()).map((h) => h.id)).toEqual([habitId]);

		engine.setOnline(true);
		await engine.sync("manual");
		expect(server.state.habits.get(habitId)).toMatchObject({
			...original,
			deleted_at: null,
			updated_at: NOW,
		});
		expect(await repository.getYearSummary(2026)).toEqual(before);
	});

	it("refuses to delete a habit that is not archived, writing nothing", async () => {
		const server = createFakeServer(NOW);
		const habitId = serverHabit(server);
		const { engine, repository, store } = await setup({ server });
		await engine.sync("launch");

		await expect(repository.deleteHabit(habitId)).rejects.toMatchObject({
			kind: "conflict",
		});
		await expect(
			repository.deleteHabit(uuidV7(NOW, randomBytes()))
		).rejects.toMatchObject({
			kind: "not_found",
		});
		expect(await store.readOutbox()).toEqual([]);
	});

	it("brings the habit back when the server refuses the delete (unarchived elsewhere)", async () => {
		const server = createFakeServer(NOW);
		const habitId = await archivedOnServer(server);
		const { engine, repository, store } = await setup({ server });
		await engine.sync("launch");

		engine.setOnline(false);
		await repository.deleteHabit(habitId);
		// Meanwhile, the web unarchives it.
		server.write({
			mutation_id: uuidV7(NOW, randomBytes()),
			created_at: NOW,
			type: "habit.update",
			habit_id: habitId,
			changes: { archived: false },
		});
		engine.setOnline(true);
		await engine.sync("manual");

		expect(engine.getStatus()).toMatchObject({ pending: 0, failed: 1 });
		const [failed] = await store.readOutbox();
		expect(failed?.lastError?.code).toBe("conflict");
		expect((await repository.listHabits()).map((h) => h.id)).toEqual([habitId]);
	});

	it("goes to the failures, without blocking the rest, against an API that does not know it", async () => {
		const server = createFakeServer(NOW);
		const habitId = await archivedOnServer(server);
		const live = serverHabit(server, "Correr");
		// An API older than 2.11.0 rejects an unknown mutation type alone.
		const push = server.push.bind(server);
		server.push = async (mutations) => {
			const known = mutations.filter((m) => m.type !== "habit.delete");
			const applied = await push(known);
			return mutations.map(
				(m) =>
					applied.find((r) => r.mutation_id === m.mutation_id) ?? {
						mutation_id: m.mutation_id,
						status: "rejected" as const,
						error: { code: "validation_error", message: "Invalid mutation" },
					}
			);
		};
		const { engine, repository, store } = await setup({ server });
		await engine.sync("launch");

		await repository.deleteHabit(habitId);
		await repository.setCompletion(live, TODAY, true);
		await engine.sync("manual");

		expect(engine.getStatus()).toMatchObject({ pending: 0, failed: 1 });
		expect(serverCompletion(server, live, TODAY)?.deleted_at).toBeNull();
		const failed = (await store.readOutbox()).filter(
			(e) => e.state === "failed"
		);
		expect(failed.map((e) => e.mutation.type)).toEqual(["habit.delete"]);
		expect((await repository.listHabits()).map((h) => h.id)).toContain(habitId);
	});

	it("hides a habit deleted on another device after a pull", async () => {
		const server = createFakeServer(NOW);
		const habitId = await archivedOnServer(server);
		const { engine, repository } = await setup({ server });
		await engine.sync("launch");
		expect(await repository.listHabits()).toHaveLength(1);

		server.write({
			mutation_id: uuidV7(NOW, randomBytes()),
			created_at: NOW,
			type: "habit.delete",
			habit_id: habitId,
		});
		await engine.sync("manual");

		expect(await repository.listHabits()).toEqual([]);
	});
});

describe("postponing an occurrence (2.16.0)", () => {
	/** "Pagar conta", on day 9 of every month, created by another device. */
	function monthlyOnServer(server: FakeServer): string {
		const id = uuidV7(NOW, randomBytes());
		server.write({
			mutation_id: uuidV7(NOW, randomBytes()),
			created_at: NOW,
			type: "habit.create",
			id,
			name: "Pagar conta",
			schedule: { type: "monthly_days", days: [9] },
			start_date: "2026-10-01",
		});
		return id;
	}
	const request = (id: string, to: string, sequence = 1, from = TODAY) => ({
		id,
		original_date: TODAY,
		from_date: from,
		to_date: to,
		sequence,
	});

	it.each([
		{ type: "yearly" as const, month: 10, day: 9 },
		{ type: "weekdays" as const, days: [5] },
		{ type: "interval" as const, anchor_date: TODAY, every: 3 },
	])("postpones and restores a $type occurrence offline", async (schedule) => {
		const { engine, repository, newId, store } = await setup();
		await engine.sync("launch");
		engine.setOnline(false);
		const habit = await repository.createHabit({
			name: "Treinar",
			schedule,
			start_date: TODAY,
		});
		const id = newId();
		const next = "2026-10-10";
		await repository.rescheduleHabit(habit.id, request(id, next));
		expect((await repository.getDay(TODAY)).possible_habits).toHaveLength(0);
		expect((await repository.getDay(next)).possible_habits).toHaveLength(1);
		await repository.undoReschedule(habit.id, id);
		expect((await repository.getDay(TODAY)).possible_habits).toHaveLength(1);
		expect((await repository.getDay(next)).possible_habits).toHaveLength(0);
		engine.setOnline(true);
		await engine.sync("manual");
		expect(await store.readOutbox()).toEqual([]);
		expect((await repository.getDay(TODAY)).possible_habits).toHaveLength(1);
	});
	it("retries a lost overdue response after midnight and keeps a concurrent rename", async () => {
		const { server, repository, store, engine, newId, setNow } = await setup();
		const habitId = monthlyOnServer(server);
		await engine.sync("launch");
		engine.setOnline(false);
		setNow(NOW + DAY_MS);
		const id = newId();
		await repository.rescheduleHabit(habitId, request(id, "2026-10-16"));
		server.write({
			type: "habit.update",
			habit_id: habitId,
			mutation_id: newId(),
			created_at: NOW + DAY_MS,
			changes: { name: "Luz" },
		});
		setNow(NOW + 2 * DAY_MS);
		server.dropNextPushResponse();
		expect(await store.readOutbox()).toHaveLength(1);
		// Reconnection starts the first push, manual sync queues the retry.
		engine.setOnline(true);
		expect(await engine.sync("manual")).toBe("synced");
		const sends = server.calls.push
			.flat()
			.filter((m) => m.type === "reschedule.create");
		expect(sends).toHaveLength(2);
		expect(sends[1]?.mutation_id).toBe(sends[0]?.mutation_id);
		expect(server.state.reschedules.size).toBe(1);
		expect(await store.readOutbox()).toEqual([]);
		expect(
			(await repository.getDay("2026-10-16")).possible_habits.map((h) => h.name)
		).toEqual(["Luz"]);
		await repository.undoReschedule(habitId, id);
		await engine.sync("manual");
		expect((await repository.getDay("2026-10-11")).overdue?.[0]?.since).toBe(
			TODAY
		);
		expect(server.state.reschedules.get(id)?.deleted_at).not.toBeNull();
	});
	it("postpones offline at once, and syncs the next day judged by the day it was made", async () => {
		const server = createFakeServer(NOW);
		const habitId = monthlyOnServer(server);
		const { engine, repository, store, newId, setNow } = await setup({
			server,
		});
		await engine.sync("launch");

		engine.setOnline(false);
		await repository.rescheduleHabit(habitId, request(newId(), "2026-10-16"));
		expect((await repository.getDay(TODAY)).possible_habits).toEqual([]);
		const moved = await repository.getDay("2026-10-16");
		expect(moved.possible_habits.map((h) => h.id)).toEqual([habitId]);
		expect(moved.moved_in).toEqual([
			{ habit_id: habitId, original_date: TODAY, count: 1 },
		]);
		const [entry] = await store.readOutbox();
		expect(entry?.mutation).toMatchObject({
			type: "reschedule.create",
			action_date: TODAY,
		});

		// Back online on the next day: E (today) already went by, but the
		// rule runs with the action's date.
		setNow(NOW + DAY_MS);
		engine.setOnline(true);
		await engine.sync("manual");
		expect(engine.getStatus()).toMatchObject({ pending: 0, failed: 0 });
		expect([...server.state.reschedules.values()]).toEqual([
			expect.objectContaining({ habit_id: habitId, to_date: "2026-10-16" }),
		]);
		expect((await repository.getReschedules()).reschedules).toHaveLength(1);
	});

	it("checks the limit locally, with core's reason", async () => {
		const server = createFakeServer(NOW);
		const habitId = monthlyOnServer(server);
		const { engine, repository, newId } = await setup({ server });
		await engine.sync("launch");
		await repository.rescheduleHabit(habitId, request(newId(), "2026-10-10"));
		await repository.rescheduleHabit(
			habitId,
			request(newId(), "2026-10-11", 2, "2026-10-10")
		);
		await expect(
			repository.rescheduleHabit(
				habitId,
				request(newId(), "2026-10-12", 3, "2026-10-11")
			)
		).rejects.toMatchObject({
			kind: "conflict",
			message: "Limite de 2 adiamentos atingido",
		});
		await expect(
			repository.rescheduleHabit(habitId, request(newId(), "2026-11-09"))
		).rejects.toMatchObject({ kind: "conflict" });
	});

	it("two devices: the second postponement fails for good and the screen goes back to the server", async () => {
		const server = createFakeServer(NOW);
		const habitId = monthlyOnServer(server);
		const { engine, repository, newId } = await setup({ server });
		await engine.sync("launch");

		engine.setOnline(false);
		await repository.rescheduleHabit(habitId, request(newId(), "2026-10-20"));
		// Meanwhile the other phone postponed the same occurrence.
		server.write({
			mutation_id: uuidV7(NOW, randomBytes()),
			created_at: NOW,
			type: "reschedule.create",
			habit_id: habitId,
			...request(uuidV7(NOW, randomBytes()), "2026-10-14"),
			action_date: TODAY,
		});

		engine.setOnline(true);
		await engine.sync("manual");
		expect(engine.getStatus()).toMatchObject({ pending: 0, failed: 1 });
		// The failed one is no longer replayed: the server's date shows.
		expect(
			(await repository.getDay("2026-10-14")).possible_habits.map((h) => h.id)
		).toEqual([habitId]);
		expect((await repository.getDay("2026-10-20")).possible_habits).toEqual([]);
	});

	it("undo before syncing leaves the server untouched", async () => {
		const server = createFakeServer(NOW);
		const habitId = monthlyOnServer(server);
		const { engine, repository, newId } = await setup({ server });
		await engine.sync("launch");
		engine.setOnline(false);
		const id = newId();
		await repository.rescheduleHabit(habitId, request(id, "2026-10-16"));
		await repository.undoReschedule(habitId, id);
		expect(
			(await repository.getDay(TODAY)).possible_habits.map((h) => h.id)
		).toEqual([habitId]);
		engine.setOnline(true);
		await engine.sync("manual");
		expect(server.state.reschedules.get(id)?.deleted_at).toBe(NOW);
		expect(
			(await repository.getDay(TODAY)).possible_habits.map((h) => h.id)
		).toEqual([habitId]);
	});

	it("pulls everything once more when the mirror predates postponements", async () => {
		const server = createFakeServer(NOW);
		const habitId = monthlyOnServer(server);
		const store = createLocalStore(async () => openNodeDatabase());
		const first = await setup({ server, store });
		await first.engine.sync("launch");
		// A mirror pulled by 2.15.0: no `mirror_version`, and a postponement
		// the web wrote before this build is behind the cursor.
		await store.setMeta("mirror_version", null);
		server.write({
			mutation_id: uuidV7(NOW, randomBytes()),
			created_at: NOW,
			type: "reschedule.create",
			habit_id: habitId,
			...request(uuidV7(NOW, randomBytes()), "2026-10-14"),
			action_date: TODAY,
		});
		await first.engine.sync("manual");
		expect(server.calls.pull.at(-1)).toBeNull();
		expect((await store.getMeta("mirror_version")) ?? "").toBe("5");
		expect(
			(await first.repository.getDay("2026-10-14")).possible_habits.map(
				(h) => h.id
			)
		).toEqual([habitId]);
	});
});

describe("desktop organization and Phase 3 sync", () => {
	it("operates cleanly in legacy mode when pull omits new optional fields", async () => {
		const server = createFakeServer(NOW);
		server.legacyMode = true;
		const habitId = serverHabit(server, "Ler");
		const { engine, repository, store } = await setup({ server });

		expect(await engine.sync("launch")).toBe("synced");
		expect(server.calls.organization).toBe(0);
		expect((await repository.listHabits()).map((h) => h.id)).toEqual([habitId]);
		expect(await store.getRecurringOverdueFrom()).toBeNull();
	});

	it("detects organization and recurring_overdue_from changes even when cursor is unchanged", async () => {
		const server = createFakeServer(NOW);
		const habitId = serverHabit(server, "Comprar café");
		const { engine, store, events } = await setup({ server });

		await engine.sync("launch");
		expect(server.calls.organization).toBe(1);
		const changedBefore = events.changed;

		// Another sync with no changes does not re-fetch org or fire onDataChanged.
		await engine.sync("manual");
		expect(server.calls.organization).toBe(1);
		expect(events.changed).toBe(changedBefore);

		// Another device updates organization without touching facts (cursor unchanged).
		server.organization = {
			version: 1,
			classifications: { [habitId]: "task" },
			merges: [],
		};
		await engine.sync("manual");
		expect(server.calls.organization).toBe(2);
		expect(events.changed).toBe(changedBefore + 1);
		expect(await store.getDesktopOrganization()).toEqual(server.organization);

		// Rollout date changes on server without fact changes.
		server.recurringOverdueFrom = "2026-10-01";
		await engine.sync("manual");
		expect(events.changed).toBe(changedBefore + 2);
		expect(await store.getRecurringOverdueFrom()).toBe("2026-10-01");
	});

	it("marks changed = true when a pull contains only reschedules", async () => {
		const server = createFakeServer(NOW);
		const habitId = uuidV7(NOW, randomBytes());
		server.write({
			mutation_id: uuidV7(NOW, randomBytes()),
			created_at: NOW,
			type: "habit.create",
			id: habitId,
			name: "Pagar conta",
			schedule: { type: "monthly_days", days: [9] },
			start_date: "2026-10-01",
		});
		const { engine, events } = await setup({ server });
		await engine.sync("launch");
		const changedBefore = events.changed;

		server.write({
			mutation_id: uuidV7(NOW, randomBytes()),
			created_at: NOW,
			type: "reschedule.create",
			habit_id: habitId,
			id: uuidV7(NOW, randomBytes()),
			original_date: TODAY,
			from_date: TODAY,
			to_date: "2026-10-12",
			sequence: 1,
			action_date: TODAY,
		});
		await engine.sync("manual");
		expect(events.changed).toBe(changedBefore + 1);
	});

	it("retries pull loop when organization_version changes mid-pagination or fetchedOrg is newer", async () => {
		const server = createFakeServer(NOW);
		const habitId = serverHabit(server, "Ler");
		server.write({
			mutation_id: uuidV7(NOW, randomBytes()),
			created_at: NOW,
			type: "completion.set",
			id: uuidV7(NOW, randomBytes()),
			habit_id: habitId,
			date: TODAY,
			completed: true,
		});
		const { engine, store } = await setup({ server });

		const realPull = server.pull.bind(server);
		let pullCalls = 0;
		server.pull = async (cursor) => {
			pullCalls += 1;
			const page = await realPull(cursor, 1);
			// Attempt 1 (calls 1 & 2): org version bumps between page 1 and page 2.
			if (pullCalls === 1) return { ...page, organization_version: 0 };
			if (pullCalls === 2) return { ...page, organization_version: 1 };
			return { ...page, organization_version: 1 };
		};
		server.organization = {
			version: 1,
			classifications: { [habitId]: "task" },
			merges: [],
		};

		expect(await engine.sync("launch")).toBe("synced");
		// Attempt 1 saw mismatch (0 -> 1); Attempt 2 succeeded cleanly with version 1.
		expect(pullCalls).toBe(4);
		expect((await store.getDesktopOrganization()).version).toBe(1);
	});

	it("retries when fetchedOrg.version > lastPage.organization_version and aborts after 3 inconsistent attempts", async () => {
		const server = createFakeServer(NOW);
		const habitId = serverHabit(server, "Ler");
		const { engine, store } = await setup({ server });

		// First: fetchedOrg.version (2) > page.organization_version (1) on attempt 0,
		// then converges on attempt 1.
		const realPull = server.pull.bind(server);
		let attempt = 0;
		server.pull = async (cursor, limit) => {
			attempt += 1;
			const page = await realPull(cursor, limit);
			return {
				...page,
				organization_version: attempt === 1 ? 1 : 2,
			};
		};
		server.organization = {
			version: 2,
			classifications: { [habitId]: "task" },
			merges: [],
		};
		expect(await engine.sync("launch")).toBe("synced");
		expect(attempt).toBe(2);
		expect((await store.getDesktopOrganization()).version).toBe(2);

		// Now simulate 3 consecutive mismatches (pull says v3, org endpoint already at v4):
		// must abort without publishing.
		server.pull = async (cursor, limit) => {
			const page = await realPull(cursor, limit);
			return { ...page, organization_version: 3 };
		};
		server.organization = {
			version: 4,
			classifications: { [habitId]: "routine" },
			merges: [],
		};
		expect(await engine.sync("manual")).toBe("failed");
		expect((await store.getDesktopOrganization()).version).toBe(2);
	});

	it("handles offline completion on merged source -> server rejects -> apply_to_primary resolution", async () => {
		const server = createFakeServer(NOW);
		const primaryId = uuidV7(NOW, randomBytes());
		const sourceId = uuidV7(NOW, randomBytes());
		server.write({
			mutation_id: uuidV7(NOW, randomBytes()),
			created_at: NOW,
			type: "habit.create",
			id: primaryId,
			name: "Dentista",
			schedule: { type: "once", date: TODAY },
			start_date: "2026-10-01",
		});
		server.write({
			mutation_id: uuidV7(NOW, randomBytes()),
			created_at: NOW,
			type: "habit.create",
			id: sourceId,
			name: "Dentista (antigo)",
			schedule: { type: "once", date: "2026-10-05" },
			start_date: "2026-10-01",
		});
		const { engine, repository, store, newId } = await setup({ server });
		await engine.sync("launch");

		// Device goes offline and marks source task done on TODAY (2026-10-09)
		// and also marks primary on a historical date (2026-10-06) before merge happens on server.
		engine.setOnline(false);
		await repository.setCompletion(sourceId, TODAY, true);
		await repository.setCompletion(primaryId, "2026-10-06", true);

		// Meanwhile desktop merges source into primary with effectiveDate 2026-10-08.
		server.organization = {
			version: 1,
			classifications: {},
			merges: [
				{
					id: uuidV7(NOW, randomBytes()),
					primaryId,
					sourceIds: [sourceId],
					effectiveDate: "2026-10-08",
					startDate: "2026-10-05",
				},
			],
		};

		engine.setOnline(true);
		await engine.sync("manual");
		expect(engine.getStatus()).toMatchObject({ pending: 0, failed: 2 });

		const entries = await store.readOutbox();
		const allHabits = await repository.listAllHabits();
		const failures = describeFailures(entries, habitNames(allHabits, entries));
		expect(failures).toHaveLength(2);
		expect(failures[0]?.resolution).toEqual({
			kind: "apply_to_primary",
			primaryId,
			primaryName: "Dentista",
			date: TODAY,
			completed: true,
		});
		expect(failures[1]?.resolution).toEqual({ kind: "discard_only" });

		// User discards the historical failure and applies the source completion to primary.
		await engine.discard([failures[1]!.mutationId]);
		const res = failures[0]!.resolution as Extract<
			NonNullable<(typeof failures)[number]["resolution"]>,
			{ kind: "apply_to_primary" }
		>;
		await engine.resolveMergedCompletion(failures[0]!.mutationId, {
			mutation_id: newId(),
			created_at: NOW,
			type: "completion.set",
			id: newId(),
			habit_id: res.primaryId,
			date: res.date,
			completed: res.completed,
		});
		// Wait for the triggered manual sync to settle.
		await engine.sync("manual");
		expect(engine.getStatus()).toMatchObject({ pending: 0, failed: 0 });
		expect(serverCompletion(server, primaryId, TODAY)?.deleted_at).toBeNull();
	});

	it("preserves metadata, facts, and pending outbox across feature-flag and API-rollback reversals", async () => {
		const oct1 = Date.parse("2026-10-01T15:00:00Z");
		const server = createFakeServer(oct1);
		server.recurringOverdueFrom = "2026-10-01";
		const primaryId = uuidV7(oct1, randomBytes());
		const sourceId = uuidV7(oct1, randomBytes());
		const weeklyId = uuidV7(oct1, randomBytes());
		const items = [
			{
				id: primaryId,
				name: "Conta",
				schedule: { type: "once" as const, date: TODAY },
			},
			{
				id: sourceId,
				name: "Conta antiga",
				schedule: { type: "once" as const, date: "2026-10-05" },
			},
			{
				id: weeklyId,
				name: "Semanal",
				schedule: { type: "weekdays" as const, days: [2] },
			}, // Tue 2026-10-06
		];
		for (const { id, name, schedule } of items) {
			server.write({
				mutation_id: uuidV7(oct1, randomBytes()),
				created_at: oct1,
				type: "habit.create",
				id,
				name,
				schedule,
				start_date: "2026-10-01",
			});
		}
		server.setNow(NOW);
		server.organization = {
			version: 1,
			classifications: { [weeklyId]: "routine" },
			merges: [
				{
					id: uuidV7(NOW, randomBytes()),
					primaryId,
					sourceIds: [sourceId],
					effectiveDate: "2026-10-08",
					startDate: "2026-10-05",
				},
			],
		};

		const store = createLocalStore(async () => openNodeDatabase());
		const { engine, repository } = await setup({ server, store });
		await engine.sync("launch");
		expect(await store.getRecurringOverdueFrom()).toBe("2026-10-01");
		expect(
			(await repository.getDay(TODAY)).overdue?.map((i) => i.habit.id)
		).toContain(weeklyId);

		// Queue an offline mark while feature is active.
		engine.setOnline(false);
		await repository.setCompletion(primaryId, TODAY, true);

		// Reversal A: recurring_overdue_from disabled (null) on server; sync pushes outbox without loss.
		server.recurringOverdueFrom = null;
		engine.setOnline(true);
		expect(await engine.sync("manual")).toBe("synced");
		expect(engine.getStatus()).toMatchObject({ pending: 0, failed: 0 });
		expect(await store.getRecurringOverdueFrom()).toBeNull();
		expect(
			(await repository.getDay(TODAY)).overdue?.map((i) => i.habit.id) ?? []
		).not.toContain(weeklyId);
		expect(serverCompletion(server, primaryId, TODAY)?.deleted_at).toBeNull();
		expect((await store.getDesktopOrganization()).merges).toHaveLength(1);

		// Reversal B: older API rollback omitting snapshot metadata; pending outbox still syncs & local org/facts stay intact.
		const realPull = server.pull.bind(server);
		server.pull = async (cursor, limit) => {
			const page = await realPull(cursor, limit);
			const {
				organization_version: _o,
				recurring_overdue_from: _r,
				facts_seq: _f,
				...legacy
			} = page;
			return legacy;
		};
		engine.setOnline(false);
		await repository.setCompletion(weeklyId, TODAY, true);
		engine.setOnline(true);
		expect(await engine.sync("manual")).toBe("synced");
		expect(engine.getStatus()).toMatchObject({ pending: 0, failed: 0 });
		expect(serverCompletion(server, weeklyId, TODAY)?.deleted_at).toBeNull();
		expect((await store.getDesktopOrganization()).version).toBe(1);
		expect((await repository.listHabits()).map((h) => h.id)).not.toContain(
			sourceId
		);

		// Re-enable new API: resumes cleanly without duplicate completions.
		server.pull = realPull;
		server.recurringOverdueFrom = "2026-10-01";
		expect(await engine.sync("manual")).toBe("synced");
		expect(await store.getRecurringOverdueFrom()).toBe("2026-10-01");
		expect(await repository.getYearSummary(2026)).toContainEqual({
			date: TODAY,
			possible: 2,
			completed: 2,
		});
	});
});
