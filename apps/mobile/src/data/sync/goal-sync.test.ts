import { InsightFacts } from "@habits/contracts";
import {
	annualPeriods,
	insightDetail,
	insightMetrics,
	weeklyReview,
} from "@habits/core";
import { compareSnapshot } from "../../features/heatmap/compare-snapshot.ts";
import { describe, it, expect } from "vitest";
import type {
	GoalMutation,
	GoalProgressEntry,
	GoalPullResponse,
	GoalSetMutation,
	WeeklyProgressEntry,
} from "@habits/contracts";
import { createWeeklyRoutine, weeklyView } from "@habits/core";
import { localWeekly } from "../local/weekly-projection.ts";
import { createApiClient } from "@habits/api-client";
import { createLocalStore } from "../local/store.ts";
import { openNodeDatabase } from "../local/testing/node-sql.ts";
import { createFakeServer } from "../local/testing/fake-server.ts";
import { createLocalRepository } from "../local/local-repository.ts";
import { localGoals, readDayGoals } from "../local/goal-projection.ts";
import { goalReviews, resolveGoalReview } from "./goal-review.ts";
import { goalAction, goalStatus, goalValue } from "./goal-label.ts";
import { createSyncEngine } from "./engine.ts";
import { createSyncTransport, TransportError } from "./transport.ts";

const date = "2026-12-14",
	now = Date.parse(date + "T15:00:00Z"),
	user = "alice";
const newId = () => crypto.randomUUID();
const habit_id = newId();
const version = {
	id: newId(),
	effective_date: date,
	goal: { type: "duration", step: 15, target: 60 },
} as const;
const fields = {
	habit_id,
	created_at: now,
	goal_version_id: version.id,
	date,
	origin_date: date,
};
const set: GoalSetMutation = {
	type: "goal.set",
	habit_id,
	created_at: now,
	mutation_id: newId(),
	version,
	expected_version_id: null,
};
const add = (amount: number) =>
	({ ...fields, type: "progress.add", mutation_id: newId(), amount }) as const;
const correction = {
	...fields,
	type: "progress.correct",
	mutation_id: newId(),
	expected_total: 45,
	expected_revision: 1,
	total: 30,
} as const;

async function setup() {
	const db = openNodeDatabase();
	const open = () => createLocalStore(async () => db);
	const store = open();
	await store.ensureUser(user);
	const server = createFakeServer(now);
	server.write({
		type: "habit.create",
		mutation_id: newId(),
		id: habit_id,
		created_at: now,
		name: "Estudar",
		schedule: { type: "weekdays", days: [1, 4] },
		start_date: date,
	});
	const accepted: GoalProgressEntry[] = [];
	const calls: GoalMutation[] = [];
	let drop = false,
		diverge = false;
	const pull = server.pull;
	server.pull = async (cursor, limit) => {
		const page = await pull(cursor, limit);
		return { ...page, facts_seq: 1 + accepted.length };
	};
	const page = (): GoalPullResponse => ({
		protocol: 1,
		goal_version: 1,
		states: [{ habit_id, revision: 1 + accepted.length, history: [version] }],
		cursor: "g" + accepted.length,
		has_more: false,
		entries: [...accepted],
		facts_seq: 1 + accepted.length + (diverge ? 1 : 0),
	});
	server.goals = {
		pull: async () => page(),
		push: async (mutation) => {
			calls.push(mutation);
			const duplicate = accepted.some(
				(e) => e.mutation.mutation_id === mutation.mutation_id
			);
			if (mutation.type !== "goal.set" && !duplicate) {
				if (
					mutation.type === "progress.correct" &&
					mutation.expected_revision !== accepted.length
				)
					throw new TransportError({
						kind: "rejected",
						status: 409,
						error: {
							code: "conflict",
							message: "Changed",
							details: { reason: "stale_total" },
						},
					});
				accepted.push({
					mutation,
					delta:
						mutation.type === "progress.add"
							? mutation.amount
							: mutation.type === "progress.correct"
								? mutation.total - mutation.expected_total
								: -15,
				});
			}
			if (drop) {
				drop = false;
				throw new TypeError("network");
			}
			return {
				protocol: 1,
				goal_version: 1,
				status: duplicate ? "duplicate" : "applied",
				mutation_id: mutation.mutation_id,
			};
		},
	};
	const start = (local = store) => {
		const engine = createSyncEngine({
			store: local,
			transport: server,
			now: () => now,
			owner: newId(),
			random: () => 0.5,
			timers: { setTimeout: () => 0, clearTimeout: () => {} },
			onUnauthorized: () => {},
			onDataChanged: () => {},
		});
		engine.start();
		return engine;
	};
	const engine = start();
	const record = (m?: GoalMutation) =>
		localGoals(store, user, habit_id, now, newId, m);
	const repo = createLocalRepository({
		store,
		now: () => now,
		newId,
		onWrite: () => {},
		remoteSettings: {
			getSettings: async () => server.settings,
			updateSettings: async () => server.settings,
		},
	});
	return {
		db,
		open,
		store,
		start,
		server,
		engine,
		repo,
		accepted,
		calls,
		record,
		page,
		drop: () => {
			drop = true;
		},
		diverge: (v: boolean) => {
			diverge = v;
		},
	};
}

