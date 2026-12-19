import { useWeeklies } from "../weekly/use-weeklies.ts";
import { WeeklyCard } from "../weekly/weekly-card.tsx";
import { weeklyView } from "@habits/core";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import type { CalendarDate, Habit } from "@habits/contracts";
import {
	activeMerges,
	addDays,
	BACKFILL_DAYS,
	completionRatio,
	type DayEditState,
	type DayItem,
	type DayItems,
	extrasOnlyText,
	recoveredText,
	firstDayOfYear,
	getDayEditState,
	heatmapYearRange,
	isCalendarDate,
	isDayEditable,
	isPreviewDate,
	parseCalendarDate,
	PREVIEW_DAYS,
	previewEnd,
	previewItems,
	weekdayOf,
} from "@habits/core";
import {
	Stack,
	useFocusEffect,
	useLocalSearchParams,
	useRouter,
} from "expo-router";
import {
	type ReactNode,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { FlatList, Pressable, RefreshControl, Text, View } from "react-native";
import Animated, { FadeIn, ReduceMotion } from "react-native-reanimated";
import {
	SafeAreaView,
	useSafeAreaInsets,
} from "react-native-safe-area-context";
import {
	isSettled,
	useAllHabits,
	useDesktopOrganization,
	useHabits,
} from "@/data/hooks.ts";
import { useToday } from "@/data/today.ts";
import { useTodayState } from "@/features/today/today-state.tsx";
import {
	capitalizeFirst,
	formatDayMonth,
	formatFullDate,
	formatLongDate,
	formatPercent,
	formatShortDate,
	weekdayName,
} from "@/lib/format.ts";
import { usePalette } from "@/ui/theme.tsx";
import { Button, IconButton } from "@/ui/button.tsx";
import { DisplayText } from "@/ui/display-text.tsx";
import { ProgressBar } from "@/ui/progress-bar.tsx";
import { Screen } from "@/ui/screen.tsx";
import { useHideSplashWhen } from "@/ui/splash.ts";
import {
	EmptyState,
	ErrorState,
	LoadingState,
	OfflineState,
} from "@/ui/states.tsx";
import { useToastAnchor } from "@/ui/toast.tsx";
import { useReducedMotion } from "@/ui/use-reduced-motion.ts";
import { useDayItemsRenderer } from "./day-items-list.tsx";
import { EditDayFooter } from "./edit-day-sheet.tsx";
import { ExceptionNotes } from "./exception-notes.tsx";
import { MovedOutNotes } from "./moved-out-notes.tsx";
import { NewHabitSheet } from "./new-habit-sheet.tsx";
import { PreviewList } from "./preview-list.tsx";
import { UpcomingSection } from "./upcoming-section.tsx";
import { useDayItems } from "./use-day-items.ts";

const DAY_ENTER = FadeIn.duration(150).reduceMotion(ReduceMotion.System);

/** Route param: a `YYYY-MM-DD` date, or "hoje" (follows the day turning). */
export const TODAY_PARAM = "hoje";

export function DayScreen() {
	const { date: param } = useLocalSearchParams<{ date: string }>();
	const router = useRouter();
	const today = useToday();
	const { returnToToday } = useTodayState();
	const date = param === TODAY_PARAM ? today : param;

	if (!date || !isCalendarDate(date)) {
		return (
			<Screen edges={[]}>
				<EmptyState
					title="Data inválida"
					description="Volte ao mapa e escolha um dia."
				/>
			</Screen>
		);
	}
	// 2.14.0: only the next PREVIEW_DAYS can be opened (a deep link or an
	// old route to a later date says so instead of showing the day).
	if (date > previewEnd(today)) return <TooFar />;

	return (
		<DayView
			date={date}
			today={today}
			onSelectDate={(next) => router.setParams({ date: next })}
			onReturnToToday={() => {
				returnToToday(today);
				router.navigate("/");
			}}
		/>
	);
}

/**
 * The habits possible on `date` and their completion, virtualized in a single
 * `FlatList` (no nested ScrollView/VirtualizedList). Today is editable; a past
 * day inside the backfill window opens read-only and unlocks with confirmation;
 * older and future days stay read-only. Any date change locks `unlocked` and
 * dismisses any pending undo toast.
 */
export function DayView({
	date,
	today,
	inTabs = false,
	header,
	earliestDate,
	latestDate,
	highlightedIds,
	onSelectDate,
	onReturnToToday,
}: {
	date: CalendarDate;
	today: CalendarDate;
	inTabs?: boolean;
	header?: ReactNode;
	earliestDate?: CalendarDate;
	latestDate?: CalendarDate;
	highlightedIds?: readonly string[];
	onSelectDate?: (next: CalendarDate) => void;
	onReturnToToday?: () => void;
}) {
	const palette = usePalette();
	const router = useRouter();
	const insets = useSafeAreaInsets();
	const reduced = useReducedMotion();
	const reportFooter = useToastAnchor();
	const footerRef = useRef<View>(null);
	const focused = useRef(false);

	const { day, view, change, dismissUndo, syncStates, rowStates } =
		useDayItems(date);
	const allHabits = useAllHabits();
	const habits = useHabits();
	const organization = useDesktopOrganization();
	const { highlightedNewHabitId, setHighlightedNewHabitId, returnToToday } =
		useTodayState();

	const bounds = useMemo(() => {
		if (earliestDate && latestDate) {
			return { earliest: earliestDate, latest: latestDate };
		}
		const activeMergeStarts = activeMerges(
			habits.data ?? [],
			organization.data?.merges ?? []
		).map((m) => ({ start_date: m.startDate, deleted_at: null }));
		const range = heatmapYearRange(
			[...(habits.data ?? []), ...activeMergeStarts],
			today
		);
		return {
			earliest: earliestDate ?? firstDayOfYear(range.first),
			latest: latestDate ?? addDays(today, PREVIEW_DAYS),
		};
	}, [earliestDate, latestDate, habits.data, organization.data?.merges, today]);

	const weeks = useWeeklies();
	const routines =
		weeks?.routines.filter(
			(r) =>
				r.start_date <= date &&
				(!r.lifecycle.end_date || r.lifecycle.end_date >= date)
		) ?? [];
	const summaries = weeks
		? routines
				.map((r) => weeklyView(r, weeks.entries, date, today)?.summary)
				.filter((s) => s && s.kind !== "inactive" && !s.excused)
		: [];
	const partialWeeks = summaries.filter((s) => s?.kind === "partial").length;
	const editState = getDayEditState(date, today);
	const preview = isPreviewDate(date, today);
	const planned = useMemo(
		() => (preview && day.data ? previewItems(day.data) : null),
		[preview, day.data]
	);
	const [unlockedFor, setUnlockedFor] = useState<CalendarDate | null>(null);
	const unlocked = unlockedFor === date;
	const isToday = editState === "today";
	const editable = isDayEditable(editState, unlocked);
	const exceptions = view?.exceptions ?? [];
	const hasHabits = (view?.items.length ?? 0) > 0 || exceptions.length > 0;
	const confirmedEmpty =
		!weeks?.routines.length &&
		!allHabits.isPending &&
		!allHabits.isError &&
		(allHabits.data?.length ?? 0) === 0;
	useHideSplashWhen(isSettled(day));

	// Any date change locks past-day edit unlock (`unlockedFor !== date`) and
	// dismisses pending undo toast.
	useEffect(() => {
		dismissUndo();
	}, [date, dismissUndo]);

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

	const handleToggle = useCallback(
		(habit: Habit, completed: boolean) => {
			if (completed && habit.id === highlightedNewHabitId) {
				setHighlightedNewHabitId(null);
			}
			change(habit, completed);
		},
		[change, highlightedNewHabitId, setHighlightedNewHabitId]
	);

	const listItems: DayItem[] = useMemo(
		() => (planned === null && view !== null ? view.items : []),
		[planned, view]
	);

	const { renderItem, sheets } = useDayItemsRenderer({
		date,
		today,
		items: listItems,
		disabled: !editable,
		actions: true,
		highlightedIds,
		firstHabitId: isToday ? highlightedNewHabitId : null,
		syncStates,
		rowStates,
		onToggle: handleToggle,
	});

	let footer: ReactNode;
	if (isToday) {
		footer = <NewHabitSheet today={today} firstHabit={confirmedEmpty} />;
	} else if (editState === "past_editable" && hasHabits) {
		footer = (
			<EditDayFooter
				date={date}
				unlocked={unlocked}
				onUnlock={() => setUnlockedFor(date)}
				onLock={() => {
					dismissUndo();
					setUnlockedFor(null);
				}}
			/>
		);
	}

	const sameYear =
		parseCalendarDate(date).year === parseCalendarDate(today).year;
	const headerTitle = isToday
		? "Hoje"
		: capitalizeFirst(weekdayName(weekdayOf(date)));
	const headerSubtitle = isToday
		? sameYear
			? capitalizeFirst(formatLongDate(date))
			: `${capitalizeFirst(formatLongDate(date))} de ${parseCalendarDate(date).year}`
		: sameYear
			? capitalizeFirst(formatDayMonth(date))
			: capitalizeFirst(formatFullDate(date));

	const listHeader = (
		<View className={isToday ? "gap-3" : "gap-6"}>
			{header}
			<View className="gap-1">
				<View className="flex-row items-start justify-between gap-2">
					<View className="flex-1 gap-0.5">
						<DisplayText
							accessibilityRole="header"
							accessibilityLabel={
								isToday ? `Hoje, ${formatFullDate(date)}` : formatFullDate(date)
							}
							className="text-3xl tracking-tight text-night-foreground"
						>
							{headerTitle}
						</DisplayText>
						<Text className="text-sm font-semibold text-night-muted">
							{headerSubtitle}
						</Text>
					</View>
					<View className="-mr-2 flex-row items-center">
						<IconButton
							icon="chevron-left"
							label="Dia anterior"
							disabled={!onSelectDate || date <= bounds.earliest}
							onPress={() => onSelectDate?.(addDays(date, -1))}
						/>
						<IconButton
							icon="chevron-right"
							label="Próximo dia"
							disabled={!onSelectDate || date >= bounds.latest}
							onPress={() => onSelectDate?.(addDays(date, 1))}
						/>
					</View>
				</View>
				{!isToday ? (
					<Pressable
						accessibilityRole="button"
						accessibilityLabel="Voltar para hoje"
						onPress={() => {
							if (onReturnToToday) {
								onReturnToToday();
							} else {
								returnToToday(today);
								router.navigate("/");
							}
						}}
						className="min-h-touch self-start justify-center active:opacity-70"
					>
						<Text className="text-sm font-semibold text-night-accent-text">
							Voltar para hoje
						</Text>
					</Pressable>
				) : null}
			</View>

			{/* Changing the day fades the day status / list header in (150 ms). */}
			<Animated.View
				key={date}
				entering={reduced ? undefined : DAY_ENTER}
				style={{
					gap: isToday ? 8 : 24,
					marginBottom: listItems.length > 0 ? (isToday ? 8 : 24) : 0,
				}}
			>
				{day.data === undefined ? (
					day.isPending && day.fetchStatus === "paused" ? (
						<OfflineState />
					) : day.error ? (
						<ErrorState error={day.error} onRetry={() => void day.refetch()} />
					) : (
						<LoadingState label="Carregando o dia…" />
					)
				) : planned !== null ? (
					routines.length && !planned.length ? null : (
						<PreviewContent items={planned} date={date} today={today} />
					)
				) : view === null ||
				  (!hasHabits && routines.length) ? null : !hasHabits && isToday ? (
					<TodayEmptyState
						confirmedEmpty={confirmedEmpty}
						habitsLoading={allHabits.isPending && allHabits.data === undefined}
						habitsError={
							allHabits.isError && !allHabits.data ? allHabits.error : null
						}
						onRetryHabits={() => void allHabits.refetch()}
					/>
				) : !hasHabits ? (
					<EmptyState
						title="Nenhum hábito para este dia"
						description="Hábitos aparecem nos dias em que se repetem."
						action={
							<Button
								variant="outline"
								label="Gerenciar hábitos"
								onPress={() => router.navigate("/habits")}
							/>
						}
					/>
				) : (
					<DaySummaryHeader
						view={view}
						editable={editable}
						editState={editState}
						unlocked={unlocked}
					/>
				)}
			</Animated.View>
		</View>
	);

	const showMovedOut =
		(isToday || preview) && (view?.movedOut?.length ?? 0) > 0;
	const listFooter =
		routines.length || showMovedOut || isToday || exceptions.length > 0 ? (
			<View className="gap-6 pt-6">
				{exceptions.length > 0 ? (
					<ExceptionNotes habits={exceptions} date={date} editable={editable} />
				) : null}
				{isToday || preview ? (
					<MovedOutNotes items={view?.movedOut} today={today} />
				) : null}
				{weeks && routines.length ? (
					<View className="gap-3">
						<Text
							accessibilityRole="header"
							className="text-lg font-bold text-night-foreground"
						>
							Metas da semana
						</Text>
						{date <= today && summaries.length > 0 ? (
							<Text className="text-sm text-night-muted">
								{summaries.filter((s) => s?.completedOn).length} de{" "}
								{summaries.length}{" "}
								{summaries.length === 1 ? "meta atingida" : "metas atingidas"}
								{partialWeeks
									? " · " +
										partialWeeks +
										(partialWeeks === 1 ? " parcial" : " parciais")
									: ""}
							</Text>
						) : null}
						{routines.map((r) => (
							<WeeklyCard
								key={r.id}
								date={date}
								today={today}
								weeks={weeks}
								routine={r}
							/>
						))}
					</View>
				) : null}
				{isToday ? <UpcomingSection today={today} /> : null}
			</View>
		) : null;

	return (
		<SafeAreaView
			edges={inTabs ? ["top"] : []}
			style={{ flex: 1, backgroundColor: palette.bg }}
		>
			{inTabs ? null : (
				<Stack.Screen
					options={{ title: isToday ? "Hoje" : formatShortDate(date) }}
				/>
			)}
			{sheets}
			<FlatList
				data={listItems}
				keyExtractor={(item) => item.habit.id}
				renderItem={renderItem}
				ListHeaderComponent={listHeader}
				ListFooterComponent={listFooter}
				keyboardShouldPersistTaps="handled"
				contentContainerStyle={{
					paddingHorizontal: 16,
					paddingTop: 16,
					paddingBottom: 40,
				}}
				refreshControl={
					<RefreshControl
						refreshing={day.isRefetching}
						onRefresh={() => void day.refetch()}
						colors={[palette.accent.DEFAULT]}
						progressBackgroundColor={palette.surface.DEFAULT}
						tintColor={palette.accent.text}
					/>
				}
			/>
			{footer ? (
				<View
					ref={footerRef}
					onLayout={measureFooter}
					className="border-t border-night-border bg-night-bg px-4 pt-3"
					style={{
						paddingBottom: (inTabs ? 0 : insets.bottom) + 12,
					}}
				>
					{footer}
				</View>
			) : null}
		</SafeAreaView>
	);
}

/** A date past the preview: nothing to show, a way back. */
function TooFar() {
	const router = useRouter();
	const { openExpandedHistory } = useTodayState();
	return (
		<Screen edges={[]}>
			<Stack.Screen options={{ title: "Dia futuro" }} />
			<EmptyState
				title="Este dia ainda está longe"
				description={`Dá para ver só os próximos ${PREVIEW_DAYS} dias. Volte ao histórico e escolha outro dia.`}
				action={
					<Button
						variant="outline"
						label="Voltar"
						onPress={() => {
							if (router.canGoBack()) {
								router.back();
							} else {
								openExpandedHistory();
								router.navigate("/");
							}
						}}
					/>
				}
			/>
		</Screen>
	);
}

/** A preview day (2.14.0): the read-only notice, then what is planned. */
function PreviewContent({
	items,
	date,
	today,
}: {
	items: ReturnType<typeof previewItems>;
	date: CalendarDate;
	today: CalendarDate;
}) {
	const palette = usePalette();
	return (
		<>
			<View className="flex-row items-center gap-2">
				<MaterialCommunityIcons
					name="eye-outline"
					size={16}
					color={palette.muted}
				/>
				<Text className="flex-1 text-sm text-night-muted">
					Dia futuro, somente leitura
				</Text>
			</View>
			{items.length === 0 ? (
				<EmptyState
					title="Nada programado para este dia"
					description="Hábitos aparecem nos dias em que se repetem."
				/>
			) : (
				<PreviewList items={items} date={date} today={today} />
			)}
		</>
	);
}

/** Today without habits: differentiates empty account, empty day, and query error. */
function TodayEmptyState({
	confirmedEmpty,
	habitsLoading,
	habitsError,
	onRetryHabits,
}: {
	confirmedEmpty: boolean;
	habitsLoading: boolean;
	habitsError: unknown;
	onRetryHabits: () => void;
}) {
	const router = useRouter();

	if (habitsLoading) {
		return <LoadingState label="Carregando o dia…" />;
	}
	if (habitsError) {
		return <ErrorState error={habitsError} onRetry={onRetryHabits} />;
	}
	if (confirmedEmpty) {
		return (
			<EmptyState
				title="Nenhum hábito ainda"
				description="Toque em Criar primeiro hábito, aqui embaixo, para começar hoje."
			/>
		);
	}
	return (
		<EmptyState
			title="Nenhum hábito para hoje"
			description="Hábitos aparecem nos dias em que se repetem."
			action={
				<Button
					variant="ghost"
					label="Gerenciar hábitos"
					onPress={() => router.navigate("/habits")}
				/>
			}
		/>
	);
}

function DaySummaryHeader({
	view,
	editable,
	editState,
	unlocked,
}: {
	view: DayItems;
	editable: boolean;
	editState: DayEditState;
	unlocked: boolean;
}) {
	const palette = usePalette();
	const { completed, possible } = view.progress;
	const ratio = completionRatio(completed, possible);
	const summary = `${completed} de ${possible} concluídos (${formatPercent(ratio)})`;

	return (
		<>
			{possible === 0 ? (
				// Only overdue habits or deadline tasks not due: no "0 de 0" bar.
				<Text className="text-sm text-night-muted">
					{view.items.length === 0
						? "Nenhuma ocorrência para concluir."
						: extrasOnlyText(view.items)}
				</Text>
			) : (
				<View className="gap-2">
					<ProgressBar
						ratio={ratio}
						label="Progresso do dia"
						valueText={summary}
					/>
					<Text className="text-sm text-night-muted">{summary}</Text>
				</View>
			)}

			{view.recovered ? (
				<Text
					accessibilityLiveRegion="polite"
					className="text-sm font-semibold text-night-accent-text"
				>
					{recoveredText(view.recovered)}
				</Text>
			) : null}
			{editState === "past_editable" && unlocked ? (
				<View
					accessibilityLiveRegion="polite"
					className="flex-row items-center gap-3 rounded-xl border border-night-warning/60 bg-night-warning-surface px-4 py-3"
				>
					<MaterialCommunityIcons
						name="alert-outline"
						size={22}
						color={palette.warning.DEFAULT}
					/>
					<Text className="flex-1 font-semibold text-night-warning">
						Editando dia passado
					</Text>
				</View>
			) : !editable ? (
				<View className="flex-row items-center gap-2">
					<MaterialCommunityIcons
						name="lock-outline"
						size={16}
						color={palette.muted}
					/>
					<Text className="flex-1 text-sm text-night-muted">
						{READ_ONLY[editState]}
					</Text>
				</View>
			) : null}
		</>
	);
}

const READ_ONLY: Record<DayEditState, string> = {
	today: "",
	past_editable:
		"Somente leitura. Toque em Editar este dia, aqui embaixo, para alterar.",
	past_locked: `Fora do período de edição de ${BACKFILL_DAYS} dias`,
	future: "Somente leitura: este dia ainda não chegou.",
};
