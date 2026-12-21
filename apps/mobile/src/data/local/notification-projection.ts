import { UserSettings } from "@habits/contracts";
import {
	notificationDecision,
	todayIn,
	type NotificationInput,
} from "@habits/core";
import type { LocalStore } from "./store.ts";

export type LocalNotificationInput = Pick<
	NotificationInput,
	"kind" | "date" | "nowMs" | "allowCompletion"
>;
export type LocalNotification = ReturnType<typeof notificationDecision> & {
	pending?: boolean;
};

function forbidden(): never {
	throw new Error("Notification projection cannot allocate IDs");
}

/** The caller binds all reads to one read-only transaction. Use the bounded
 * occurrence snapshot, which replays each queue once and already validates
 * the daily, weekly and organization cursors before combining their facts. */
export async function projectNotification(
	store: LocalStore,
	user: string,
	input: LocalNotificationInput
): Promise<LocalNotification | null> {
	const parsed = UserSettings.safeParse(await store.getSettings());
	if (!parsed.success) return null;
	const settings = parsed.data;
	const today = todayIn(settings.timezone, input.nowMs);
	if (input.kind === "test" || input.date !== today)
		return notificationDecision({ ...input, settings, state: "ready" });
	const snapshot = await store.readInsightRange(
		user,
		{ from: today, to: today },
		input.nowMs,
		forbidden
	);
	if (snapshot.status !== "ready" || snapshot.conflicts) {
		return notificationDecision({
			...input,
			settings,
			state: snapshot.status === "ready" ? "conflict" : "incomplete",
		});
	}
	return {
		pending: snapshot.pending,
		...notificationDecision({
			...input,
			settings,
			state: snapshot.pending ? "pending" : "ready",
			facts: snapshot.facts,
		}),
	};
}
