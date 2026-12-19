import type { ThemeColors } from "@habits/design-tokens";
import type { CalendarDate } from "@habits/contracts";
import type { GridCell, GridWeek, YearGrid } from "@habits/core";
import { heatmapState, monthLabels } from "@habits/core";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import {
	type AccessibilityActionEvent,
	type LayoutChangeEvent,
	type NativeScrollEvent,
	type NativeSyntheticEvent,
	FlatList,
	type GestureResponderEvent,
	Pressable,
	StyleSheet,
	Text,
	useWindowDimensions,
	View,
} from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
	cancelAnimation,
	Easing,
	type SharedValue,
	useAnimatedStyle,
	useSharedValue,
	withTiming,
} from "react-native-reanimated";
import { withAlpha } from "@/lib/color.ts";
import { monthShortName, weekdayInitial } from "@/lib/format.ts";
import { usePalette } from "@/ui/theme.tsx";
import { pulse, release } from "@/ui/motion.ts";
import { useReducedMotion } from "@/ui/use-reduced-motion.ts";
import { BUBBLE_WIDTH, DayPreviewBubble } from "./day-preview-bubble.tsx";
import {
	bubbleLeft,
	CELL_PITCH,
	CELL_SIZE,
	canOpen,
	cellAt,
	dayIndexAt,
	dayValue,
	defaultDayIndex,
	GRID_HEIGHT,
	type GridPoint,
	hasGlow,
	initialWeekIndex,
	revealWeek,
	levelFill,
	MONTH_ROW_HEIGHT,
	previewLines,
	stepDay,
	SWEEP_CELL_MS,
	sweepDelay,
	sweepDuration,
	visibleWeekCount,
	WEEKDAY_COLUMN_WIDTH,
	weekLabel,
	weekSignature,
} from "./heatmap-layout.ts";

/** Horizontal padding of the screen around the grid. */
const SCREEN_PADDING = 16;
/** Tiny grid labels may grow with the system font, but not past the slot. */
const LABEL_MAX_SCALE = 1.25;
/** How long a finger holds a square before its preview shows (2.10.0). */
const PREVIEW_HOLD_MS = 300;

/**
 * GitHub-style year grid for one hand: one column per week (Sunday on top),
 * 28 dp days in 32 dp slots, scrolling horizontally and opening on the
 * current week. Each week is one touch target and one accessibility element
 * (53, not 365): a tap opens the day under the finger (highlighted while
 * pressed); TalkBack reads the week, swipes up/down pick a day and a double
 * tap opens it. Holding a square (2.10.0) shows its date and result in a
 * bubble, like the web's hover tooltip; sliding the finger moves it to
 * other days (the list does not scroll meanwhile) and lifting it only
 * closes the bubble. The preview days (2.14.0) take part in all of this
 * through `canOpen`: dashed squares that open their read-only day.
 */
