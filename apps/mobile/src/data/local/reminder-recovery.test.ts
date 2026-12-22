import { expect, it, vi } from "vitest";
import * as database from "./testing/node-sql.ts";
import { at, date, settings, setup, user } from "./testing/projection.ts";
import { createFakeServer } from "./testing/fake-server.ts";

const active = () => true;
const now = () => at;
async function fixture() {
	const db = database.openNodeDatabase();
	const spy = vi.spyOn(database, "openNodeDatabase").mockReturnValueOnce(db);
	const { store, newId, repo, open } = await setup().finally(() =>
		spy.mockRestore()
	);
	const server = createFakeServer(at);
	const habitId = newId();
	server.write({
		type: "habit.create",
		id: habitId,
		mutation_id: newId(),
		created_at: at,
		name: "Ler",
		schedule: { type: "once", date },
		start_date: date,
	});
	await store.applyPullPage(await server.pull(null, 100));
	const binding = newId();
	await store.setSettings({ ...settings, reminder_time: "23:45" });
	await store.setPushBinding(user, binding);
	await store.setReminderConfirmation(user, true);
	const notice = {
		v: 1,
		kind: "reminder",
		binding,
		date,
		generated_at: at - 500,
		expires_at: at + 30000,
		facts_seq: 5,
		organization_version: 1,
		show_titles: true,
	} as const;
	const preview = await store.previewReminder(user, notice, at);
	if (!preview) throw Error("Missing preview");
	const confirm = () =>
		open().confirmReminder(user, preview, now, newId, active);
	const undo = (id: string) =>
		open().undoReminder(user, preview, id, now, newId, active);
	function completeElsewhere() {
		const id = newId();
		expect(
			server.write({
				type: "completion.set",
				habit_id: habitId,
				completed: true,
				date,
				created_at: at,
				mutation_id: newId(),
				id,
			}).status
		).toBe("applied");
		return id;
	}
	async function reconnect() {
		const restarted = open();
		const sent = await restarted.readOutboxForPush(user);
		const results = await server.push(sent.map((entry) => entry.mutation));
		await restarted.applyPushResults(sent, results);
		await restarted.applyPullPage(await server.pull(null, 100));
		return results;
	}
	return {
		db,
		store,
		open,
		repo,
		server,
		newId,
		habitId,
		confirm,
		undo,
		completeElsewhere,
		reconnect,
	};
}

it("rolls back a completion when SQLite rejects its consumption marker and allows a clean retry", async () => {
	const { db, open, repo, confirm } = await fixture();
	await db.exec(`CREATE TEMP TRIGGER block_receipt BEFORE INSERT ON meta
 WHEN NEW.key='confirmed_reminder_mutation'
 BEGIN SELECT RAISE(ABORT,'receipt write failed'); END`);
	await expect(confirm()).rejects.toThrow("receipt write failed");
	expect(await open().readOutbox()).toEqual([]);
	expect(await open().getMeta("confirmed_reminder_date")).toBeNull();
	expect((await repo.getDay(date)).completed_habit_ids).toEqual([]);
	await db.exec("DROP TRIGGER block_receipt");
	await confirm(); // Process stopped before the UI could acknowledge the commit.
	expect(await confirm()).toBeNull();
	expect(await open().readOutbox()).toHaveLength(1);
});

it("keeps the original receipt and queue intact when undo fails after deleting the pending mutation", async () => {
	const { db, open, confirm, undo } = await fixture();
	const id = await confirm();
	if (!id) throw Error("Missing action id");
	await db.exec(`CREATE TEMP TRIGGER block_undo BEFORE DELETE ON meta
 WHEN OLD.key='confirmed_reminder_mutation'
 BEGIN SELECT RAISE(ABORT,'undo write failed'); END`);
	await expect(undo(id)).rejects.toThrow("undo write failed");
	expect(await open().getMeta("confirmed_reminder_mutation")).toBe(id);
	expect(await open().readOutbox()).toHaveLength(1);
	await db.exec("DROP TRIGGER block_undo");
	expect(await undo(id)).toBe(true);
	expect(await confirm()).toBeNull();
});

it("reconciles an equivalent completion with the other device's canonical id after restart", async () => {
	const { confirm, completeElsewhere, reconnect, repo, habitId, server, undo } =
		await fixture();
	const id = await confirm();
	const remoteId = completeElsewhere();
	expect(await reconnect()).toMatchObject([
		{ status: "applied", canonical_id: remoteId },
	]);
	expect(await undo(id!)).toBe(false);
	expect(server.state.completions.size).toBe(1);
	expect((await repo.getDay(date)).completed_habit_ids).toEqual([habitId]);
});

it("atomically closes undo when a sender claims the queue, even after losing its response", async () => {
	const { confirm, undo, open, server, reconnect, repo, habitId } =
		await fixture();
	const id = await confirm();
	expect(id).toBeTruthy();
	await expect(open().readOutboxForPush("another")).rejects.toThrow(
		"Account changed"
	);
	expect(await open().getMeta("confirmed_reminder_mutation")).toBe(id);
	const [batch, undone] = await Promise.all([
		open().readOutboxForPush(user),
		undo(id!),
	]);
	expect(batch).toHaveLength(1);
	expect(undone).toBe(false);
	server.dropNextPushResponse();
	await expect(server.push(batch.map((row) => row.mutation))).rejects.toThrow();
	expect(await undo(id!)).toBe(false);
	expect(await reconnect()).toMatchObject([{ status: "duplicate" }]);
	expect((await repo.getDay(date)).completed_habit_ids).toEqual([habitId]);
	expect(await open().readOutbox()).toHaveLength(0);
});
it("does not erase an independent remote completion after offline confirmation and undo", async () => {
	const { confirm, undo, completeElsewhere, reconnect, repo, habitId } =
		await fixture();
	const id = await confirm();
	completeElsewhere();
	expect(await undo(id!)).toBe(true);
	await reconnect();
	expect((await repo.getDay(date)).completed_habit_ids).toEqual([habitId]);
});

it.each(["rename", "cancel", "complete"])(
	"rejects a preview invalidated by remote %s before confirmation",
	async (change) => {
		const { confirm, completeElsewhere, server, habitId, newId, open } =
			await fixture();
		const base = { habit_id: habitId, created_at: at, mutation_id: newId() };
		if (change === "complete") completeElsewhere();
		else
			expect(
				server.write(
					change === "rename"
						? { ...base, type: "habit.update", changes: { name: "Novo nome" } }
						: {
								...base,
								type: "lifecycle.update",
								changes: {
									archived: true,
									lifecycle: { end_date: null, pauses: [], cancelled: true },
									expected_lifecycle: null,
								},
							}
				).status
			).toBe("applied");
		await open().applyPullPage(await server.pull(null, 100));
		expect(await confirm()).toBeNull();
		expect(await open().readOutbox()).toHaveLength(0);
	}
);
