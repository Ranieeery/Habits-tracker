import { isClockSkewed } from "../../lib/sync-label.ts";
import type { ReminderPreview } from "../../data/local/store.ts";
import { notificationRevision } from "../../data/notification-revision.ts";
import {
	notificationSession,
	readNotificationBinding,
} from "../../data/push-registration.ts";
import type { Services } from "../../data/services.ts";

type Context = Pick<Services, "local" | "now" | "newId"> & {
	auth: Pick<Services["auth"], "getCookie">;
	sync: { getStatus(): { clockSkewMs: number | null } };
};

/** Only a user interaction inside the active app can reach the writer.
 * The preview is transient. An OS response by itself carries no command. */
export function createReminderReview(
	services: Context,
	preview: ReminderPreview,
	foreground: () => boolean
) {
	const { local, now, newId } = services;
	const session = notificationSession(local);
	const revision = notificationRevision(local);
	const active = () => !session.aborted && foreground();
	const reliable = () =>
		active() && !isClockSkewed(services.sync.getStatus().clockSkewMs);
	const current = () =>
		reliable() &&
		revision === notificationRevision(local) &&
		now() < preview.notice.expires_at;
	async function owner() {
		if (
			!active() ||
			(await readNotificationBinding(services)) !== preview.notice.binding
		)
			return null;
		const user = await local.getMeta("user_id");
		return active() ? user : null;
	}
	async function confirm() {
		const user = await owner();
		if (!user || !current()) return null;
		const id = await local.confirmReminder(user, preview, now, newId, current);
		if (!id) return null;
		return async () => {
			// Sync may have completed in the meantime. SQLite checks whether the
			// exact action is still reversible, including the occurrence's identity.
			if ((await owner()) !== user || !reliable()) return false;
			return local.undoReminder(user, preview, id, now, newId, reliable);
		};
	}
	return { preview, current, active, confirm, session };
}
export type ReminderReview = ReturnType<typeof createReminderReview>;