export function HeatmapGrid({
	grid,
	label,
	filtered = false,
	selectedDate = null,
	initialScrollOffset = null,
	onScrollOffsetChange,
	onOpenDay,
}: {
	grid: YearGrid;
	label: string;
	/** The history shows one habit: the preview says "Feito"/"Não feito". */
	filtered?: boolean;
	/** Selected date in Hoje (gets `palette.accent.text` ring when not today). */
	selectedDate?: CalendarDate | null;
	/** Restored horizontal scroll offset for this year, if already scrolled. */
	initialScrollOffset?: number | null;
	onScrollOffsetChange?: (offset: number) => void;
	onOpenDay: (cell: GridCell) => void;
}) {
	const palette = usePalette();
	const paint = useMemo(() => cellStyles(palette), [palette]);
	const { width } = useWindowDimensions();
	const viewport = width - SCREEN_PADDING * 2 - WEEKDAY_COLUMN_WIDTH;
	const visibleWeeks = visibleWeekCount(viewport);
	const selectedWeek = grid.weeks.findIndex((week) =>
		week.days.some((day) => day.shown && day.date === selectedDate)
	);
	const target = selectedWeek < 0 ? grid.today_week_index : selectedWeek;
	const initialIndex = initialWeekIndex({
		todayWeekIndex: target,
		weekCount: grid.weeks.length,
		visibleWeeks,
	});
	const hasRestoredOffset = initialScrollOffset !== null;
	const sweepFrom = grid.today_week_index ?? grid.weeks.length - 1;
	const reduced = useReducedMotion();
	const sweep = useSweep(
		grid.year,
		grid.weeks.length,
		sweepFrom,
		reduced || hasRestoredOffset
	);
	const labels = useMemo(() => {
		const byWeek = new Map<number, string>();
		for (const label of monthLabels(grid)) {
			byWeek.set(label.week_index, monthShortName(label.month));
		}
		return byWeek;
	}, [grid]);

	// Day preview: the day under a holding finger, from the list's offset.
	const flatListRef = useRef<FlatList<GridWeek>>(null);

	const onScrollOffsetChangeRef = useRef(onScrollOffsetChange);
	useEffect(() => {
		onScrollOffsetChangeRef.current = onScrollOffsetChange;
	}, [onScrollOffsetChange]);
	const scrollX = useSharedValue(
		hasRestoredOffset ? initialScrollOffset : initialIndex * CELL_PITCH
	);
	const [preview, setPreview] = useState<Preview | null>(null);
	// The whole hold, also while the finger is over a day without a preview
	// (future, outside the year): the list must not start scrolling then.
	const [holding, setHolding] = useState(false);
	const [rowWidth, setRowWidth] = useState(0);
	const weeks = grid.weeks;
	const firstLayout = useRef(true);
	const restoredOffset = useRef(initialScrollOffset);
	useEffect(() => {
		if (!rowWidth) return;
		const width = rowWidth - WEEKDAY_COLUMN_WIDTH;
		const restored = firstLayout.current && restoredOffset.current !== null;
		const offset = restored ? restoredOffset.current! : scrollX.get();
		const next = revealWeek(
			restored ? null : target,
			offset,
			width,
			weeks.length
		);
		firstLayout.current = false;
		if (restored || next !== offset) {
			scrollX.set(next);
			flatListRef.current?.scrollToOffset({ offset: next, animated: false });
			onScrollOffsetChangeRef.current?.(next);
		}
	}, [rowWidth, scrollX, target, weeks.length, selectedDate]);

	// Updates only when the finger reaches another day (or leaves the days).
	const track = (x: number, y: number) => {
		const point = cellAt(x, y, scrollX.get(), weeks);
		setPreview((current) => {
			if (point === null) return null;
			if (
				current?.weekIndex === point.weekIndex &&
				current.dayIndex === point.dayIndex
			) {
				return current;
			}
			// The list cannot scroll while previewing: the offset stays valid.
			return { ...point, scrollX: scrollX.get() };
		});
	};
	const holdGesture = Gesture.Pan()
		.runOnJS(true)
		.activateAfterLongPress(PREVIEW_HOLD_MS)
		.onStart((event) => {
			sweep.finish();
			setHolding(true);
			track(event.x, event.y);
		})
		.onUpdate((event) => track(event.x, event.y))
		.onFinalize(() => {
			setHolding(false);
			setPreview(null);
		});
	const previewCell = preview
		? weeks[preview.weekIndex]?.days[preview.dayIndex]
		: undefined;

	return (
		<View
			className="flex-row"
			style={{ height: GRID_HEIGHT }}
			onLayout={(event: LayoutChangeEvent) =>
				setRowWidth(event.nativeEvent.layout.width)
			}
		>
			<WeekdayLabels />
			<GestureDetector gesture={holdGesture}>
				<View style={styles.list}>
					<FlatList
						ref={flatListRef}
						// A new list per year, so initialScrollIndex / restored offset applies per year.
						key={grid.year}
						horizontal
						data={grid.weeks}
						keyExtractor={(week) => week.start}
						renderItem={({ item, index }) => (
							<WeekColumn
								paint={paint}
								week={item}
								delay={sweepDelay(index, sweepFrom)}
								monthLabel={labels.get(index)}
								elapsed={sweep.elapsed}
								reduced={reduced}
								selectedDate={selectedDate}
								onTouch={sweep.finish}
								onOpenDay={onOpenDay}
								previewDay={
									preview?.weekIndex === index ? preview.dayIndex : null
								}
							/>
						)}
						extraData={{ preview, selectedDate, paint }}
						getItemLayout={(_, index) => ({
							length: CELL_PITCH,
							offset: CELL_PITCH * index,
							index,
						})}
						initialScrollIndex={hasRestoredOffset ? undefined : initialIndex}
						contentOffset={
							hasRestoredOffset ? { x: initialScrollOffset, y: 0 } : undefined
						}
						initialNumToRender={visibleWeeks + 2}
						maxToRenderPerBatch={8}
						windowSize={5}
						onScrollBeginDrag={() => {
							sweep.finish();
						}}
						onScroll={(event: NativeSyntheticEvent<NativeScrollEvent>) => {
							const x = event.nativeEvent.contentOffset.x;
							scrollX.set(x);
						}}
						onScrollEndDrag={(
							event: NativeSyntheticEvent<NativeScrollEvent>
						) => {
							onScrollOffsetChangeRef.current?.(
								event.nativeEvent.contentOffset.x
							);
						}}
						onMomentumScrollEnd={(
							event: NativeSyntheticEvent<NativeScrollEvent>
						) => {
							onScrollOffsetChangeRef.current?.(
								event.nativeEvent.contentOffset.x
							);
						}}
						scrollEventThrottle={16}
						// Holding a square sweeps days instead of scrolling.
						scrollEnabled={!holding}
						showsHorizontalScrollIndicator={false}
						accessibilityLabel={`Mapa de hábitos de ${label}`}
					/>
				</View>
			</GestureDetector>
			{preview && previewCell ? (
				<PreviewOverlay
					point={preview}
					cell={previewCell}
					filtered={filtered}
					rowWidth={rowWidth}
				/>
			) : null}
		</View>
	);
}

