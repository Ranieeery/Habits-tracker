import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useRef, useState } from "react";
import { Text, View } from "react-native";
import { Button } from "@/ui/button.tsx";
import { FocusPressable } from "@/ui/focus-pressable.tsx";
import { usePalette } from "@/ui/theme.tsx";
import { formLabels, type FormMode } from "./form-display.ts";

// Both presentations keep their only submit button outside the scrolling fields.
// The ref invokes the latest validated draft without lifting the draft itself.
export function useHabitFooter(
	pending: boolean,
	editing: boolean,
	firstHabit = false
) {
	const submitRef = useRef<(() => void) | null>(null);
	const [mode, setMode] = useState<FormMode | null>(null);
	const { title, action } = formLabels(mode ?? "routine", editing, firstHabit);
	return {
		title,
		fields: { submitRef, onMode: setMode },
		footer: mode ? (
			<Button
				label={action}
				pending={pending}
				disabled={mode === "search"}
				onPress={() => submitRef.current?.()}
			/>
		) : null,
	};
}

export function FieldToggle({
	label,
	summary,
	expanded,
	onPress,
}: {
	label: string;
	summary: string;
	expanded: boolean;
	onPress: () => void;
}) {
	const palette = usePalette();
	return (
		<FocusPressable
			accessibilityRole="button"
			accessibilityLabel={label + ", " + summary}
			accessibilityState={{ expanded }}
			onPress={onPress}
			className="min-h-touch flex-row items-center gap-3 rounded-md border border-night-border-control bg-night-bg px-3 py-2 active:bg-night-surface-raised"
		>
			<View className="flex-1">
				<Text className="text-sm font-semibold text-night-muted">{label}</Text>
				<Text numberOfLines={2} className="text-base text-night-foreground">
					{summary}
				</Text>
			</View>
			<MaterialCommunityIcons
				accessible={false}
				name={expanded ? "chevron-up" : "chevron-down"}
				size={22}
				color={palette.accent.text}
			/>
		</FocusPressable>
	);
}
