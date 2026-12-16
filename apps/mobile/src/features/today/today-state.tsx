import type { CalendarDate } from "@habits/contracts";
import { firstDayOfYear, type HeatmapPeriod } from "@habits/core";
import {
	createContext,
	type ReactNode,
	useCallback,
	useContext,
	useMemo,
	useState,
} from "react";

export interface TodayStateValue {
	/** Selected date in Hoje (`null` follows the account's current today). */
	selectedDate: CalendarDate | null;
	setSelectedDate: (date: CalendarDate | null) => void;
	/** Whether the annual heatmap is expanded in Hoje. */
	historyExpanded: boolean;
	setHistoryExpanded: (expanded: boolean) => void;
	/** A null anchor follows today, even across period boundaries. */
	period: HeatmapPeriod;
	anchor: CalendarDate | null;
	moveMap: (period: HeatmapPeriod, anchor: CalendarDate | null) => void;
	mapRevision: number;
	scrollOffset: number | null;
	setScrollOffset: (offset: number) => void;
	/** Selected habit IDs in the heatmap filter (empty = all habits). */
	filterIds: string[];
	setFilterIds: (ids: string[]) => void;
	/** Newly created first habit ID highlighted for first check-off. */
	highlightedNewHabitId: string | null;
	setHighlightedNewHabitId: (id: string | null) => void;
	/** Opens Hoje with the annual heatmap expanded (e.g. legacy `/history` link). */
	openExpandedHistory: () => void;
	/** Opens Hoje with the annual heatmap expanded and filtered to one habit. */
	openHabitInHistory: (habitId: string, year?: number) => void;
	/** Returns selection to today and syncs the heatmap year back to today's year. */
	returnToToday: (today: CalendarDate) => void;
	/** Clears all in-memory Hoje UI state (e.g. sign-out). */
	resetAll: () => void;
}

const TodayStateContext = createContext<TodayStateValue | null>(null);

export function TodayStateProvider({ children }: { children: ReactNode }) {
	const [selectedDate, setSelectedDate] = useState<CalendarDate | null>(null);
	const [historyExpanded, setHistoryExpanded] = useState(false);
	const [period, setPeriod] = useState<HeatmapPeriod>("year");
	const [anchor, setAnchor] = useState<CalendarDate | null>(null);
	const [mapRevision, setMapRevision] = useState(0);
	const [scrollOffset, setScrollOffset] = useState<number | null>(null);
	const moveMap = useCallback(
		(period: HeatmapPeriod, anchor: CalendarDate | null) => {
			setPeriod(period);
			setAnchor(anchor);
			setScrollOffset(null);
			setMapRevision((value) => value + 1);
		},
		[]
	);
	const [filterIds, setFilterIds] = useState<string[]>([]);
	const [highlightedNewHabitId, setHighlightedNewHabitId] = useState<
		string | null
	>(null);

	const openExpandedHistory = useCallback(() => {
		setHistoryExpanded(true);
	}, []);

	const openHabitInHistory = useCallback(
		(habitId: string, nextYear?: number) => {
			setFilterIds([habitId]);
			moveMap("year", nextYear === undefined ? null : firstDayOfYear(nextYear));
			setHistoryExpanded(true);
		},
		[moveMap]
	);

	const returnToToday = useCallback(() => {
		setSelectedDate(null);
		moveMap(period, null);
	}, [period, moveMap]);

	const resetAll = useCallback(() => {
		setSelectedDate(null);
		setHistoryExpanded(false);
		moveMap("year", null);
		setFilterIds([]);
		setHighlightedNewHabitId(null);
	}, [moveMap]);

	const value = useMemo<TodayStateValue>(
		() => ({
			selectedDate,
			setSelectedDate,
			historyExpanded,
			setHistoryExpanded,
			period,
			anchor,
			moveMap,
			mapRevision,
			scrollOffset,
			setScrollOffset,
			filterIds,
			setFilterIds,
			highlightedNewHabitId,
			setHighlightedNewHabitId,
			openExpandedHistory,
			openHabitInHistory,
			returnToToday,
			resetAll,
		}),
		[
			selectedDate,
			historyExpanded,
			period,
			anchor,
			moveMap,
			mapRevision,
			scrollOffset,
			filterIds,
			highlightedNewHabitId,
			openExpandedHistory,
			openHabitInHistory,
			returnToToday,
			resetAll,
		]
	);

	return (
		<TodayStateContext.Provider value={value}>
			{children}
		</TodayStateContext.Provider>
	);
}

export function useTodayState(): TodayStateValue {
	const value = useContext(TodayStateContext);
	if (!value) {
		throw new Error("useTodayState must be used inside TodayStateProvider");
	}
	return value;
}