/** The previewed day and the list's offset when it was found. */
interface Preview extends GridPoint {
	scrollX: number;
}

/** The bubble over the held square, in the grid row's coordinates. */
function PreviewOverlay({
	point,
	cell,
	filtered,
	rowWidth,
}: {
	point: Preview;
	cell: GridCell;
	filtered: boolean;
	rowWidth: number;
}) {
	const { title, detail } = previewLines(cell, { filtered });
	const centerX =
		WEEKDAY_COLUMN_WIDTH +
		point.weekIndex * CELL_PITCH -
		point.scrollX +
		CELL_PITCH / 2;
	const left = bubbleLeft(centerX, BUBBLE_WIDTH, rowWidth);
	const squareTop = MONTH_ROW_HEIGHT + point.dayIndex * CELL_PITCH + SLOT_INSET;
	return (
		<DayPreviewBubble
			title={title}
			detail={detail}
			left={left}
			arrowX={centerX}
			squareTop={squareTop}
			containerHeight={GRID_HEIGHT}
		/>
	);
}

/**
 * Entrance sweep (DESIGN.md "Movimento"): one clock on the UI thread from 0
 * to the end; each column derives its own fade from it. Once per year shown,
 * finished at once by any touch or scroll, absent with reduced motion.
 */
function useSweep(
	year: number,
	weekCount: number,
	from: number,
	reduced: boolean
) {
	const total = sweepDuration(weekCount, from);
	const elapsed = useSharedValue(reduced ? total : 0);
	const ran = useRef<number | null>(null);
	useEffect(() => {
		if (reduced) {
			cancelAnimation(elapsed);
			elapsed.set(total);
			return;
		}
		if (ran.current === year) return;
		ran.current = year;
		elapsed.set(0);
		elapsed.set(withTiming(total, { duration: total, easing: Easing.linear }));
	}, [year, total, reduced, elapsed]);
	const finish = () => {
		cancelAnimation(elapsed);
		elapsed.set(total);
	};
	return { elapsed, finish };
}

function WeekdayLabels() {
	return (
		<View
			importantForAccessibility="no-hide-descendants"
			style={{ width: WEEKDAY_COLUMN_WIDTH, paddingTop: MONTH_ROW_HEIGHT }}
		>
			{[0, 1, 2, 3, 4, 5, 6].map((weekday) => (
				<View
					key={weekday}
					style={{ height: CELL_PITCH }}
					className="justify-center"
				>
					<Text
						maxFontSizeMultiplier={LABEL_MAX_SCALE}
						className="text-xs font-medium text-night-subtle"
					>
						{weekdayInitial(weekday)}
					</Text>
				</View>
			))}
		</View>
	);
}

interface WeekColumnProps {
	paint: ReturnType<typeof cellStyles>;
	week: GridWeek;
	delay: number;
	monthLabel: string | undefined;
	elapsed: SharedValue<number>;
	reduced: boolean;
	selectedDate: CalendarDate | null;
	onTouch: () => void;
	onOpenDay: (cell: GridCell) => void;
	/** The day of this week under a holding finger (day preview), if any. */
	previewDay: number | null;
}

function selectedInWeek(
	week: GridWeek,
	date: CalendarDate | null | undefined
): CalendarDate | null {
	if (!date) return null;
	return week.days.some((day) => day.date === date) ? date : null;
}

