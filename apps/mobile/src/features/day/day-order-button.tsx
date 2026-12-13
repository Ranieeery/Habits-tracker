import { MaterialCommunityIcons } from "@expo/vector-icons";
import { DAY_ORDER_LABELS, type DayOrder } from "@habits/core";
import { Text } from "react-native";
import { FocusPressable } from "@/ui/focus-pressable.tsx";
import { usePalette } from "@/ui/theme.tsx";

export function DayOrderButton({
	order,
	onChange,
}: {
	order: DayOrder;
	onChange: (next: DayOrder) => void;
}) {
	const palette = usePalette();
	const next = order === "pending" ? "custom" : "pending";
	return (
		<FocusPressable
			accessibilityRole="button"
			accessibilityLabel={`Ordem de hoje: ${DAY_ORDER_LABELS[order]}`}
			accessibilityHint={`Mudar para ${DAY_ORDER_LABELS[next]}`}
			onPress={() => onChange(next)}
			className="min-h-touch max-w-full flex-row items-center gap-2 self-start rounded-md px-1 active:bg-night-surface-raised"
		>
			<MaterialCommunityIcons
				name="sort-variant"
				size={18}
				color={palette.accent.text}
			/>
			<Text className="shrink text-sm font-semibold text-night-accent-text">
				{DAY_ORDER_LABELS[order]}
			</Text>
		</FocusPressable>
	);
}
