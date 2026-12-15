import { FocusPressable } from "@/ui/focus-pressable.tsx";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { usePalette } from "@/ui/theme.tsx";
import type { ComponentProps, Ref } from "react";
import { ActivityIndicator, Text, View } from "react-native";
import { PressableScale } from "./pressable-scale.tsx";

type Variant =
	| "primary"
	| "secondary"
	| "outline"
	| "ghost"
	| "danger"
	// A careful action (2.16.2: "Descartar"): the warning token, never red.
	| "careful";

const CONTAINER: Record<Variant, string> = {
	primary: "bg-night-accent active:bg-night-accent-hover",
	secondary:
		"border border-night-border-control bg-night-surface active:bg-night-surface-raised",
	outline: "border-2 border-night-accent active:bg-night-surface",
	ghost: "active:bg-night-surface",
	danger: "border border-night-danger active:bg-night-danger-surface",
	careful: "border border-night-warning active:bg-night-warning-surface",
};

// Text on the accent uses accent-on (4.7:1); the foreground would be 4.2:1.
const LABEL: Record<Variant, string> = {
	primary: "text-night-accent-on",
	secondary: "text-night-foreground",
	outline: "text-night-foreground",
	ghost: "text-night-muted",
	danger: "text-night-danger",
	careful: "text-night-warning",
};

export type IconName = ComponentProps<typeof MaterialCommunityIcons>["name"];

export function Button({
	label,
	onPress,
	variant = "primary",
	icon,
	pending = false,
	disabled = false,
	accessibilityHint,
	className = "",
	ref,
}: {
	label: string;
	onPress: () => void;
	variant?: Variant;
	icon?: IconName;
	pending?: boolean;
	disabled?: boolean;
	accessibilityHint?: string;
	className?: string;
	/** For giving the accessibility focus back (e.g. after a sheet closes). */
	ref?: Ref<View>;
}) {
	const palette = usePalette();
	const ICON_COLOR: Record<Variant, string> = {
		primary: palette.accent.on,
		secondary: palette.foreground,
		outline: palette.accent.text,
		ghost: palette.muted,
		danger: palette.danger.DEFAULT,
		careful: palette.warning.DEFAULT,
	};
	const inactive = disabled || pending;
	return (
		<PressableScale
			ref={ref}
			accessibilityRole="button"
			accessibilityLabel={label}
			accessibilityHint={accessibilityHint}
			accessibilityState={{ disabled: inactive, busy: pending }}
			disabled={inactive}
			onPress={onPress}
			className={`min-h-touch flex-row items-center justify-center gap-2 rounded-md px-5 py-3 ${CONTAINER[variant]} ${inactive ? "opacity-50" : ""} ${className}`}
		>
			{pending ? (
				<ActivityIndicator color={ICON_COLOR[variant]} size="small" />
			) : icon ? (
				<MaterialCommunityIcons
					name={icon}
					size={20}
					color={ICON_COLOR[variant]}
				/>
			) : null}
			<Text className={`text-base font-semibold ${LABEL[variant]}`}>
				{label}
			</Text>
		</PressableScale>
	);
}

/** Square icon-only button with a 44 dp target. */
export function IconButton({
	icon,
	label,
	disabled = false,
	onPress,
}: {
	icon: IconName;
	label: string;
	disabled?: boolean;
	onPress: () => void;
}) {
	const palette = usePalette();
	return (
		<FocusPressable
			accessibilityRole="button"
			accessibilityLabel={label}
			accessibilityState={{ disabled }}
			disabled={disabled}
			onPress={onPress}
			hitSlop={4}
			className={`size-touch items-center justify-center rounded-md active:bg-night-surface ${disabled ? "opacity-30" : ""}`}
		>
			<View>
				<MaterialCommunityIcons name={icon} size={24} color={palette.muted} />
			</View>
		</FocusPressable>
	);
}