const WeekColumn = memo(
	function WeekColumn({
		paint,
		week,
		delay,
		monthLabel,
		elapsed,
		reduced,
		selectedDate,
		onTouch,
		onOpenDay,
		previewDay,
	}: WeekColumnProps) {
		const [focused, setFocused] = useState(false);
		const [pressed, setPressed] = useState<number | null>(null);
		// The day a screen reader is on (swipe up/down changes it).
		const [adjusted, setChosen] = useState(() =>
			defaultDayIndex(week, selectedDate)
		);
		const chosen = canOpen(week.days[adjusted])
			? adjusted
			: defaultDayIndex(week, selectedDate);
		const openable = week.days.some((day) => canOpen(day));

		const fade = useAnimatedStyle(() => {
			const t = Math.min(
				1,
				Math.max(0, (elapsed.get() - delay) / SWEEP_CELL_MS)
			);
			return { opacity: t, transform: [{ translateY: (1 - t) * 4 }] };
		});

		const at = (event: GestureResponderEvent) => {
			const index = dayIndexAt(event.nativeEvent.locationY);
			return index !== null && canOpen(week.days[index]) ? index : null;
		};
		const open = (index: number | null) => {
			const cell = index === null ? undefined : week.days[index];
			if (cell && canOpen(cell)) onOpenDay(cell);
		};
		const onAccessibilityAction = (event: AccessibilityActionEvent) => {
			const action = event.nativeEvent.actionName;
			if (action === "increment") setChosen(stepDay(week, chosen, 1));
			else if (action === "decrement") setChosen(stepDay(week, chosen, -1));
			else if (action === "activate") open(chosen);
		};

		return (
			<Pressable
				accessible
				accessibilityRole="adjustable"
				accessibilityLabel={weekLabel(week)}
				accessibilityValue={{ text: dayValue(week, chosen) }}
				accessibilityHint={
					openable
						? "Deslize para cima ou para baixo para escolher o dia; toque duas vezes para abrir"
						: undefined
				}
				accessibilityState={{ disabled: !openable }}
				accessibilityActions={[
					{ name: "increment" },
					{ name: "decrement" },
					{ name: "activate" },
				]}
				onAccessibilityAction={onAccessibilityAction}
				disabled={!openable}
				onPressIn={(event) => {
					onTouch();
					setPressed(at(event));
				}}
				onPressOut={() => setPressed(null)}
				onPress={(event) => open(at(event))}
				// A hold is a preview (the grid's gesture): lifting the finger
				// after it never opens the day.
				onLongPress={() => setPressed(null)}
				onFocus={() => setFocused(true)}
				onBlur={() => setFocused(false)}
				style={styles.column}
			>
				<Animated.View style={[styles.columnInner, fade]}>
					<View style={styles.monthRow}>
						{monthLabel ? (
							<Text
								numberOfLines={1}
								maxFontSizeMultiplier={LABEL_MAX_SCALE}
								style={styles.monthLabel}
								className="text-xs font-medium text-night-subtle capitalize"
							>
								{monthLabel}
							</Text>
						) : null}
					</View>
					{week.days.map((cell, index) => (
						<DayCell
							paint={paint}
							key={cell.date}
							cell={cell}
							selected={selectedDate === cell.date}
							pressed={
								pressed === index ||
								previewDay === index ||
								(focused && chosen === index)
							}
							reduced={reduced}
						/>
					))}
				</Animated.View>
			</Pressable>
		);
	},
	// `onTouch` only finishes the sweep (same clock for the whole year), so a
	// new function each render is not a reason to redraw 53 columns.
	(prev, next) =>
		prev.paint === next.paint &&
		prev.delay === next.delay &&
		prev.monthLabel === next.monthLabel &&
		prev.reduced === next.reduced &&
		prev.elapsed === next.elapsed &&
		prev.onOpenDay === next.onOpenDay &&
		prev.previewDay === next.previewDay &&
		selectedInWeek(prev.week, prev.selectedDate) ===
			selectedInWeek(next.week, next.selectedDate) &&
		weekSignature(prev.week) === weekSignature(next.week)
);

