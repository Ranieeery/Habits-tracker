import { NotificationNotice, UserSettings } from "@habits/contracts";
import {
	isCurrentNotice,
	notificationDecision,
	goalAt,
	isReminderDue,
} from "@habits/core";
import { createLocalRepository } from "./local-repository.ts";
import type { LocalStore } from "./store.ts";

export interface ReminderPreview {
	notice: NotificationNotice;
	habitId: string;
	date: string;
	originDate: string;
	name: string;
}
type Run = <T>(task: (store: LocalStore) => Promise<T>) => Promise<T>;
type Clock = () => number;
type Active = () => boolean;

function forbidden(): never {
	throw new Error("Unexpected reminder I/O");
}

// No occurrence is supplied by the push. Reconstruct only on the exact
// synchronized snapshot, never on a queue that turned many items into one.
async function preview(
	store: LocalStore,
	user: string,
	raw: NotificationNotice,
	at: number,
	undoId?: string
): Promise<ReminderPreview | null> {
	const parsed = NotificationNotice.safeParse(raw);
	if (!parsed.success) return null;
	const notice = parsed.data;
	if (
		!user ||
		notice.kind !== "reminder" ||
		!notice.show_titles ||
		(await store.getMeta("user_id")) !== user ||
		(await store.getMeta("notification_binding")) !== notice.binding ||
		(await store.getMeta("reminder_confirmation")) !== "1"
	)
		return null;
	const consumed = await store.getMeta("confirmed_reminder_date");
	if (
		undoId
			? consumed !== notice.date ||
				(await store.getMeta("confirmed_reminder_mutation")) !== undoId
			: consumed && consumed >= notice.date
	)
		return null;
	const result = UserSettings.safeParse(await store.getSettings());
	if (!result.success) return null;
	const settings = result.data;
	if (
		!settings.show_titles_in_notifications ||
		!settings.reminder_time ||
		settings.updated_at > notice.generated_at
	)
		return null;
	const date = notice.date;
	const snapshot = await store.readInsightRange(
		user,
		{ from: date, to: date },
		at,
		forbidden
	);
	if (
		snapshot.status !== "ready" ||
		snapshot.conflicts ||
		snapshot.factsSeq !== notice.facts_seq ||
		snapshot.organizationVersion !== notice.organization_version ||
		!isCurrentNotice(notice, at, { ...snapshot, timezone: snapshot.timeZone })
	)
		return null;
	const { facts } = snapshot;
	if (undoId) {
		// Only reconstruct the pre-write state when the original mutation is
		// still the sole outstanding change. A later manual edit takes precedence.
		const entries = await store.readOutbox();
		const entry = entries[0];
		if (
			entries.length !== 1 ||
			!entry ||
			entry.state !== "pending" ||
			entry.attempts !== 0 ||
			(await store.counts()).pending !== 1
		)
			return null;
		const m = entry.mutation;
		if (
			m.type !== "completion.set" ||
			m.mutation_id !== undoId ||
			!m.completed ||
			m.date !== date
		)
			return null;
		const before = facts.completions.filter(
			(c) => c.habit_id !== m.habit_id || c.date !== date
		);
		if (before.length !== facts.completions.length - 1) return null;
		facts.completions = before;
	} else if (snapshot.pending) return null;
	const decision = (nowMs: number) =>
		notificationDecision({
			kind: "reminder",
			settings,
			date,
			nowMs,
			state: "ready",
			facts,
			allowCompletion: true,
		});
	const target = decision(at).target;
	if (!target || !decision(notice.generated_at).target) return null;
	const habit = facts.habits.find((h) => h.id === target.habitId);
	const history = facts.goalStates.find(
		(g) => g.habit_id === target.habitId
	)?.history;
	if (!habit || goalAt(history, date).type !== "binary") return null;
	return { notice, ...target, name: habit.name };
}

async function write(
	store: LocalStore,
	user: string,
	expected: ReminderPreview,
	now: Clock,
	newId: () => string,
	active: Active,
	undoId?: string
): Promise<string | null> {
	if (!active()) return null;
	const at = now();
	const current = await preview(store, user, expected.notice, at, undoId);
	if (
		!current ||
		current.habitId !== expected.habitId ||
		current.date !== expected.date ||
		current.originDate !== expected.originDate ||
		current.name !== expected.name ||
		!active()
	)
		return null;
	let mutationId: string;
	if (undoId) {
		// The same transaction verified that sync has never claimed this item.
		// Sending completed:false could erase a different device's completion.
		await store.discard([undoId]);
		await store.setMeta("confirmed_reminder_mutation", null);
		mutationId = undoId;
	} else {
		const repo = createLocalRepository({
			store,
			remoteSettings: { getSettings: forbidden, updateSettings: forbidden },
			now: () => at,
			newId,
			onWrite: () => {},
		});
		await repo.setCompletion(current.habitId, current.date, true);
		const last = (await store.readOutbox()).at(-1)?.mutation;
		if (
			!last ||
			last.type !== "completion.set" ||
			!last.completed ||
			last.habit_id !== current.habitId ||
			last.date !== current.date
		)
			throw new Error("Reminder mutation missing");
		await store.setMeta("confirmed_reminder_date", current.date);
		mutationId = last.mutation_id;
		await store.setMeta("confirmed_reminder_mutation", mutationId);
	}
	const settings = await store.getSettings();
	const end = now();
	// Throw to roll back both writes if the session ended or the clock crossed a boundary.
	const timing =
		settings &&
		isReminderDue({
			nowMs: end,
			timeZone: settings.timezone,
			reminderTime: settings.reminder_time,
			lastReminderDate: null,
		});
	if (
		!active() ||
		end < at ||
		end >= current.notice.expires_at ||
		!timing?.due ||
		timing.today !== current.date
	)
		throw new Error("Reminder context expired");
	return mutationId;
}

export function createReminderActions(run: Run) {
	return {
		setReminderConfirmation: (
			user: string,
			enabled: boolean
		): Promise<boolean> =>
			run(async (store) => {
				if (!user || (await store.getMeta("user_id")) !== user) return false;
				await store.setMeta("reminder_confirmation", enabled ? "1" : null);
				return true;
			}),
		previewReminder: (
			user: string,
			notice: NotificationNotice,
			now: number
		): Promise<ReminderPreview | null> =>
			run((store) => preview(store, user, notice, now)),
		confirmReminder: (
			user: string,
			expected: ReminderPreview,
			now: Clock,
			newId: () => string,
			active: Active
		): Promise<string | null> =>
			run((store) => write(store, user, expected, now, newId, active)),
		undoReminder: (
			user: string,
			expected: ReminderPreview,
			mutationId: string,
			now: Clock,
			newId: () => string,
			active: Active
		): Promise<boolean> =>
			run(
				async (store) =>
					!!mutationId &&
					!!(await write(store, user, expected, now, newId, active, mutationId))
			),
	};
}
