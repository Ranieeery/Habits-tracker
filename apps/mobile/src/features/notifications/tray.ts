import type { NotificationNotice } from "@habits/contracts";
import { isClockSkewed } from "../../lib/sync-label.ts";
import {
	notificationRevision,
	observeNotifications,
} from "../../data/notification-revision.ts";
import {
	notificationSession,
	readNotificationBinding,
	onBindingReleased,
} from "../../data/push-registration.ts";
import type { Services } from "../../data/services.ts";
import { parseNotice } from "./foreground.ts";

type Context = Pick<Services, "local" | "now"> & {
	auth: Pick<Services["auth"], "getCookie">;
	sync: { getStatus(): { clockSkewMs: number | null } };
};
type Entry = {
	request: { identifier: string; content: { data?: Record<string, unknown> } };
};
type Tray = {
	list(): Promise<readonly Entry[]>;
	dismiss(id: string): Promise<void>;
};

// Only inspect our versioned envelopes. In particular, Expo's synthetic URI
// for foreign notifications can address an unrelated native tag/id pair.
function candidate(entries: readonly Entry[], id: string) {
	if (!id?.trim() || /^expo-notifications:/i.test(id)) return null;
	const matches = entries.filter((e) => e.request.identifier === id);
	if (matches.length !== 1) return null;
	const data = matches[0]?.request.content.data;
	if (!data) return null;
	const notice = parseNotice(data);
	return notice && { notice, raw: data.notice };
}

async function withdraw(
	tray: Tray,
	binding: string,
	guard?: {
		eligible(notice: NotificationNotice): Promise<boolean>;
		current(): boolean;
		authorized(): Promise<boolean>;
	}
) {
	const entries = await tray.list();
	for (const {
		request: { identifier: id },
	} of entries) {
		if (guard && !guard.current()) return;
		const item = candidate(entries, id);
		if (!item || item.notice.binding !== binding) continue;
		try {
			if (guard && (!(await guard.eligible(item.notice)) || !guard.current()))
				continue;
			// A swipe, tap or replacement may have occurred during the SQLite read.
			if (
				candidate(await tray.list(), id)?.raw === item.raw &&
				(!guard ||
					(guard.current() && (await guard.authorized()) && guard.current()))
			)
				await tray.dismiss(id);
		} catch {
			// A missing entry or a failed read must not affect other notifications.
		}
	}
}

export async function reconcileTray(
	services: Context,
	tray: Tray,
	active = () => true
) {
	const { local } = services;
	const session = notificationSession(local);
	const revision = notificationRevision(local);
	const current = () =>
		active() &&
		!session.aborted &&
		revision === notificationRevision(local) &&
		!isClockSkewed(services.sync.getStatus().clockSkewMs);
	try {
		if (!current()) return;
		const owner = await local.getMeta("user_id");
		const binding = await readNotificationBinding(services);
		if (!owner || !binding || !current()) return;
		await withdraw(tray, binding, {
			eligible: (notice) =>
				local.shouldDismissNotice(owner, notice, services.now()),
			current,
			authorized: async () =>
				(await readNotificationBinding(services)) === binding &&
				(await local.getMeta("user_id")) === owner,
		});
	} catch {
		// Native enumeration and storage can be unavailable during startup.
	}
}

export function watchTray(services: Context, tray: Tray) {
	let generation = 0;
	let timer: ReturnType<typeof setTimeout> | undefined;
	const refresh = () => {
		const ticket = ++generation;
		clearTimeout(timer);
		timer = setTimeout(
			() => void reconcileTray(services, tray, () => generation === ticket),
			250
		);
	};
	const unsubscribe = observeNotifications(services.local, refresh);
	const detach = onBindingReleased(services.local, (binding) => {
		// Session invalidation has already stopped normal reads. Only the outgoing
		// installation may be cleared, even if a new account is already signing in.
		void withdraw(tray, binding).catch(() => undefined);
	});
	refresh();
	return {
		refresh,
		stop() {
			generation++;
			clearTimeout(timer);
			unsubscribe();
			detach();
		},
	};
}