describe("offline goals", () => {
	it("keeps P2 and daily data intact through weekly rollout, API rollback, restart and mirror rebuild", async () => {
		const { db, server, store, engine, repo, record, open, start } =
			await setup();
		const task = newId();
		server.write({
			type: "habit.create",
			mutation_id: newId(),
			id: task,
			created_at: now,
			name: "Entrega",
			schedule: { type: "once", date },
			start_date: date,
		});
		expect(await engine.sync("launch")).toBe("synced");
		await repo.setCompletion(task, date, true);
		await record(add(15));
		const order = (await repo.listHabits()).map((h) => h.id);
		const sunday = "2026-12-13";
		const rule = {
			id: newId(),
			effective_date: sunday,
			goal: { type: "sessions", target: 2 },
		} as const;
		const weekly = createWeeklyRoutine(
			{
				type: "weekly.create",
				habit_id: newId(),
				mutation_id: newId(),
				created_at: now,
				start_date: sunday,
				name: "Treinar",
				version: rule,
			},
			date,
			now
		)!;
		const entries: WeeklyProgressEntry[] = [];
		const flags = { protocol: 1, weekly_version: 1 } as const;
		let rollback = false,
			loseReceipt = true;
		server.weekly = {
			pull: async () => {
				if (rollback)
					throw new TransportError({
						kind: "rejected",
						status: 404,
						error: { code: "not_found", message: "No route" },
					});
				return {
					...flags,
					routines: [{ ...weekly, revision: 1 + entries.length }],
					entries: [...entries],
					cursor: "w" + entries.length,
					has_more: false,
					facts_seq: 1 + entries.length,
				};
			},
			push: async (mutation) => {
				if (mutation.type !== "weekly.add")
					throw new Error("Unexpected operation");
				const duplicate = entries.some(
					(e) => e.mutation.mutation_id === mutation.mutation_id
				);
				if (!duplicate) entries.push({ mutation, delta: mutation.amount });
				if (loseReceipt) {
					loseReceipt = false;
					throw new TypeError("Network");
				}
				return {
					...flags,
					mutation_id: mutation.mutation_id,
					status: duplicate ? "duplicate" : "applied",
					revision: entries.length + 1,
				};
			},
		};
		expect(await engine.sync("manual")).toBe("synced");
		const before = await repo.getDay(date);
		expect(before.completed_habit_ids).toEqual([task]);
		const log = () =>
			localWeekly(store, user, date, date, now, weekly.id, {
				type: "weekly.add",
				habit_id: weekly.id,
				goal_version_id: rule.id,
				mutation_id: newId(),
				week_start: sunday,
				date,
				created_at: now,
				amount: 1,
			});
		await log();
		const view = await log();
		expect(
			weeklyView(weekly, view.entries, date, date)?.summary.completedOn
		).toBe(date);
		expect(await repo.getDay(date)).toEqual(before);
		await record(add(15));
		rollback = true;
		expect(await engine.sync("manual")).toBe("failed");
		expect(await store.readGoalOutbox(user)).toEqual([]);
		expect(await store.readWeeklyOutbox(user)).toHaveLength(2);
		rollback = false;
		expect(await engine.sync("manual")).toBe("offline");
		await engine.stop();
		await store.resetMirror();
		const reopened = open();
		const next = start(reopened);
		expect(await next.sync("network")).toBe("synced");
		expect(entries).toHaveLength(2);
		expect((await reopened.readWeeklyRange(user, date, date))?.entries).toEqual(
			entries
		);
		expect(
			(await reopened.readGoals(user, habit_id))?.entries.map((e) => e.delta)
		).toEqual([15, 15]);
		expect((await repo.listHabits()).map((h) => h.id)).toEqual(order);
		expect((await repo.getDay(date)).completed_habit_ids).toEqual([task]);
		expect(await reopened.counts()).toEqual({ pending: 0, failed: 0 });
		await next.stop();
		await db.close();
	});
	it("keeps task order, old completions and queued binary writes when enabling goals", async () => {
		const { engine, server, repo, store } = await setup();
		const goals = server.goals;
		delete server.goals;
		const task = newId(),
			binary = newId();
		for (const id of [task, binary]) {
			server.write({
				type: "habit.create",
				mutation_id: newId(),
				id,
				created_at: now,
				name: id === task ? "Entrega" : "Meditar",
				schedule:
					id === task
						? { type: "once", date }
						: { type: "weekdays", days: [1] },
				start_date: date,
			});
		}
		server.write({
			type: "completion.set",
			habit_id: task,
			mutation_id: newId(),
			id: newId(),
			date,
			completed: true,
			created_at: now,
		});
		expect(await engine.sync("launch")).toBe("synced");
		await repo.updateHabit(binary, { sort_key: "Zz" });
		await repo.setCompletion(binary, date, true);
		const before = (await repo.listHabits()).map((h) => h.id);
		expect(before).toHaveLength(3);
		expect((await repo.getDay(date)).completed_habit_ids.sort()).toEqual(
			[task, binary].sort()
		);
		expect((await store.counts()).pending).toBe(2);
		server.goals = goals;
		expect(await engine.sync("manual")).toBe("synced");
		expect(await store.counts()).toEqual({ pending: 0, failed: 0 });
		expect((await repo.listHabits()).map((h) => h.id)).toEqual(before);
		expect((await repo.getDay(date)).completed_habit_ids.sort()).toEqual(
			[task, binary].sort()
		);
		expect((await store.readGoals(user, habit_id))?.history).toEqual([version]);
	});
	it("upgrades an old mirror with a full pull, projects partials, completion and reversal without binary toggles", async () => {
		const { server, engine, repo, record, store } = await setup();
		const goals = server.goals;
		delete server.goals;
		expect(await engine.sync("launch")).toBe("synced");
		server.goals = goals;
		expect(await engine.sync("manual")).toBe("synced");
		expect(server.calls.pull).toEqual([null, null]);
		await expect(repo.setCompletion(habit_id, date, true)).rejects.toThrow();
		await record(add(45));
		expect((await repo.getDay(date)).completed_habit_ids).toHaveLength(0);
		const last = add(15);
		await record(last);
		expect((await repo.getDay(date)).completed_habit_ids).toHaveLength(1);
		await record({
			...fields,
			type: "progress.reverse",
			mutation_id: newId(),
			entry_id: last.mutation_id,
		});
		expect((await repo.getDay(date)).completed_habit_ids).toHaveLength(0);
		expect(await store.counts()).toEqual({ pending: 3, failed: 0 });
	});
	it("replays a pending goal and its entries after restart and retains the queue when resetting the mirror", async () => {
		const { server, engine, record, open, store } = await setup();
		delete server.goals;
		await engine.sync("launch");
		await record(set);
		await record(add(15));
		const reopened = open();
		const view = await localGoals(reopened, user, habit_id, now, newId);
		expect(view.history).toEqual([version]);
		expect(view.entries[0]?.delta).toBe(15);
		await store.resetMirror();
		expect(await reopened.readGoalOutbox(user)).toHaveLength(2);
		const pending = (await goalReviews(reopened))[1]!;
		expect(pending.habitName).toBe("Estudar");
		expect(goalAction(pending)).toBe("Adicionar 15 min");
		expect(await engine.sync("manual")).toBe("failed");
		expect(await store.counts()).toEqual({ pending: 2, failed: 0 });
	});
	it("recovers a lost receipt without double credit", async () => {
		const { engine, start, store, record, drop, accepted, calls, open } =
			await setup();
		await engine.sync("launch");
		const m = add(15);
		await record(m);
		drop();
		expect(await engine.sync("manual")).toBe("offline");
		expect(await store.counts()).toEqual({ pending: 1, failed: 0 });
		expect(await start(open()).sync("launch")).toBe("synced");
		expect(calls).toEqual([m, m]);
		expect(accepted).toHaveLength(1);
		expect((await record()).entries).toHaveLength(1);
		expect(await store.readGoalOutbox(user)).toEqual([]);
	});
	it("retains an acknowledged entry and the previous snapshot until both streams agree", async () => {
		const { engine, store, record, diverge, calls } = await setup();
		await engine.sync("launch");
		await record(add(15));
		diverge(true);
		expect(await engine.sync("manual")).toBe("failed");
		expect(await store.readGoalOutbox(user)).toMatchObject([
			{ state: "applied" },
		]);
		expect((await store.getGoalCursor(user))?.cursor).toBe("g0");
		diverge(false);
		expect(await engine.sync("manual")).toBe("synced");
		expect(calls).toHaveLength(1);
		expect(await store.readGoalOutbox(user)).toEqual([]);
	});
	it("shows both totals, blocks dependent changes and confirms against the new balance before resuming", async () => {
		const { engine, store, record, accepted, calls } = await setup();
		accepted.push({ mutation: add(45), delta: 45 });
		await engine.sync("launch");
		await record(correction);
		await record(add(15));
		accepted.push({ mutation: add(5), delta: 5 });
		expect(await engine.sync("manual")).toBe("synced");
		const [review, blocked] = await goalReviews(store);
		expect(review).toMatchObject({
			confirmed: 50,
			revision: 2,
			canConfirm: true,
		});
		expect(blocked?.blocked).toBe(true);
		expect(goalAction(review!)).toContain("30 min");
		expect(goalStatus(review!)).toContain("saldo mudou");
		expect((await record()).entries).toHaveLength(2);
		expect(calls).toHaveLength(1);
		await resolveGoalReview(store, review!, true, newId, now);
		expect(await engine.sync("manual")).toBe("synced");
		expect(calls[1]).toMatchObject({
			expected_revision: 2,
			expected_total: 50,
			total: 30,
		});
		expect(calls[1]?.mutation_id).not.toBe(correction.mutation_id);
		expect(accepted.map((e) => e.delta)).toEqual([45, 5, -20, 15]);
		expect(await store.counts()).toEqual({ pending: 0, failed: 0 });
	});
	it("rejects stale review, then discards only the rejected intent", async () => {
		const { engine, store, accepted } = await setup();
		await engine.sync("launch");
		await store.enqueueGoal(user, correction);
		await engine.sync("manual");
		const [review] = await goalReviews(store);
		accepted.push({ mutation: add(5), delta: 5 });
		await engine.sync("manual");
		await expect(
			resolveGoalReview(store, review!, true, newId, now)
		).rejects.toThrow();
		await resolveGoalReview(store, review!, false, newId, now);
		expect(await store.readGoalOutbox(user)).toEqual([]);
		expect((await store.readGoals(user, habit_id))?.entries).toHaveLength(1);
	});
	it("rejects late pages and writes after switching accounts", async () => {
		const { engine, store, server, record, page } = await setup();
		await engine.sync("launch");
		await record(add(15));
		server.goals!.pull = async () => {
			await store.ensureUser("bob");
			return page();
		};
		expect(await engine.sync("manual")).toBe("failed");
		expect(await store.readGoalOutbox(user)).toEqual([]);
		expect(await store.getGoalCursor("bob")).toBeNull();
		await expect(store.enqueueGoal(user, add(1))).rejects.toThrow();
		expect(await store.counts()).toEqual({ pending: 0, failed: 0 });
	});
	it("handles independent goal resets and pagination, and refuses stalled cursors", async () => {
		const { engine, store, server, page } = await setup();
		await engine.sync("launch");
		const cursors: (string | null)[] = [];
		server.goals!.pull = async (cursor) => {
			cursors.push(cursor);
			if (cursor === "g0")
				return {
					...page(),
					cursor: "reset",
					reset: true,
					has_more: true,
					states: [],
				};
			if (cursor === "reset")
				return { ...page(), cursor: "more", has_more: true, states: [] };
			return { ...page(), cursor: "done" };
		};
		expect(await engine.sync("manual")).toBe("synced");
		expect(cursors).toEqual(["g0", "reset", "more"]);
		server.goals!.pull = async () => ({
			...page(),
			has_more: true,
			cursor: "done",
		});
		expect(await engine.sync("manual")).toBe("failed");
		expect((await store.getGoalCursor(user))?.cursor).toBe("done");
	});
	it("does not drop operations on an old API or interpret 409 retry as a permanent failure", async () => {
		const { engine, server, store } = await setup();
		const goals = server.goals!;
		server.goals = {
			...goals,
			pull: async () => {
				throw new TransportError({
					kind: "rejected",
					status: 404,
					error: { code: "not_found", message: "Not found" },
				});
			},
		};
		expect(await engine.sync("launch")).toBe("synced");
		await store.enqueueGoal(user, add(1));
		expect(await engine.sync("manual")).toBe("failed");
		server.goals = {
			...goals,
			push: async () => {
				throw new TransportError({
					kind: "rejected",
					status: 409,
					error: {
						code: "conflict",
						message: "Retry",
						details: { reason: "retry" },
					},
				});
			},
		};
		expect(await engine.sync("manual")).toBe("failed");
		expect(await store.readGoalOutbox(user)).toMatchObject([
			{ state: "pending" },
		]);
	});
	it("sends the capability only on negotiated requests and validates receipts", async () => {
		const headers: (string | null)[] = [];
		const api = createApiClient({
			baseUrl: "https://test.invalid",
			fetch: async (_input, init) => {
				headers.push(new Headers(init?.headers).get("X-Habits-Goal-Version"));
				return Response.json({
					cursor: "1.1",
					has_more: false,
					changes: { habits: [], completions: [] },
				});
			},
		});
		const transport = createSyncTransport(api, {
			clockSkewMs: () => null,
			lastRetryAfterMs: () => null,
		});
		await transport.pull(null, 10);
		await transport.pull(null, 10, true);
		await expect(transport.goals!.push(add(1))).rejects.toThrow();
		expect(headers).toEqual([null, "1", "1"]);
		expect(
			goalValue(2500, { type: "quantity", target: 3000, step: 1, unit: "km" })
		).toBe("2,5 km");
	});
});

