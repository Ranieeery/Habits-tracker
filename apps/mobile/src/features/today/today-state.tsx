import type { CalendarDate } from "@habits/contracts";
import { parseCalendarDate } from "@habits/core";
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
	/** Displayed heatmap year (`null` follows `today`'s year). */
	year: number | null;
	setYear: (year: number | null) => void;
	/** Horizontal scroll offset of the expanded heatmap grid, preserved across collapse/tab switches. */
	scrollOffset: number;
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
	const [year, setYear] = useState<number | null>(null);
	const [scrollOffset, setScrollOffset] = useState(0);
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
			if (nextYear !== undefined) setYear(nextYear);
			setHistoryExpanded(true);
		},
		[]
	);

	const returnToToday = useCallback((today: CalendarDate) => {
		setSelectedDate(null);
		setYear(parseCalendarDate(today).year);
	}, []);

	const resetAll = useCallback(() => {
		setSelectedDate(null);
		setHistoryExpanded(false);
		setYear(null);
		setScrollOffset(0);
		setFilterIds([]);
		setHighlightedNewHabitId(null);
	}, []);

	const value = useMemo<TodayStateValue>(
		() => ({
			selectedDate,
			setSelectedDate,
			historyExpanded,
			setHistoryExpanded,
			year,
			setYear,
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
			year,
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
