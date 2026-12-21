import { MaterialCommunityIcons } from "@expo/vector-icons";
import { weeklyReorder } from "@habits/core";
import type { Habit, WeeklyRoutine } from "@habits/contracts";
import {
	useCallback,
	useEffect,
	useRef,
	useState,
	type ReactNode,
} from "react";
import {
	AccessibilityInfo,
	AppState,
	BackHandler,
	ScrollView,
	Text,
	View,
} from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import { useFocusEffect } from "expo-router";
import { useRecordWeekly, useReorderHabit } from "@/data/hooks.ts";
import { errorMessage, isUnauthorized } from "@/data/errors.ts";
import { useServices } from "@/data/services.ts";
import { IconButton } from "@/ui/button.tsx";
import { usePalette } from "@/ui/theme.tsx";
import { useToast } from "@/ui/toast.tsx";
import type { Weeks } from "../weekly/use-weeklies.ts";
import {
	dropIndex,
	edgeStep,
	orderVersion,
	type Bounds,
} from "./reorder-model.ts";

type Section = "daily" | "weekly";
type Drag = {
	section: Section;
	from: number;
	rows: Bounds[];
	startY: number;
	startX: number;
	x: number;
	y: number;
	to: number | null;
	frame: number;
};

type Translation = { translationX: number; translationY: number };
function DragHandle({
	selected,
	onStart,
	onUpdate,
	onFinalize,
}: {
	selected: boolean;
	onStart: (event: { x: number; y: number }) => void;
	onUpdate: (event: Translation) => void;
	onFinalize: (event: Translation, success: boolean) => void;
}) {
	const palette = usePalette();
	const pan = Gesture.Pan()
		.runOnJS(true)
		.activateAfterLongPress(320)
		.maxPointers(1)
		.onStart(onStart)
		.onUpdate(onUpdate)
		.onFinalize(onFinalize);
	return (
		<GestureDetector gesture={pan}>
			<View
				className="size-touch items-center justify-center"
				importantForAccessibility="no-hide-descendants"
			>
				<MaterialCommunityIcons
					name="drag-vertical"
					size={26}
					color={selected ? palette.accent.text : palette.muted}
				/>
			</View>
		</GestureDetector>
	);
}