describe("goal queue recovery", () => {
	it("rolls back an incomplete pull even if the server acknowledged the write", async () => {
		const { engine, server, store, record, page } = await setup();
		await engine.sync("launch");
		await record(add(15));
		server.goals!.pull = async () => ({ ...page(), entries: [] });
		expect(await engine.sync("manual")).toBe("failed");
		expect(await store.getGoalCursor(user)).toMatchObject({ cursor: "g0" });
		expect(await store.readGoalOutbox(user)).toMatchObject([
			{ state: "applied" },
		]);
		server.goals!.pull = async () => page();
		expect(await engine.sync("manual")).toBe("synced");
		expect(await store.counts()).toEqual({ pending: 0, failed: 0 });
	});
	it("keeps binary sync available before support and does not overwrite a quantitative snapshot on rollback", async () => {
		const { engine, server, store } = await setup();
		await engine.sync("launch");
		server.goals!.pull = async () => {
			throw new TransportError({
				kind: "rejected",
				status: 404,
				error: { code: "not_found", message: "Not found" },
			});
		};
		expect(await engine.sync("manual")).toBe("failed");
		expect((await store.readGoals(user, habit_id))?.history).toEqual([version]);
		expect(await store.getGoalCursor(user)).toMatchObject({ cursor: "g0" });
	});
	it("does not confuse confirmations with other mutation IDs", async () => {
		const { engine, record, server, store } = await setup();
		await engine.sync("launch");
		await record(add(30));
		server.goals!.push = async () => ({
			protocol: 1,
			goal_version: 1,
			status: "applied",
			mutation_id: newId(),
		});
		expect(await engine.sync("manual")).toBe("failed");
		expect(await store.readGoalOutbox(user)).toMatchObject([
			{ state: "pending" },
		]);
	});
	it("does not wipe either mirror while an upgrade pull is interrupted", async () => {
		const { engine, server, store, record } = await setup();
		await engine.sync("launch");
		await store.setMeta("schedule_version", "1");
		await record(add(15));
		server.failNext("pull", { kind: "offline" });
		expect(await engine.sync("manual")).toBe("offline");
		expect(await store.getMeta("schedule_version")).toBe("1");
		expect((await store.readMirror()).habits).toHaveLength(1);
		expect((await store.readGoals(user, habit_id))?.history).toEqual([version]);
		expect(await engine.sync("manual")).toBe("synced");
		expect((await record()).entries).toHaveLength(1);
	});
});

