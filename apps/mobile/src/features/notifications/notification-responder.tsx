import {
	notificationRevision,
	observeNotifications,
	refreshNotifications,
} from "@/data/notification-revision.ts";
import { useReminderReview } from "./use-reminder-review.tsx";
import { AppState, Platform } from "react-native";
import { watchTray } from "./tray.ts";
import { foregroundNotice } from "./foreground.ts";
import { useServices } from "@/data/services.ts";
import { notificationSession } from "@/data/push-registration.ts";
import * as Notifications from "expo-notifications";
import { usePathname, useRouter } from "expo-router";
import { useEffect } from "react";
import { useSyncPushRegistration } from "@/data/push-hooks.ts";
import { notificationDestination } from "@/data/push-logic.ts";
import { useLoadedSettings, useToday } from "@/data/today.ts";
import { useTodayState } from "@/features/today/today-state.tsx";
import { useDismissToast, useToast } from "@/ui/toast.tsx";

// With the app open, a reminder only lands in the notification list (no
// banner, no sound); the app shows a discreet toast instead.
Notifications.setNotificationHandler({
	handleNotification: async () => ({
		shouldShowBanner: false,
		shouldShowList: true,
		shouldPlaySound: false,
		shouldSetBadge: false,
	}),
});

/** Ids of responses already handled (the last one survives remounts). */
const handled = new Set<string>();

/**
 * Mounted in the authenticated layout: registers this device for push, opens
 * the right screen when a notification is tapped (also when the tap launched
 * the app), and shows foreground notifications as a toast.
 */
export function NotificationResponder() {
	const services = useServices();
	const { start, dialog } = useReminderReview();
	const router = useRouter();
	const openingWidget = usePathname() === "/widget-today";
	const toast = useToast();
	const dismiss = useDismissToast();
	const {
		morning_digest_enabled,
		reminder_time,
		show_titles_in_notifications,
		timezone,
	} = useLoadedSettings();
	const { openExpandedHistory, returnToToday } = useTodayState();
	const today = useToday();
	useSyncPushRegistration();
	useEffect(() => {
		if (Platform.OS !== "android") return;
		const watcher = watchTray(services, {
			list: Notifications.getPresentedNotificationsAsync,
			dismiss: Notifications.dismissNotificationAsync,
		});
		const app = AppState.addEventListener("change", (state) => {
			if (state === "active") watcher.refresh();
		});
		return () => {
			app.remove();
			watcher.stop();
		};
	}, [
		services,
		today,
		timezone,
		morning_digest_enabled,
		reminder_time,
		show_titles_in_notifications,
	]);

	useEffect(() => {
		const open = (response: Notifications.NotificationResponse) => {
			const id = response.notification.request.identifier;
			if (handled.has(id)) return;
			handled.add(id);
			if (
				response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER
			) {
				return;
			}
			const path = notificationDestination(
				response.notification.request.content.data,
				{
					today: () => returnToToday(today),
					history: openExpandedHistory,
				}
			);
			// Typed routes cannot check a path that arrives at runtime.
			// navigate: "/" switches to the Hoje tab instead of stacking a copy.
			router.navigate(path as Parameters<typeof router.navigate>[0]);
		};

		// An earlier notification can still be cached on a cold widget launch.
		// Consume it before the redirect, but keep listening for new taps.
		const last = Notifications.getLastNotificationResponse();
		if (last) {
			if (openingWidget) handled.add(last.notification.request.identifier);
			else open(last);
		}
		const responses =
			Notifications.addNotificationResponseReceivedListener(open);
		let mounted = true;
		const session = notificationSession(services.local);
		let visible: { id: number; revision: number } | null = null;
		const clearNotice = () => {
			if (visible) dismiss(visible.id);
			visible = null;
		};
		const unsubscribe = observeNotifications(services.local, () => {
			if (visible && notificationRevision(services.local) !== visible.revision)
				clearNotice();
		});
		session.addEventListener("abort", clearNotice);
		const received = Notifications.addNotificationReceivedListener(
			(notification) => {
				refreshNotifications(services.local);
				const revision = notificationRevision(services.local);
				const content = notification.request.content;
				const kind = content.data?.kind;
				if (
					(kind === "digest" && !morning_digest_enabled) ||
					(kind === "reminder" && !reminder_time)
				)
					return;
				void foregroundNotice(
					services,
					content,
					show_titles_in_notifications
				).then((message) => {
					if (
						!mounted ||
						session.aborted ||
						!message ||
						revision !== notificationRevision(services.local)
					)
						return;
					const id = toast(
						"info",
						message.title,
						message.body,
						kind === "reminder"
							? {
									action: {
										label: "Revisar",
										onPress: () => {
											if (!mounted || session.aborted) return;
											start(
												revision === notificationRevision(services.local) &&
													show_titles_in_notifications
													? message.preview
													: undefined
											);
										},
									},
								}
							: undefined
					);
					visible = kind === "test" ? null : { id, revision };
				});
			}
		);
		return () => {
			mounted = false;
			unsubscribe();
			session.removeEventListener("abort", clearNotice);
			clearNotice();
			responses.remove();
			received.remove();
		};
	}, [
		services,
		start,
		dismiss,
		morning_digest_enabled,
		reminder_time,
		show_titles_in_notifications,
		timezone,
		openingWidget,
		openExpandedHistory,
		returnToToday,
		today,
		router,
		toast,
	]);

	return dialog;
}
