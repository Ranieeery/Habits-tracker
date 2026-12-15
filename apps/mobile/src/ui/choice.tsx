import { Text } from "react-native";
import { PressableScale } from "./pressable-scale.tsx";

/**
 * A toggle chip (44 dp target): a checkbox in a multi-choice group, a radio
 * in a single-choice one.
 */
export function Choice({
	label,
	accessibilityLabel,
	selected,
	role = "checkbox",
	disabled = false,
	onPress,
	className = "",
}: {
	label: string;
	accessibilityLabel?: string;
	selected: boolean;
	role?: "checkbox" | "radio";
	disabled?: boolean;
	onPress: () => void;
	className?: string;
}) {
	return (
		<PressableScale
			accessibilityRole={role}
			accessibilityLabel={accessibilityLabel ?? label}
			accessibilityState={
				role === "radio"
					? { checked: selected, selected, disabled }
					: { checked: selected, disabled }
			}
			disabled={disabled}
			onPress={onPress}
			className={`min-h-touch min-w-touch items-center justify-center rounded-md border-2 px-3 ${selected ? "border-night-accent-hover bg-night-accent" : "border-night-border-control bg-night-surface active:bg-night-surface-raised"} ${disabled ? "opacity-40" : ""} ${className}`}
		>
			<Text
				className={`text-base font-bold ${selected ? "text-night-accent-on" : "text-night-muted"}`}
			>
				{label}
			</Text>
		</PressableScale>
	);
}
