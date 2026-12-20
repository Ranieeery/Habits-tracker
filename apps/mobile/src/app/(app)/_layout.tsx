import { ManagementMemoryProvider } from "@/features/habits/management-memory.tsx";
import { usePalette } from "@/ui/theme.tsx";
import { Stack } from "expo-router";
import { useEffect, useRef } from "react";
import { useServices } from "@/data/services.ts";
import { useToday, useUserTimeZone } from "@/data/today.ts";
import { useSession } from "@/data/hooks.ts";
import { NotificationResponder } from "@/features/notifications/notification-responder.tsx";
import { SettingsGate } from "@/features/settings/settings-gate.tsx";
import { InitialSyncGate } from "@/features/sync/initial-sync-gate.tsx";
import {
	TodayStateProvider,
	useTodayState,
} from "@/features/today/today-state.tsx";

/**
 * Resets in-memory Hoje UI state when the user signs out or switches accounts.
 */
function TodayStateSessionSync() {
	const session = useSession();
	const { widget } = useServices();
	const today = useToday();
	const zone = useUserTimeZone();
	useEffect(() => {
		widget.schedule();
	}, [widget, today, zone]);
	const { resetAll } = useTodayState();
	const lastUserId = useRef<string | null>(null);

	useEffect(() => {
		const data = session.data;
		if (!data) return;
		if (data.status !== "signed_in") {
			lastUserId.current = null;
			resetAll();
			return;
		}
		const userId = data.user?.id ?? null;
		if (
			userId !== null &&
			lastUserId.current !== null &&
			lastUserId.current !== userId
		) {
			resetAll();
		}
		if (userId !== null) {
			lastUserId.current = userId;
		}
	}, [session.data, resetAll]);

	return null;
}

/**
 * Authenticated area: syncs the device database (the first full download
 * blocks it), then needs the user's settings (time zone) to know "today".
 */
export default function AppLayout() {
	const palette = usePalette();
	return (
		<InitialSyncGate>
			<SettingsGate>
				<TodayStateProvider>
					<TodayStateSessionSync />
					<NotificationResponder />
					<ManagementMemoryProvider>
						<Stack
							screenOptions={{
								headerStyle: { backgroundColor: palette.bg },
								headerTintColor: palette.foreground,
								headerTitleStyle: { fontWeight: "700" },
								headerShadowVisible: false,
								contentStyle: { backgroundColor: palette.bg },
							}}
						>
							<Stack.Screen name="(tabs)" options={{ headerShown: false }} />
							<Stack.Screen
								name="widget-today"
								options={{ headerShown: false, animation: "none" }}
							/>
							<Stack.Screen name="day/[date]" options={{ title: "" }} />
							<Stack.Screen
								name="weekly-review"
								options={{ title: "Revisão semanal" }}
							/>
							<Stack.Screen
								name="habit/new"
								options={{ title: "Novo hábito", presentation: "modal" }}
							/>
							<Stack.Screen
								name="habit/[id]"
								options={{ title: "Editar hábito", presentation: "modal" }}
							/>
							<Stack.Screen
								name="habit/about/[id]"
								options={{ title: "Hábito" }}
							/>
							<Stack.Screen
								name="habit/evolution/[id]"
								options={{ title: "Evolução" }}
							/>
							<Stack.Screen name="settings" options={{ title: "Ajustes" }} />
							<Stack.Screen
								name="sync"
								options={{ title: "Sincronização", presentation: "modal" }}
							/>
						</Stack>
					</ManagementMemoryProvider>
				</TodayStateProvider>
			</SettingsGate>
		</InitialSyncGate>
	);
}
