import { NotificationNotice } from "@habits/contracts";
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

/** The OS delivery and its default tap are independent of this in-app toast. */
export async function foregroundNotice(services: Context, content: Content) {
	const { local, auth } = services;
	const session = notificationSession(local);
	const data = content.data ?? {};
	try {
		if (session.aborted || !(await auth.getCookie())) return null;
		const owner = await local.getMeta("user_id");
		if (!owner || session.aborted) return null;
		let allowText = false;
		if ("notice" in data) {
			if (
				typeof data.notice !== "string" ||
				data.notice.length > 1024 ||
				data.url !== "/day/hoje"
			)
				return null;
			const notice = NotificationNotice.parse(JSON.parse(data.notice));
			if (
				data.kind !== notice.kind ||
				(await readNotificationBinding(services)) !== notice.binding ||
				session.aborted
			)
				return null;
			const mode = await local.claimPushNotice(owner, notice, services.now());
			if (
				!mode ||
				(await readNotificationBinding(services)) !== notice.binding ||
				session.aborted ||
				services.now() >= notice.expires_at
			)
				return null;
			allowText =
				mode === "content" &&
				(await local.getSettings())?.show_titles_in_notifications === true;
		} else {
			// Legacy digests have no owner proof. Keep their text out of a new session.
			allowText = data.kind === "test" || data.kind === "reminder";
		}
		if ((await local.getMeta("user_id")) !== owner || session.aborted)
			return null;
		if (
			!allowText ||
			(content.body?.length ?? 0) > 240 ||
			(content.title?.length ?? 0) > 120
		)
			return generic;
		return {
			title: content.title ?? "Habits",
			body: content.body ?? undefined,
		};
	} catch {
		// Unknown envelopes and unavailable storage must not expose a stale title.
		return null;
	}
}