function DayCell({
	paint,
	cell,
	selected,
	pressed,
	reduced,
}: {
	paint: ReturnType<typeof cellStyles>;
	cell: GridCell;
	selected: boolean;
	pressed: boolean;
	reduced: boolean;
}) {
	if (!cell.shown) return <View style={styles.slot} />;
	if (cell.relation === "today") {
		return (
			<TodayCell
				paint={paint}
				cell={cell}
				pressed={pressed}
				reduced={reduced}
			/>
		);
	}
	// 2.14.0: a preview day is only a dashed outline, never a level or any
	// hint of what is planned (that shows on its day screen).
	if (cell.preview) {
		return (
			<View style={styles.slot}>
				<View
					style={[
						styles.cell,
						paint.preview,
						(selected || pressed) && paint.highlight,
					]}
				/>
			</View>
		);
	}
	return (
		<View style={styles.slot}>
			<View
				style={[
					styles.cell,
					{ backgroundColor: levelFill(paint.fills, cell.level) },
					heatmapState(cell) === "perfect" && styles.perfect,
					heatmapState(cell) === "zero" && paint.zero,
					hasGlow(cell.level) && paint.glow,
					cell.relation === "future" && paint.future,
					(selected || pressed) && paint.highlight,
				]}
			>
				<CellMark paint={paint} cell={cell} />
			</View>
		</View>
	);
}

/** Today: a ring; pulses when a habit gets done, dips when one is undone. */
function TodayCell({
	paint,
	cell,
	pressed,
	reduced,
}: {
	paint: ReturnType<typeof cellStyles>;
	cell: GridCell;
	pressed: boolean;
	reduced: boolean;
}) {
	const scale = useSharedValue(1);
	const previous = useRef(cell.completed);
	useEffect(() => {
		const before = previous.current;
		previous.current = cell.completed;
		if (reduced || cell.completed === before) return;
		(cell.completed > before ? pulse : release)(scale);
	}, [cell.completed, reduced, scale]);
	const pulseStyle = useAnimatedStyle(() => ({
		transform: [{ scale: scale.get() }],
	}));

	return (
		<View style={styles.slot}>
			<Animated.View
				style={[
					styles.cell,
					{ backgroundColor: levelFill(paint.fills, cell.level) },
					heatmapState(cell) === "perfect" && styles.perfect,
					hasGlow(cell.level) && paint.glow,
					paint.today,
					pressed && paint.highlight,
					pulseStyle,
				]}
			>
				<CellMark paint={paint} cell={cell} />
			</Animated.View>
		</View>
	);
}

function CellMark({
	cell,
	paint,
}: {
	cell: GridCell;
	paint: ReturnType<typeof cellStyles>;
}) {
	if (cell.weeklyOnly && cell.level) return <View style={paint.recorded} />;
	switch (heatmapState(cell)) {
		case "paused":
			return <View style={paint.pause} />;
		case "zero":
			return cell.relation === "today" ? (
				<View style={paint.innerZero} />
			) : null;
		default:
			return null;
	}
}

const SLOT_INSET = (CELL_PITCH - CELL_SIZE) / 2;

const styles = StyleSheet.create({
	list: { flex: 1 },
	column: { width: CELL_PITCH, height: GRID_HEIGHT },
	columnInner: { pointerEvents: "none" },
	monthRow: { height: MONTH_ROW_HEIGHT },
	// Wider than its column so "set" fits; the next columns have no label.
	monthLabel: { width: CELL_PITCH * 2, marginLeft: SLOT_INSET },
	slot: {
		width: CELL_PITCH,
		height: CELL_PITCH,
		alignItems: "center",
		justifyContent: "center",
	},
	perfect: { borderRadius: CELL_SIZE / 2 },
	cell: {
		alignItems: "center",
		justifyContent: "center",
		width: CELL_SIZE,
		height: CELL_SIZE,
		borderRadius: 6,
	},
});
function cellStyles(palette: ThemeColors) {
	return {
		fills: palette.heat,
		...StyleSheet.create({
			recorded: {
				width: 14,
				height: 2,
				borderRadius: 1,
				backgroundColor: palette.foreground,
				marginTop: 10,
			},
			zero: { borderWidth: 1.5, borderColor: palette.subtle },
			innerZero: {
				width: 17,
				height: 17,
				borderWidth: 1,
				borderColor: palette.subtle,
				borderRadius: 3,
			},
			pause: {
				width: 20,
				height: 2,
				backgroundColor: palette.muted,
				transform: [{ rotate: "-45deg" }],
			},
			glow: { boxShadow: `0 0 4px ${withAlpha(palette.glow, 0.2)}` },
			today: { borderWidth: 2, borderColor: palette.foreground },
			future: { opacity: 0.4 },
			// A dashed preview needs a stronger outline than an empty cell.
			preview: {
				borderWidth: 1.5,
				borderStyle: "dashed",
				borderColor: palette.subtle,
			},
			// Keep the ring outside the fill, even when level 5 matches the accent.
			highlight: {
				outlineWidth: 1,
				outlineOffset: 1,
				outlineColor: palette.accent.text,
			},
		}),
	};
}