describe("goal integration across devices", () => {
	const summary = async (
		store: ReturnType<typeof createLocalStore>,
		day = date
	) =>
		(
			await readDayGoals(
				store,
				day,
				[{ id: habit_id, origin: date }],
				() => now,
				newId
			)
		)[habit_id];

	it.each([true, false])(
		"merges independent Android queues after restart (phone first: %s)",
		async (phoneFirst) => {
			const { engine, store, start, open, record, accepted } = await setup();
			const tabletDb = openNodeDatabase();
			const tablet = createLocalStore(async () => tabletDb);
			await tablet.ensureUser(user);
			const other = start(tablet);
			expect(await engine.sync("launch")).toBe("synced");
			expect(await other.sync("launch")).toBe("synced");
			const a = add(45),
				b = add(15);
			await record(a);
			await localGoals(tablet, user, habit_id, now, newId, b);
			expect((await summary(store))?.progress.total).toBe(45);
			expect((await summary(tablet))?.progress.total).toBe(15);
			engine.stop();
			const phone = start(open());
			const devices = phoneFirst ? [phone, other] : [other, phone];
			for (const device of devices)
				expect(await device.sync("manual")).toBe("synced");
			expect(accepted.map((e) => e.mutation)).toEqual(
				phoneFirst ? [a, b] : [b, a]
			);
			for (const device of devices)
				expect(await device.sync("manual")).toBe("synced");
			for (const local of [store, tablet]) {
				expect(await local.readGoalOutbox(user)).toEqual([]);
				expect((await summary(local))?.progress).toMatchObject({
					total: 60,
					revision: 2,
					completedOn: date,
				});
			}
		}
	);

	it("rebuilds the mirror after a server downgrade without losing the pending entry or goal history", async () => {
		const { store, engine, server, record, open, start, accepted, calls } =
			await setup();
		accepted.push({ mutation: add(30), delta: 30 });
		expect(await engine.sync("launch")).toBe("synced");
		const m = add(15);
		await record(m);
		const api = server.goals!;
		delete server.goals;
		expect(await engine.sync("manual")).toBe("failed");
		expect((await summary(store))?.progress.total).toBe(45);
		expect(await store.readGoalOutbox(user)).toMatchObject([
			{ mutation: m, state: "pending" },
		]);
		engine.stop();
		const reopened = open();
		await reopened.resetMirror();
		expect(await reopened.readGoalOutbox(user)).toMatchObject([
			{ mutation: m, state: "pending" },
		]);
		server.goals = api;
		const restarted = start(reopened);
		expect(await restarted.sync("launch")).toBe("synced");
		expect(calls).toEqual([m]);
		expect((await reopened.readGoals(user, habit_id))?.history).toEqual([
			version,
		]);
		expect((await summary(reopened))?.progress).toMatchObject({
			total: 45,
			revision: 2,
		});
		expect(await reopened.readGoalOutbox(user)).toEqual([]);
	});

	it("keeps the earlier balance and full revision until a correction moves the recovery", async () => {
		const { store, engine, accepted } = await setup();
		const later = "2026-12-15",
			then = now + 86400000;
		accepted.push(
			{ mutation: add(45), delta: 45 },
			{ mutation: { ...add(15), date: later, created_at: then }, delta: 15 }
		);
		expect(await engine.sync("launch")).toBe("synced");
		expect(await summary(store)).toMatchObject({
			recoveredLater: true,
			progress: { total: 45, remaining: 15, completedOn: null, revision: 2 },
		});
		expect(await summary(store, later)).toMatchObject({
			recoveredLater: false,
			progress: { total: 60, completedOn: later },
		});
		await localGoals(store, user, habit_id, then, newId, {
			...correction,
			created_at: then,
			expected_revision: 2,
			total: 60,
		});
		expect(await summary(store)).toMatchObject({
			recoveredLater: false,
			progress: { total: 60, completedOn: date, revision: 3 },
		});
		expect((await summary(store, later))?.progress).toMatchObject({
			total: 75,
			completedOn: date,
		});
	});
});

