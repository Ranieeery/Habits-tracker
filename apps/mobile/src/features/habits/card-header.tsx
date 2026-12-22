import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useRef, useState, type ReactNode } from "react";
import {
	AccessibilityInfo,
	ActivityIndicator,
	ScrollView,
	Text,
	View,
} from "react-native";
import { BottomSheet } from "@/ui/bottom-sheet.tsx";
import { IconButton } from "@/ui/button.tsx";
import { FocusPressable } from "@/ui/focus-pressable.tsx";
import { PressableScale } from "@/ui/pressable-scale.tsx";
import { usePalette } from "@/ui/theme.tsx";
import { cardMenu, type CardActions } from "./card-model.ts";

/** The text and icon targets are siblings, so a chart tap never opens editing.
 * Reserve space only beside the name. Labels and schedules use the full width. */
export function CardHeader({
	name,
	label,
	hint,
	onPress,
	actions,
	edit,
	children,
}: {
	name: string;
	label: string;
	hint: string;
	onPress: () => void;
	actions: CardActions;
	edit?: { label: string; run: () => void };
	children?: ReactNode;
}) {
	const palette = usePalette();
	const [open, setOpen] = useState(false);
	const trigger = useRef<View>(null);
	const heading = useRef<View>(null);
	const options = cardMenu(actions, edit);
	const hasMenu = options.length > 0;
	function close() {
		setOpen(false);
		requestAnimationFrame(() => {
			const target = trigger.current;
			if (target) {
				target.focus();
				AccessibilityInfo.sendAccessibilityEvent(target, "focus");
			}
		});
	}
	return (
		<View>
			<PressableScale
				accessibilityRole="button"
				accessibilityLabel={label}
				accessibilityHint={hint}
				onPress={onPress}
				className="min-h-14 rounded-xl px-4 pb-3 pt-1 active:bg-night-surface-raised"
			>
				<View importantForAccessibility="no-hide-descendants">
					<View
						className={
							hasMenu && actions.evolution
								? "min-h-touch justify-center pr-24"
								: "min-h-touch justify-center pr-12"
						}
					>
						<Text className="text-base font-semibold text-night-foreground">
							{name}
						</Text>
					</View>
					{children}
				</View>
			</PressableScale>
			<View className="absolute right-1 top-1 flex-row items-center gap-1">
				{actions.evolution ? (
					<IconButton
						icon="chart-line"
						label={"Ver evolução de " + name}
						onPress={actions.evolution}
					/>
				) : null}
				{hasMenu ? (
					<FocusPressable
						ref={trigger}
						accessibilityRole="button"
						accessibilityLabel={"Mais ações de " + name}
						accessibilityState={{
							expanded: open,
							busy: !!actions.archive?.pending,
						}}
						className="size-touch items-center justify-center rounded-md active:bg-night-surface-raised"
						onPress={() => setOpen(true)}
					>
						{actions.archive?.pending ? (
							<ActivityIndicator color={palette.accent.text} />
						) : (
							<MaterialCommunityIcons
								name="dots-vertical"
								size={23}
								color={palette.muted}
							/>
						)}
					</FocusPressable>
				) : null}
			</View>
			{open ? (
				<BottomSheet
					visible
					title={name}
					titleRef={heading}
					onShow={() => {
						if (heading.current)
							AccessibilityInfo.sendAccessibilityEvent(
								heading.current,
								"focus"
							);
					}}
					onClose={close}
				>
					<ScrollView className="shrink" contentContainerClassName="gap-1">
						{options.map((option) => {
							const disabled = !!option.disabled;
							return (
								<FocusPressable
									key={option.label}
									accessibilityRole="button"
									accessibilityState={{ disabled }}
									disabled={disabled}
									className="min-h-touch flex-row items-center gap-3 rounded-lg px-2 py-3 active:bg-night-surface-raised"
									onPress={() => {
										setOpen(false);
										option.run();
									}}
								>
									<MaterialCommunityIcons
										name={option.icon}
										size={21}
										color={disabled ? palette.muted : palette.accent.text}
									/>
									<Text
										className={
											disabled
												? "flex-1 text-base text-night-muted"
												: "flex-1 text-base font-semibold text-night-foreground"
										}
									>
										{option.label}
									</Text>
								</FocusPressable>
							);
						})}
					</ScrollView>
				</BottomSheet>
			) : null}
		</View>
	);
}
