import { expect, it } from "vitest";
import { dayItems, uuidV7 } from "@habits/core";
import { createLocalStore } from "./store.ts";
import { openNodeDatabase } from "./testing/node-sql.ts";
import { createLocalRepository } from "./local-repository.ts";
import { localGoals } from "./goal-projection.ts";
import { localWeekly } from "./weekly-projection.ts";
import {
	createWidgetPublisher,
	type WidgetSnapshot,
} from "./widget-projection.ts";

const at = Date.parse("2026-12-27T02:50:00Z");
const date = "2026-12-26";
const user = "private-account";
const settings = {
	timezone: "America/Sao_Paulo",
	reminder_time: null,
	morning_digest_enabled: true,
	show_titles_in_notifications: true,
	created_at: 1,
	updated_at: 1,
};
async function setup() {
	const db = openNodeDatabase();
	const open = () => createLocalStore(async () => db);
	const store = open();
	await store.ensureUser(user);
	await store.setSettings(settings);
	await store.setMeta("cursor", "c");
	await store.setDesktopOrganization(
		{ version: 1, classifications: {}, merges: [] },
		{ snapshotSeq: 5 }
	);
	await store.applyGoalPullPage(
		user,
		{
			protocol: 1,
			goal_version: 1,
			states: [],
			entries: [],
			cursor: "a",
			has_more: false,
			facts_seq: 5,
		},
		null
	);
	await store.commitWeeklyPull(user, null, [
		{
			protocol: 1,
			weekly_version: 1,
			routines: [],
			entries: [],
			cursor: "a",
			has_more: false,
			facts_seq: 5,
		},
	]);
	await store.setMeta("initial_sync_done", "1");
	let seq = 0;
	const newId = () => {
		const bytes = new Uint8Array(16);
		bytes[15] = ++seq;
		return uuidV7(at, bytes);
	};
	const fail = (): never => {
		throw Error("Unexpected network call");
	};
	const repo = createLocalRepository({
		store,
		now: () => at,
		newId,
		onWrite: () => {},
		remoteSettings: { getSettings: fail, updateSettings: fail },
	});
	return { store, repo, open, newId };
}

it("matches Hoje and the weekly queue after restart with no names, credentials or writes", async () => {
	const { store, repo, open, newId } = await setup();
	expect(await store.readWidget(user, at)).toMatchObject({
		state: "empty",
		pendingSync: false,
	});
	const item = await repo.createHabit({
		name: "Particular",
		description: "Privado",
		start_date: date,
		schedule: { type: "weekdays", days: [6] },
	});
	const id = newId();
	await localWeekly(store, user, date, date, at, id, {
		type: "weekly.create",
		habit_id: id,
		name: "Treinar",
		start_date: date,
		created_at: at,
		mutation_id: newId(),
		version: {
			id: newId(),
			effective_date: "2026-12-20",
			goal: { type: "days", target: 1 },
		},
	});
	const before = await store.counts();
	const daily = dayItems(await repo.getDay(date)).items.filter(
		(r) => !r.done
	).length;
	expect(daily).toBe(1);
	const snapshot = await open().readWidget(user, at);
	expect(snapshot).toEqual({
		date,
		calculatedAt: at,
		expiresAt: Date.parse("2026-12-27T03:00:00Z"),
		daily,
		weekly: 1,
		overdue: 0,
		state: "pending",
		pendingSync: true,
	});
	expect(await store.counts()).toEqual(before);
	await repo.setCompletion(item.id, date, true);
	expect(await store.readWidget(user, at)).toMatchObject({
		daily: 0,
		state: "complete",
		weekly: 1,
	});
	await repo.setCompletion(item.id, date, false);
	expect(await store.readWidget(user, at)).toMatchObject({
		daily: 1,
		state: "pending",
	});
	await store.setSettings({ ...settings, timezone: "UTC" });
	expect(await store.readWidget(user, at)).toMatchObject({
		date: "2026-12-27",
		daily: 0,
		weekly: 1,
	});
});

it("uses the offline duration ledger for partial, complete and reversed progress", async () => {
	const { store, repo, open, newId } = await setup();
	const { id: habit_id } = await repo.createHabit({
		name: "Foco",
		description: "",
		start_date: date,
		schedule: { type: "weekdays", days: [6] },
	});
	const version = {
		id: newId(),
		effective_date: date,
		goal: { type: "duration", target: 60, step: 15 },
	} as const;
	await localGoals(store, user, habit_id, at, newId, {
		type: "goal.set",
		habit_id,
		created_at: at,
		mutation_id: newId(),
		version,
		expected_version_id: null,
	});
	const fields = {
		habit_id,
		origin_date: date,
		date,
		goal_version_id: version.id,
		created_at: at,
	};
	const add = (amount: number) =>
		({
			...fields,
			type: "progress.add",
			amount,
			mutation_id: newId(),
		}) as const;
	await localGoals(store, user, habit_id, at, newId, add(15));
	expect(await store.readWidget(user, at)).toMatchObject({
		daily: 1,
		state: "pending",
	});
	const last = add(45);
	await localGoals(store, user, habit_id, at, newId, last);
	expect(await open().readWidget(user, at)).toMatchObject({
		daily: 0,
		state: "complete",
	});
	await localGoals(store, user, habit_id, at, newId, {
		...fields,
		type: "progress.reverse",
		entry_id: last.mutation_id,
		mutation_id: newId(),
	});
	expect(await store.readWidget(user, at)).toMatchObject({
		daily: 1,
		state: "pending",
	});
});

it("withholds counts for another account, incomplete sync or mixed revisions", async () => {
	const { store } = await setup();
	expect(await store.readWidget("other", at)).toBeNull();
	await store.setMeta("initial_sync_done", null);
	expect(await store.readWidget(user, at)).toBeNull();
	await store.setMeta("initial_sync_done", "1");
	await store.setMeta("weekly_version", null);
	expect(await store.readWidget(user, at)).toBeNull();
	await store.setMeta("weekly_version", "1");
	await store.setDesktopOrganization(
		{ version: 2, classifications: {}, merges: [] },
		{ snapshotSeq: 6 }
	);
	expect(await store.readWidget(user, at)).toBeNull();
	await store.ensureUser("other");
	expect(await store.readWidget(user, at)).toBeNull();
});

it("rejects results after logout, account switch, superseding updates and midnight", async () => {
	const values: (WidgetSnapshot | null)[] = [];
	const source: WidgetSnapshot = {
		date,
		calculatedAt: at,
		expiresAt: at + 100,
		daily: 1,
		weekly: 0,
		overdue: 0,
		state: "pending",
		pendingSync: false,
	};
	let clock = at;
	const requests: Array<(value: WidgetSnapshot | null) => void> = [];
	const publisher = createWidgetPublisher(
		{ readWidget: () => new Promise((resolve) => requests.push(resolve)) },
		() => clock,
		(v) => values.push(v)
	);
	const stale = publisher.refresh(user);
	publisher.clear();
	requests.shift()!(source);
	await stale;
	expect(values.filter(Boolean)).toEqual([]);
	const first = publisher.refresh(user),
		next = publisher.refresh("other"),
		latest = publisher.refresh("other");
	requests.pop()!({ ...source, daily: 2 });
	await latest;
	requests.shift()!(source);
	requests.shift()!(source);
	await Promise.all([first, next]);
	expect(values.filter(Boolean)).toEqual([{ ...source, daily: 2 }]);
	const expired = publisher.refresh("other");
	clock = source.expiresAt;
	requests.shift()!(source);
	await expired;
	expect(values.at(-1)).toBeNull();
});