it("reads only coherent snapshots, including empty ledgers, and recovers on the next pull", async () => {
	const { db, store, engine, server, accepted } = await setup();
	const read = () =>
		store.readInsightRange(user, { from: date, to: date }, now, newId);
	expect(await read()).toEqual({ status: "incomplete" });
	expect(await engine.sync("launch")).toBe("synced");
	expect(await read()).toEqual({ status: "unsupported" });

	server.weekly = {
		pull: async () => ({
			protocol: 1,
			weekly_version: 1,
			facts_seq: 2,
			has_more: false,
			cursor: "w1",
			routines: [],
			entries: [],
		}),
		push: async () => {
			throw new Error("Unexpected write");
		},
	};
	expect(await engine.sync("manual")).toBe("synced");
	expect(await read()).toEqual({ status: "incomplete" });
	accepted.push({ mutation: add(15), delta: 15 });
	expect(await engine.sync("manual")).toBe("synced");
	expect(await read()).toMatchObject({
		status: "ready",
		facts: { weeklyRoutines: [], weeklyEntries: [] },
		pending: false,
	});
	await expect(
		store.readInsightRange(user, { from: date, to: "2026-12-15" }, now, newId)
	).rejects.toThrow(RangeError);
	await store.resetMirror();
	expect(await read()).toEqual({ status: "incomplete" });
	await engine.stop();
	await store.ensureUser("bob");
	await expect(read()).rejects.toThrow("Account changed");
	await db.close();
});

