import type { ReminderPreview } from "../../data/local/store.ts";
import { NotificationNotice } from "@habits/contracts";
import { notificationRevision } from "../../data/notification-revision.ts";
import {
	notificationSession,
	readNotificationBinding,
} from "../../data/push-registration.ts";
import type { Services } from "../../data/services.ts";

type Context = Pick<Services, "local" | "now"> & {
	auth: Pick<Services["auth"], "getCookie">;
};
type Content = {
	data?: Record<string, unknown>;
	title?: string | null;
	body?: string | null;
};
const generic = {
	title: "Habits",
	body: "Abra Hoje para conferir suas atividades.",
};

export function parseNotice(data: Record<string, unknown>) {
	if (
		typeof data.notice !== "string" ||
		data.notice.length > 1024 ||
		data.url !== "/day/hoje"
	)
		return null;
	try {
		const notice = NotificationNotice.parse(JSON.parse(data.notice));
		return notice.kind === data.kind ? notice : null;
	} catch {
		return null;
	}
}

/** The OS delivery and its default tap are independent of this in-app toast. */
export async function foregroundNotice(
	services: Context,
	content: Content,
	showTitles = true
): Promise<{ title: string; body?: string; preview?: ReminderPreview } | null> {
	const { local, auth } = services;
	const session = notificationSession(local);
	const revision = notificationRevision(local);
	const data = content.data ?? {};
	try {
		if (session.aborted || !(await auth.getCookie())) return null;
		const owner = await local.getMeta("user_id");
		if (!owner || session.aborted) return null;
		let message: Content = data.kind === "test" ? content : generic;
		let expiresAt: number | undefined;
		let preview: ReminderPreview | null = null;
		if ("notice" in data) {
			const notice = parseNotice(data);
			if (
				!notice ||
				(await readNotificationBinding(services)) !== notice.binding ||
				session.aborted
			)
				return null;
			const result = await local.claimPushNotice(owner, notice, services.now());
			if (
				!result ||
				(await readNotificationBinding(services)) !== notice.binding ||
				session.aborted ||
				services.now() >= notice.expires_at
			)
				return null;
			expiresAt = notice.expires_at;
			if (
				showTitles &&
				result !== "generic" &&
				(await local.getSettings())?.show_titles_in_notifications === true
			) {
				message = result;
				// Capture the target on receipt, never derive one later from a collective alert.
				if (notice.kind === "reminder" && notice.show_titles) {
					preview = await local
						.previewReminder(owner, notice, services.now())
						.catch(() => null);
				}
			}
		}
		if ((await local.getMeta("user_id")) !== owner || session.aborted)
			return null;
		if (
			expiresAt !== undefined &&
			(notificationRevision(local) !== revision || services.now() >= expiresAt)
		)
			return null;
		if ((message.body?.length ?? 0) > 240 || (message.title?.length ?? 0) > 120)
			return generic;
		return {
			title: message.title ?? "Habits",
			body: message.body ?? undefined,
			...(preview && { preview }),
		};
	} catch {
		// Unknown envelopes and unavailable storage must not expose a stale title.
		return null;
	}
}
