import { usePalette } from "@/ui/theme.tsx";
import { useFocusEffect } from "expo-router";
import { type ReactNode, type Ref, useCallback, useRef, useState } from "react";
import { RefreshControl, View } from "react-native";
import {
	KeyboardAwareScrollView,
	KeyboardStickyView,
	type KeyboardAwareScrollViewRef,
} from "react-native-keyboard-controller";
import {
	type Edge,
	SafeAreaView,
	useSafeAreaInsets,
} from "react-native-safe-area-context";
import { useToastAnchor } from "./toast.tsx";

/** What `scrollRef` points at (it has `scrollTo`). */
export type ScreenScroll = KeyboardAwareScrollViewRef;

/**
 * Scrolling page with safe-area padding. Focused inputs scroll above the
 * keyboard (Android is edge-to-edge, so `adjustResize` alone is not enough).
 * Tab screens pass `edges={["top"]}`; screens under a native header pass none.
 * `footer` stays fixed below the scroll area (never over the content), in
 * reach of the thumb. `background` is drawn behind everything (the heatmap's
 * glow) and never takes touches. While the screen is focused, its footer's
 * top is reported to the toast, which then sits above it (2.6.0).
 */
export function Screen({
	children,
	edges = ["top"],
	inTabs = false,
	onRefresh,
	refreshing = false,
	footer,
	keyboardFooter = false,
	background,
	scrollRef,
}: {
	children: ReactNode;
	edges?: Edge[];
	/** A tab screen: the tab bar already clears the bottom safe area. */
	inTabs?: boolean;
	onRefresh?: () => void;
	refreshing?: boolean;
	footer?: ReactNode;
	/** Keep this screen's action above the keyboard when entering a draft. */
	keyboardFooter?: boolean;
	background?: ReactNode;
	/** To scroll from the screen (e.g. back to the top after a filter). */
	scrollRef?: Ref<ScreenScroll>;
}) {
	const palette = usePalette();
	const insets = useSafeAreaInsets();
	const reportFooter = useToastAnchor();
	const [footerHeight, setFooterHeight] = useState(0);
	const FooterContainer = keyboardFooter ? KeyboardStickyView : View;
	const footerRef = useRef<View>(null);
	const focused = useRef(false);
	// Window coordinates (not onLayout's): the footer sits above the tab bar
	// on tabs and at the very bottom on stack screens, and the toast lives
	// at the root.
	const measureFooter = useCallback(() => {
		if (!focused.current) return;
		footerRef.current?.measureInWindow((_x, y) => reportFooter(y));
	}, [reportFooter]);
	useFocusEffect(
		useCallback(() => {
			focused.current = true;
			measureFooter();
			return () => {
				focused.current = false;
				reportFooter(null);
			};
		}, [measureFooter, reportFooter])
	);

	return (
		<SafeAreaView
			edges={edges}
			style={{ flex: 1, backgroundColor: palette.bg }}
		>
			{background}
			<KeyboardAwareScrollView
				ref={scrollRef}
				bottomOffset={24 + (keyboardFooter ? footerHeight : 0)}
				keyboardShouldPersistTaps="handled"
				refreshControl={
					onRefresh ? (
						<RefreshControl
							refreshing={refreshing}
							onRefresh={onRefresh}
							colors={[palette.accent.DEFAULT]}
							progressBackgroundColor={palette.surface.DEFAULT}
							tintColor={palette.accent.text}
						/>
					) : undefined
				}
			>
				<View className="gap-6 px-4 pt-4 pb-10">{children}</View>
			</KeyboardAwareScrollView>
			{footer ? (
				<FooterContainer
					{...(keyboardFooter ? { offset: { opened: insets.bottom } } : {})}
				>
					<View
						ref={footerRef}
						onLayout={(event) => {
							if (keyboardFooter)
								setFooterHeight(event.nativeEvent.layout.height);
							measureFooter();
						}}
						className="border-t border-night-border bg-night-bg px-4 pt-3"
						style={{
							paddingBottom:
								(inTabs || edges.includes("bottom") ? 0 : insets.bottom) + 12,
						}}
					>
						{footer}
					</View>
				</FooterContainer>
			) : null}
		</SafeAreaView>
	);
}