it("projects offline daily, goal and weekly queues in one account snapshot and reconciles the same report", async () => {
	const { db, store, engine, repo, server, record, accepted, open } =
		await setup();
	const rule = {
		id: newId(),
		effective_date: "2026-12-13",
		goal: { type: "sessions", target: 1 },
	} as const;
	const weekly = createWeeklyRoutine(
		{
			type: "weekly.create",
			habit_id: newId(),
			mutation_id: newId(),
			created_at: now,
			start_date: rule.effective_date,
			name: "Treino",
			version: rule,
		},
		date,
		now
	)!;
	const task = newId();
	server.write({
		type: "habit.create",
		mutation_id: newId(),
		id: task,
		created_at: now,
		name: "Prazo",
		schedule: { type: "once", date },
		start_date: date,
	});
	const entries: WeeklyProgressEntry[] = [];
	const flags = { protocol: 1, weekly_version: 1 } as const;
	// A weekly entry and its updated routine each advance sync_state.seq.
	// The first daily pull happens before weekly.push.
	const dailyPull = server.pull;
	const goalPull = server.goals!.pull;
	server.pull = async (...args) => {
		const page = await dailyPull(...args);
		return { ...page, facts_seq: page.facts_seq! + 2 * entries.length };
	};
	server.goals!.pull = async (...args) => {
		const page = await goalPull(...args);
		return { ...page, facts_seq: page.facts_seq + 2 * entries.length };
	};
	server.weekly = {
		pull: async () => ({
			...flags,
			facts_seq: 1 + accepted.length + 2 * entries.length,
			has_more: false,
			cursor: "w" + entries.length,
			routines: [{ ...weekly, revision: 1 + entries.length }],
			entries,
		}),
		push: async (mutation) => {
			if (mutation.type !== "weekly.add") throw new Error("Unexpected write");
			entries.push({ mutation, delta: mutation.amount });
			return {
				...flags,
				mutation_id: mutation.mutation_id,
				status: "applied",
				revision: 2,
			};
		},
	};
	expect(await engine.sync("launch")).toBe("synced");
	await repo.setCompletion(task, date, true);
	await record(add(60));
	await localWeekly(store, user, date, date, now, weekly.id, {
		type: "weekly.add",
		habit_id: weekly.id,
		goal_version_id: rule.id,
		mutation_id: newId(),
		week_start: rule.effective_date,
		date,
		created_at: now,
		amount: 1,
	});
	const range = {
		from: date,
		to: date,
		previous: { from: "2025-12-14", to: "2025-12-14" },
	};
	async function report(pending: boolean) {
		const today = "2026-12-15";
		const windows = annualPeriods("month", date, today, 2025).windows!;
		const comparison = await open().readInsightRange(
			user,
			{ ...windows.current, previous: windows.previous },
			now + 86400000,
			newId
		);
		if (comparison.status !== "ready") throw Error("Incomplete comparison");
		expect(comparison.pending).toBe(pending);
		const annual = compareSnapshot(comparison, windows, today, [task])!;
		expect(annual.selection).toContain("Prazo");
		expect(annual.sections[0]?.current.summary).toContain("1/1");
		expect(annual.sections[0]?.previous.summary).toContain("Sem dados");
		expect(annual.sections[0]?.changes).toEqual([]);
		const missing = { ...comparison };
		delete missing.previousFacts;
		expect(compareSnapshot(missing, windows, today, [task])).toBeNull();
		expect(
			compareSnapshot({ status: "incomplete" }, windows, today, [task])
		).toBeNull();
		const live = await open().readInsightRange(
			user,
			{ from: rule.effective_date, to: "2026-12-15" },
			now + 86400000,
			newId
		);
		if (live.status !== "ready") throw Error("Incomplete review");
		expect(live.pending).toBe(pending);
		const review = weeklyReview(live.facts, {
			today: "2026-12-15",
			anchor: date,
			timeZone: live.timeZone,
		});
		expect(review.days[1]?.score).toBe("2/2");
		expect(review.days[2]?.score).toBe("—");
		expect(review.goals).toMatchObject([
			{ habitId: weekly.id, name: "Treino", weekly: true },
		]);
		expect(review.week.open).toBe(true);
		const snapshot = await open().readInsightRange(
			user,
			range,
			now + 86400000,
			newId
		);
		expect(snapshot).toMatchObject({
			status: "ready",
			pending,
			conflicts: false,
		});
		if (snapshot.status !== "ready") throw Error("Incomplete snapshot");
		const previous = InsightFacts.parse(snapshot.previousFacts);
		expect(previous.weeklyEntries).toHaveLength(0);
		expect(
			insightMetrics(previous, {
				...range.previous,
				today: "2026-12-15",
				timeZone: snapshot.timeZone,
			}).planned.possible
		).toBe(0);
		const facts = InsightFacts.parse(snapshot.facts);
		expect(facts.goalEntries).toHaveLength(1);
		expect(facts.weeklyEntries).toHaveLength(1);
		expect(facts.completions).toHaveLength(2);
		const chart = insightDetail(
			{ current: facts, previous },
			{
				habitId: habit_id,
				period: { from: date, to: date, kind: "month" },
				today: "2026-12-15",
				timeZone: snapshot.timeZone,
			}
		)?.chart;
		expect(chart?.compliance.points).toMatchObject([
			{ from: date, to: date, ratio: 1 },
		]);
		expect(chart?.values).toHaveLength(1);
		expect(chart?.compliance.summary).toBe("1/1 · 100%");
		expect(chart?.values[0]?.summary).toBe("60 min");
		expect(chart?.values[0]?.points).toMatchObject([
			{ from: date, to: date, ratio: 1 },
		]);
		return insightMetrics(facts, {
			...range,
			today: "2026-12-15",
			timeZone: snapshot.timeZone,
		});
	}
	const offline = await report(true);
	expect(offline).toMatchObject({
		planned: { completed: 2, possible: 2 },
		weeklyDaysWithProgress: 1,
	});
	// Mirror the atomic completion written by the real P2 endpoint.
	server.write({
		type: "completion.set",
		id: newId(),
		habit_id,
		date,
		completed: true,
		created_at: now,
		mutation_id: newId(),
	});
	expect(await engine.sync("manual")).toBe("synced");
	expect(await report(false)).toEqual(offline);
	await engine.stop();
	await db.close();
});
