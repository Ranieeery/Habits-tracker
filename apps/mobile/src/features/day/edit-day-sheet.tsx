import type { CalendarDate } from "@habits/contracts";
import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Text, View } from "react-native";
import { formatShortDate } from "@/lib/format.ts";
import { BottomSheet } from "@/ui/bottom-sheet.tsx";
import { Button } from "@/ui/button.tsx";
import { useReducedMotion } from "@/ui/use-reduced-motion.ts";

/** Waits for the BottomSheet's slide before moving the screen reader's focus. */
const FOCUS_DELAY_MS = 350;

function focusLater(view: View | null, reduced: boolean) {
	return setTimeout(
		() => {
			if (view) AccessibilityInfo.sendAccessibilityEvent(view, "focus");
		},
		reduced ? 50 : FOCUS_DELAY_MS
	);
}

/**
 * The day screen's footer on a past day inside the backfill window. Locked:
 * "Editar este dia", which opens a bottom sheet asking for confirmation
 * (Cancelar gets the screen reader's focus; Android back and a tap outside
 * cancel). Unlocked: "Concluir edição" in the same place, so the thumb that
 * unlocked the day also locks it. Uses `BottomSheet` and respects
 * `useReducedMotion()`.
 */
export function EditDayFooter({
	date,
	unlocked,
	onUnlock,
	onLock,
}: {
	date: CalendarDate;
	unlocked: boolean;
	onUnlock: () => void;
	onLock: () => void;
}) {
	const reduced = useReducedMotion();
	const [confirming, setConfirming] = useState(false);
	const buttonRef = useRef<View>(null);
	const cancelRef = useRef<View>(null);
	const wasUnlocked = useRef(unlocked);

	// The footer button changed label: put the focus back on it.
	useEffect(() => {
		if (wasUnlocked.current === unlocked) return;
		wasUnlocked.current = unlocked;
		const timer = focusLater(buttonRef.current, reduced);
		return () => clearTimeout(timer);
	}, [unlocked, reduced]);

	const cancel = () => {
		setConfirming(false);
		focusLater(buttonRef.current, reduced);
	};

	if (unlocked) {
		return (
			<Button
				ref={buttonRef}
				variant="secondary"
				icon="lock-outline"
				label="Concluir edição"
				accessibilityHint="Volta a bloquear este dia"
				onPress={onLock}
				className="min-h-14"
			/>
		);
	}

	return (
		<>
			<Button
				ref={buttonRef}
				variant="outline"
				icon="pencil-outline"
				label="Editar este dia"
				accessibilityHint="Pede confirmação para alterar um dia que já passou"
				onPress={() => setConfirming(true)}
				className="min-h-14"
			/>
			<BottomSheet
				visible={confirming}
				title={`Editar o dia ${formatShortDate(date)}?`}
				onClose={cancel}
				onShow={() => focusLater(cancelRef.current, reduced)}
			>
				<Text className="text-base text-night-muted">
					Este dia já passou. Ao alterar, o mapa de hábitos e as sequências
					serão recalculados.
				</Text>
				{/* Cancelar comes first (and closest to the thumb's rest). */}
				<View className="gap-2 pt-1">
					<Button
						ref={cancelRef}
						variant="secondary"
						label="Cancelar"
						onPress={cancel}
						className="min-h-14"
					/>
					<Button
						label="Editar"
						onPress={() => {
							setConfirming(false);
							onUnlock();
						}}
						className="min-h-14"
					/>
				</View>
			</BottomSheet>
		</>
	);
}
