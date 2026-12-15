import { usePalette } from "@/ui/theme.tsx";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { Pressable, Text } from "react-native";
import { useSyncStatus } from "@/data/hooks.ts";
import { type SyncTone, syncLabel } from "@/lib/sync-label.ts";

/** Discreet sync state; opens the sync screen (status, failures). */
export function SyncIndicator() {
	const palette = usePalette();
	const router = useRouter();
	const status = useSyncStatus();
	const { tone, label, icon } = syncLabel(status);
	const toneColors: Record<SyncTone, string> = {
		ok: palette.muted,
		busy: palette.accent.text,
		pending: palette.accent.text,
		offline: palette.muted,
		danger: palette.danger.DEFAULT,
	};

	const color = toneColors[tone];

	return (
		<Pressable
			accessibilityRole="button"
			accessibilityLabel={`Sincronização: ${label}`}
			accessibilityHint="Abre os detalhes da sincronização"
			onPress={() => router.push("/sync")}
			hitSlop={8}
			className="min-h-touch flex-row items-center gap-1.5 self-start rounded-md px-2 active:bg-night-surface"
		>
			<MaterialCommunityIcons name={icon} size={16} color={color} />
			<Text style={{ color }} className="text-xs font-semibold">
				{label}
			</Text>
		</Pressable>
	);
}
