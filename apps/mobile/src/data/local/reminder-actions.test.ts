import { createFakeServer } from "./testing/fake-server.ts";
import { expect, it } from "vitest";
import { at, date, settings, setup, user } from "./testing/projection.ts";

const active = () => true;
const now = () => at;
async function fixture() {
	const context = await setup();
	const { repo, store, newId } = context;
	await store.setSettings({ ...settings, reminder_time: "23:45" });
	const habit = await repo.createHabit({
		name: "Ler",
		description: "privado",
		schedule: { type: "once", date },
		start_date: date,
	});
	const queue = await store.readOutbox();
	await store.applyPushResults(queue, [
		{
			mutation_id: queue[0]!.mutation.mutation_id,
			status: "applied",
			canonical_id: habit.id,
		},
	]);
	await store.applyPullPage({
		changes: { habits: [habit], completions: [] },
		cursor: "c2",
		has_more: false,
	});
	const binding = newId();
	await store.setPushBinding(user, binding);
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
	expect(await store.previewReminder(user, notice, at)).toBeNull();
	await store.setReminderConfirmation(user, true);
	const preview = await store.previewReminder(user, notice, at);
	if (!preview) throw new Error("Missing preview");
	expect(preview).toMatchObject({
		habitId: habit.id,
		date,
		originDate: date,
		name: "Ler",
	});
	return { ...context, notice, preview, habit, creation: queue[0]!.mutation };
}
it("queues one explicit completion and one undo even across restarts and concurrent receivers", async () => {
	const { store, open, preview, newId, repo, habit } = await fixture();
	const confirm = () =>
		open().confirmReminder(user, preview, now, newId, active);
	const results = await Promise.all([confirm(), confirm()]);
	expect(results.filter(Boolean)).toHaveLength(1);
	const id = results.find(Boolean)!;
	expect(await store.readOutbox()).toMatchObject([
		{
			mutation: {
				type: "completion.set",
				habit_id: habit.id,
				date,
				completed: true,
			},
		},
	]);
	expect((await repo.getDay(date)).completed_habit_ids).toHaveLength(1);
	const undo = () => open().undoReminder(user, preview, id, now, newId, active);
	expect(await undo()).toBe(true);
	expect(await undo()).toBe(false);
	expect(await confirm()).toBeNull();
	expect(await store.readOutbox()).toMatchObject([
		{ mutation: { completed: true } },
		{ mutation: { completed: false } },
	]);
	expect((await repo.getDay(date)).completed_habit_ids).toHaveLength(0);
});
it("converges on both clients after offline undo, loss of the first response, and replay", async () => {
	const { creation, store, repo, preview, newId } = await fixture();
	const second = await setup();
	const server = createFakeServer(at);
	expect(server.write(creation).status).toBe("applied");
	const id = await store.confirmReminder(user, preview, now, newId, active);
	expect(await store.undoReminder(user, preview, id!, now, newId, active)).toBe(
		true
	);
	const sent = await store.readOutbox();
	const mutations = sent.map((row) => row.mutation);
	server.dropNextPushResponse();
	await expect(server.push(mutations)).rejects.toThrow();
	const results = await server.push(mutations);
	expect(results.map((result) => result.status)).toEqual([
		"duplicate",
		"duplicate",
	]);
	await store.applyPushResults(sent, results);
	const page = await server.pull(null, 100);
	for (const client of [store, second.store]) await client.applyPullPage(page);
	expect(await store.readOutbox()).toHaveLength(0);
	expect(
		await store.confirmReminder(user, preview, now, newId, active)
	).toBeNull();
	for (const client of [repo, second.repo]) {
		const day = await client.getDay(date);
		expect(day.possible_habits).toHaveLength(1);
		expect(day.completed_habit_ids).toEqual([]);
	}
});
it("rolls back queue and consumption together when the session changes during commit", async () => {
	const { store, preview, newId } = await fixture();
	let checks = 0;
	await expect(
		store.confirmReminder(user, preview, now, newId, () => ++checks < 3)
	).rejects.toThrow();
	expect(await store.readOutbox()).toHaveLength(0);
	expect(
		await store.confirmReminder(user, preview, now, newId, active)
	).toBeTruthy();
});
it("refuses a stale undo after another edit", async () => {
	const { store, preview, newId, repo, habit } = await fixture();
	const id = await store.confirmReminder(user, preview, now, newId, active);
	await repo.setCompletion(habit.id, date, false);
	await repo.setCompletion(habit.id, date, true);
	expect(await store.undoReminder(user, preview, id!, now, newId, active)).toBe(
		false
	);
	expect(await store.readOutbox()).toHaveLength(3);
});
it("rechecks binding, preference, version, identity, timing and account at confirmation", async () => {
	const { store, preview, newId, notice } = await fixture();
	for (const invalid of [
		{ binding: newId() },
		{ kind: "digest" as const },
		{ facts_seq: 4 },
		{ facts_seq: 6 },
		{ organization_version: 2 },
		{ show_titles: false },
		{ expires_at: at },
	]) {
		expect(
			await store.previewReminder(user, { ...notice, ...invalid }, at)
		).toBeNull();
	}
	expect(
		await store.confirmReminder(
			user,
			{ ...preview, name: "Other" },
			now,
			newId,
			active
		)
	).toBeNull();
	expect(await store.setReminderConfirmation("other", false)).toBe(false);
	await store.setReminderConfirmation(user, false);
	expect(
		await store.confirmReminder(user, preview, now, newId, active)
	).toBeNull();
	await store.setReminderConfirmation(user, true);
	await store.setSettings({
		...settings,
		reminder_time: "23:45",
		updated_at: at,
	});
	expect(
		await store.confirmReminder(user, preview, now, newId, active)
	).toBeNull();
	await store.ensureUser("other");
	expect(
		await store.confirmReminder(user, preview, now, newId, active)
	).toBeNull();
	expect(await store.readOutbox()).toHaveLength(0);
});

it("requires a review after server acknowledgment and never undoes an equivalent remote completion", async () => {
	const { store, preview, newId } = await fixture();
	const id = await store.confirmReminder(user, preview, now, newId, active);
	await store.applyPushResults(await store.readOutbox(), [
		{ mutation_id: id!, status: "applied", canonical_id: newId() },
	]);
	expect(await store.undoReminder(user, preview, id!, now, newId, active)).toBe(
		false
	);
});
it("never turns a collective reminder into permission after a local edit", async () => {
	const { store, notice, repo, habit } = await fixture();
	await repo.createHabit({
		name: "Nadar",
		description: "",
		schedule: { type: "once", date },
		start_date: date,
	});
	await repo.setCompletion(habit.id, date, true);
	expect(await store.previewReminder(user, notice, at)).toBeNull();
});
