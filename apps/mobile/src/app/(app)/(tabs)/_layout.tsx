import { MaterialCommunityIcons } from "@expo/vector-icons";
import { usePalette } from "@/ui/theme.tsx";
import { Tabs } from "expo-router";
import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { withAlpha } from "@/lib/color.ts";
import type { IconName } from "@/ui/button.tsx";

/**
 * The active tab stands out by more than color (DESIGN.md "Navegação", like
 * the web's bottom bar): a pill behind its icon and a small bar on top.
 */
function tabIcon(name: IconName) {
	return function TabIcon({ focused }: { focused: boolean }) {
		const palette = usePalette();
		return (
			<View style={styles.slot}>
				{focused ? (
					<View
						style={[styles.bar, { backgroundColor: palette.accent.text }]}
					/>
				) : null}
				<View
					style={[
						styles.pill,
						focused && {
							backgroundColor: withAlpha(palette.accent.DEFAULT, 0.2),
						},
					]}
				>
					<MaterialCommunityIcons
						name={name}
						size={22}
						color={focused ? palette.accent.text : palette.muted}
					/>
				</View>
			</View>
		);
	};
}

/**
 * Bottom tabs, in the thumb's reach: Hoje (the daily action and expandable
 * annual map, opened first), Insights and Hábitos. The legacy `history` route
 * stays hidden (`href: null`) so deep links to `/history` still resolve to Hoje
 * with the map expanded. Ajustes is a stack screen behind the gear on each
 * tab's header. Tabs are peers: switching never slides.
 */
export default function TabsLayout() {
	const palette = usePalette();
	// The custom icon (pill and top bar) is taller than the default bar, so
	// the height follows the bottom safe area itself: labels never reach the
	// Android buttons or gesture bar.
	const insets = useSafeAreaInsets();
	return (
		<Tabs
			screenOptions={{
				headerShown: false,
				animation: "none",
				sceneStyle: { backgroundColor: palette.bg },
				tabBarStyle: {
					backgroundColor: palette.bg,
					borderTopColor: palette.border.DEFAULT,
					height: 64 + insets.bottom,
					paddingBottom: insets.bottom + 6,
				},
				tabBarItemStyle: { paddingTop: 4 },
				tabBarActiveTintColor: palette.accent.text,
				tabBarInactiveTintColor: palette.muted,
				tabBarLabelStyle: { fontSize: 12, fontWeight: "600" },
			}}
		>
			<Tabs.Screen
				name="index"
				options={{ title: "Hoje", tabBarIcon: tabIcon("calendar-check") }}
			/>
			<Tabs.Screen
				name="insights"
				options={{
					title: "Insights",
					tabBarIcon: tabIcon("chart-line"),
				}}
			/>
			<Tabs.Screen
				name="habits"
				options={{
					title: "Hábitos",
					tabBarIcon: tabIcon("format-list-checks"),
				}}
			/>
			<Tabs.Screen
				name="history"
				options={{
					href: null,
				}}
			/>
		</Tabs>
	);
}

const styles = StyleSheet.create({
	slot: { alignItems: "center" },
	bar: {
		position: "absolute",
		top: -8,
		width: 24,
		height: 3,
		borderRadius: 2,
	},
	pill: {
		width: 56,
		height: 28,
		borderRadius: 14,
		alignItems: "center",
		justifyContent: "center",
	},
});
