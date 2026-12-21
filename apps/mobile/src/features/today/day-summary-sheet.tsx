import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useEffect, useRef, useState } from "react";
import {
	AccessibilityInfo,
	ScrollView,
	Text,
	useWindowDimensions,
	type View,
} from "react-native";
import { useDaySummary } from "@/features/notifications/use-day-summary.ts";
import { BottomSheet } from "@/ui/bottom-sheet.tsx";
import { FocusPressable } from "@/ui/focus-pressable.tsx";
import { usePalette } from "@/ui/theme.tsx";

export function DaySummarySheet() {
	const summary = useDaySummary();
	// Unmount the dialog on loss of eligibility. A later sync must never reopen it.
	return summary ? <SummaryButton {...summary} /> : null;
}

function SummaryButton({
	title,
	body,
	pending,
	daily,
	overdue,
	weekly,
}: NonNullable<ReturnType<typeof useDaySummary>>) {
	const palette = usePalette();
	const { width, fontScale } = useWindowDimensions();
	const showLabel = width >= 380 * Math.max(fontScale, 1);
	const [open, setOpen] = useState(false);
	const trigger = useRef<View>(null);
	const heading = useRef<View>(null);
	const restore = useRef(false);
	useEffect(() => {
		if (open || !restore.current) return;
		const timer = setTimeout(() => {
			trigger.current?.focus();
			if (trigger.current)
				AccessibilityInfo.sendAccessibilityEvent(trigger.current, "focus");
			restore.current = false;
		}, 350);
		return () => clearTimeout(timer);
	}, [open]);
	return (
		<>
			<FocusPressable
				ref={trigger}
				accessibilityRole="button"
				accessibilityLabel={title}
				accessibilityState={{ expanded: open }}
				className="min-h-touch min-w-touch flex-row items-center justify-center gap-1.5 rounded-xl border border-night-border bg-night-surface px-2 active:bg-night-surface-raised"
				onPress={() => setOpen(true)}
			>
				<MaterialCommunityIcons
					name="weather-sunset-up"
					size={20}
					color={palette.accent.text}
				/>
				{showLabel ? (
					<Text className="text-sm font-semibold text-night-foreground">
						{title}
					</Text>
				) : null}
			</FocusPressable>
			{open ? (
				<BottomSheet
					title={title}
					titleRef={heading}
					visible
					onShow={() => {
						if (heading.current)
							AccessibilityInfo.sendAccessibilityEvent(
								heading.current,
								"focus"
							);
					}}
					onClose={() => {
						restore.current = true;
						setOpen(false);
					}}
				>
					<ScrollView className="shrink" contentContainerClassName="gap-3">
						<Text
							accessibilityLiveRegion="polite"
							className="text-base leading-6 text-night-foreground"
						>
							{body}
						</Text>
						<Text className="text-sm text-night-foreground">
							{`Pendências de hoje: ${daily}\nEm atraso: ${overdue}\nMetas semanais em andamento: ${weekly}`}
						</Text>
						{pending ? (
							<Text className="text-sm text-night-muted">
								Alterações pendentes de sincronização
							</Text>
						) : null}
					</ScrollView>
				</BottomSheet>
			) : null}
		</>
	);
}