export function ReorderList({
	daily,
	weekly,
	weeks,
	today,
	header,
	readOffset,
	onOffset,
	finish,
}: {
	daily: Habit[];
	weekly: WeeklyRoutine[];
	weeks: Weeks | undefined;
	today: string;
	header: ReactNode;
	readOffset: () => number;
	onOffset: (y: number) => void;
	finish: () => void;
}) {
	const scroll = useRef<ScrollView>(null);
	const offset = useRef(0);
	const restored = useRef(false);
	const viewport = useRef({ width: 0, height: 0, content: 0 });
	const positions = useRef(new Map<string, Bounds>());
	const labels = useRef(new Map<string, Text>());
	const drag = useRef<Drag | null>(null);
	const [preview, setPreview] = useState<Pick<
		Drag,
		"section" | "from" | "to"
	> | null>(null);
	const busy = useRef(false);
	const palette = usePalette();
	const toast = useToast();
	const { newId, now } = useServices();
	const record = useRecordWeekly();
	const { move } = useReorderHabit();
	const version = JSON.stringify([
		today,
		weeks?.user,
		weeks?.supported,
		weeks?.blocked,
		orderVersion(daily),
		orderVersion(weekly),
	]);
	const cancel = useCallback(() => {
		const d = drag.current;
		if (!d) return false;
		cancelAnimationFrame(d.frame);
		drag.current = null;
		setPreview(null);
		return true;
	}, []);
	useEffect(() => {
		if (cancel()) toast("error", "A lista mudou. Tente mover novamente.");
	}, [version, cancel, toast]);
	useFocusEffect(
		useCallback(() => {
			const back = BackHandler.addEventListener("hardwareBackPress", () => {
				if (!cancel()) finish();
				return true;
			});
			const state = AppState.addEventListener("change", (s) => {
				if (s !== "active") cancel();
			});
			return () => {
				back.remove();
				state.remove();
				cancel();
			};
		}, [cancel, finish])
	);

	async function commit(section: Section, from: number, to: number) {
		const items = section === "daily" ? daily : weekly;
		const item = items[from];
		if (!item || !items[to] || from === to || busy.current || drag.current)
			return;
		busy.current = true;
		try {
			if (section === "daily") await move(daily, item.id, to);
			else {
				if (!weeks?.supported || weeks.blocked.includes(item.id)) return;
				const changes = weeklyReorder(weekly, item.id, to, newId, now());
				if (changes.some((op) => weeks.blocked.includes(op.habit_id))) {
					toast("error", "Resolva o conflito semanal antes de mover.");
					return;
				}
				for (const mutation of changes)
					await record.mutateAsync({
						user: weeks.user,
						from: today,
						to: today,
						mutation,
					});
			}
			requestAnimationFrame(() => {
				const label = labels.current.get(item.id);
				if (!label) return;
				AccessibilityInfo.sendAccessibilityEvent(label, "focus");
				AccessibilityInfo.announceForAccessibility(
					item.name + ", posição " + (to + 1) + " de " + items.length
				);
			});
		} catch (error) {
			if (!isUnauthorized(error))
				toast("error", "Não foi possível mover o hábito", errorMessage(error));
		} finally {
			busy.current = false;
		}
	}

	function update(d: Drag) {
		const { width, height } = viewport.current;
		const next =
			d.x < 0 || d.x > width || d.y < 0 || d.y > height
				? null
				: dropIndex(d.rows, d.from, d.y + offset.current);
		if (next !== d.to) {
			d.to = next;
			setPreview({ section: d.section, from: d.from, to: next });
		}
	}
	function tick() {
		const d = drag.current;
		if (!d) return;
		const { height, content } = viewport.current;
		const step =
			d.to === null || Math.abs(d.y - d.startY) < 4 ? 0 : edgeStep(d.y, height);
		if (step) {
			const target = Math.max(
				0,
				Math.min(content - height, offset.current + step)
			);
			if (
				target !== offset.current &&
				dropIndex(d.rows, d.from, d.y + target) !== null
			) {
				offset.current = target;
				scroll.current?.scrollTo({ y: target, animated: false });
				update(d);
			}
		}
		d.frame = requestAnimationFrame(tick);
	}

	function group(section: Section, items: (Habit | WeeklyRoutine)[]) {
		return items.map((item, from) => {
			const blocked =
				section === "weekly" &&
				(!weeks?.supported || weeks.blocked.includes(item.id));
			const selected = preview?.section === section && preview.from === from;
			const marker =
				preview?.section === section &&
				preview.to === from &&
				preview.from !== from;

			return (
				<View
					key={item.id}
					onLayout={({ nativeEvent: { layout } }) =>
						positions.current.set(item.id, layout)
					}
					className="py-1"
				>
					<View
						className={
							selected
								? "flex-row items-center rounded-xl border border-night-accent bg-night-surface-raised py-2"
								: "flex-row items-center rounded-xl border border-night-border bg-night-surface py-2"
						}
					>
						{items.length > 1 && !blocked ? (
							<DragHandle
								selected={selected}
								onStart={(e) => {
									if (busy.current || drag.current) return;
									const rows = items.map((i) => positions.current.get(i.id));
									if (!rows.every((r): r is Bounds => !!r)) return;
									const row = rows[from]!;
									// The handle is centered vertically and is the first 44 dp of the card.
									const startY =
										row.y + row.height / 2 + e.y - 22 - offset.current;
									const startX = 16 + 1 + e.x;
									drag.current = {
										section,
										from,
										rows,
										startX,
										startY,
										x: startX,
										y: startY,
										to: from,
										frame: requestAnimationFrame(tick),
									};
									setPreview({ section, from, to: from });
								}}
								onUpdate={(e) => {
									const d = drag.current;
									if (!d || d.from !== from || d.section !== section) return;
									d.x = d.startX + e.translationX;
									d.y = d.startY + e.translationY;
									update(d);
								}}
								onFinalize={(e, success) => {
									const d = drag.current;
									if (!d || d.from !== from || d.section !== section) return;
									d.x = d.startX + e.translationX;
									d.y = d.startY + e.translationY;
									update(d);
									cancel();
									if (success && d.to !== null)
										void commit(section, from, d.to);
								}}
							/>
						) : null}
						<Text
							ref={(node) => {
								if (node) labels.current.set(item.id, node);
								else labels.current.delete(item.id);
							}}
							accessible
							className="flex-1 px-2 text-base font-semibold text-night-foreground"
						>
							{item.name}
							{blocked ? " · Verifique a sincronização" : ""}
						</Text>
						{items.length > 1 && !blocked ? (
							<>
								<IconButton
									icon="arrow-up"
									label={"Subir " + item.name}
									disabled={from === 0}
									onPress={() => void commit(section, from, from - 1)}
								/>
								<IconButton
									icon="arrow-down"
									label={"Descer " + item.name}
									disabled={from === items.length - 1}
									onPress={() => void commit(section, from, from + 1)}
								/>
							</>
						) : null}
					</View>
					{marker ? (
						<View
							pointerEvents="none"
							style={{
								position: "absolute",
								left: 0,
								right: 0,
								height: 3,
								backgroundColor: palette.accent.DEFAULT,
								...(preview.from < from ? { bottom: 0 } : { top: 0 }),
							}}
						/>
					) : null}
				</View>
			);
		});
	}

	return (
		<ScrollView
			ref={scroll}
			scrollEnabled={!preview}
			scrollEventThrottle={16}
			onLayout={({ nativeEvent: { layout } }) => {
				if (
					viewport.current.width !== layout.width ||
					viewport.current.height !== layout.height
				)
					cancel();
				viewport.current.width = layout.width;
				viewport.current.height = layout.height;
			}}
			onContentSizeChange={(_, height) => {
				viewport.current.content = height;
				if (!restored.current) {
					restored.current = true;
					offset.current = readOffset();
					scroll.current?.scrollTo({ y: offset.current, animated: false });
				}
			}}
			onScroll={(e) => {
				offset.current = e.nativeEvent.contentOffset.y;
				onOffset(offset.current);
			}}
			contentContainerStyle={{
				paddingHorizontal: 16,
				paddingTop: 16,
				paddingBottom: 40,
			}}
		>
			{header}
			{group("daily", daily)}
			{weekly.length ? (
				<Text
					accessibilityRole="header"
					className="py-3 text-lg font-bold text-night-foreground"
				>
					Metas semanais
				</Text>
			) : null}
			{group("weekly", weekly)}
		</ScrollView>
	);
}
