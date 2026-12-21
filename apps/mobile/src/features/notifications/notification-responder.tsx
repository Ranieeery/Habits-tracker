import { foregroundNotice } from "./foreground.ts";
import { useServices } from "@/data/services.ts";
import { notificationSession } from "@/data/push-registration.ts";
import * as Notifications from "expo-notifications";
import { usePathname, useRouter } from "expo-router";
import { useEffect } from "react";
import { useSyncPushRegistration } from "@/data/push-hooks.ts";
import { notificationDestination } from "@/data/push-logic.ts";
import { useToday } from "@/data/today.ts";
import { useTodayState } from "@/features/today/today-state.tsx";
import { useToast } from "@/ui/toast.tsx";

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
	const router = useRouter();
	const openingWidget = usePathname() === "/widget-today";
	const toast = useToast();
	const { openExpandedHistory, returnToToday } = useTodayState();
	const today = useToday();
	useSyncPushRegistration();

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
		const received = Notifications.addNotificationReceivedListener(
			(notification) => {
				const session = notificationSession(services.local);
				void foregroundNotice(services, notification.request.content).then(
					(message) => {
						if (mounted && !session.aborted && message)
							toast("info", message.title, message.body);
					}
				);
			}
		);
		return () => {
			mounted = false;
			responses.remove();
			received.remove();
		};
	}, [
		services,
		openingWidget,
		openExpandedHistory,
		returnToToday,
		today,
		router,
		toast,
	]);

	return null;
}
