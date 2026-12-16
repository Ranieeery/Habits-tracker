import type { CalendarDate } from "@habits/contracts";
import { type GridCell, monthLabels, type YearGrid } from "@habits/core";
import {
	type CSSProperties,
	type FocusEvent,
	type KeyboardEvent,
	type PointerEvent,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { monthShortName, weekdayInitial, weekdayName } from "@/lib/format.ts";
import { usePrefersReducedMotion } from "@/lib/use-reduced-motion.ts";
import { cn } from "@/lib/utils.ts";
import { HeatmapCell } from "./heatmap-cell.tsx";
import { HeatmapLens, type LensBox } from "./heatmap-lens.tsx";
import { HeatmapTooltip, type TooltipTarget } from "./heatmap-tooltip.tsx";
import {
	isNavigable,
	nextCellIndex,
	scrollLeftFor,
	WEEKDAY_COLUMN,
} from "./heatmap-utils.ts";
import { pulse, release } from "./pulse.ts";

const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6] as const;

interface Spot {
	lens: LensBox;
	tooltip: TooltipTarget;
}

/** Entrance sweep: 6 ms per column plus one 220 ms cell, with some slack. */
const ENTRANCE_MS = 53 * 6 + 220 + 80;

/** Keeps the tooltip inside the container (about half its width). */
const TOOLTIP_HALF_WIDTH = 96;

/**
 * Year heatmap in the GitHub layout: one column per week (Sunday first),
 * one row per weekday, month labels on top. An ARIA grid with a single tab
 * stop (today, or the last focused day): arrows move by day and week,
 * Home/End along the weekday. Scrolls horizontally and starts with the
 * current week in view (the end of the year for past years). Mount it with
 * `key={year}`: the entrance sweep plays once per mount.
 */
export function HeatmapGrid({
	grid,
	label,
	recenter,
	selectedDate,
	onSelect,
}: {
	grid: YearGrid;
	label?: string;
	recenter?: number;
	selectedDate?: CalendarDate;
	onSelect?: (date: CalendarDate) => void;
}) {
	const containerRef = useRef<HTMLDivElement>(null);
	const scrollerRef = useRef<HTMLDivElement>(null);
	const reducedMotion = usePrefersReducedMotion();
	const [entering, setEntering] = useState(true);
	// External day navigation and the explicit today shortcut replace the
	// last keyboard position, including when the current day was already selected.
	const [cursor, setCursor] = useState<{
		date: string;
		selection?: CalendarDate;
		recenter?: number;
	} | null>(null);
	const activeDate =
		cursor && cursor.selection === selectedDate && cursor.recenter === recenter
			? cursor.date
			: null;
	// The cell under the pointer or focus: the lens and the tooltip follow it
	// together. The last spot is kept while hidden so both fade out in place.
	const [spot, setSpot] = useState<Spot | null>(null);
	const [spotVisible, setSpotVisible] = useState(false);
	const [jump, setJump] = useState(true);
	const spotShown = useRef(false);

	const labels = useMemo(
		() =>
			new Map(
				monthLabels(grid).map((label) => [label.week_index, label.month])
			),
		[grid]
	);
	// Week order (`week * 7 + weekday`), the order keyboard movement uses.
	const { cells, indexOf } = useMemo(() => {
		const flat = grid.weeks.flatMap((week) => week.days);
		return {
			cells: flat,
			indexOf: new Map(flat.map((cell, index) => [cell.date, index])),
		};
	}, [grid]);
	const navigable = useMemo(() => cells.map(isNavigable), [cells]);
	const currentWeek = grid.today_week_index;
	const todayCell = cells.find(
		(cell) => cell.shown && cell.relation === "today"
	);
	// The sweep starts at the present (today's week, or the end of a past
	// year) and unfolds into the past, so what is on screen lights first.
	const anchor = currentWeek ?? grid.weeks.length - 1;

	const tabStop =
		(activeDate !== null && navigable[indexOf.get(activeDate) ?? -1]
			? activeDate
			: null) ??
		(selectedDate && navigable[indexOf.get(selectedDate) ?? -1]
			? selectedDate
			: null) ??
		todayCell?.date ??
		cells[navigable.lastIndexOf(true)]?.date;

	const animate = entering && !reducedMotion;
	useEffect(() => {
		if (!entering) return;
		const timer = setTimeout(() => setEntering(false), ENTRANCE_MS);
		return () => clearTimeout(timer);
	}, [entering]);
	// Any interaction ends the sweep at once: cells jump to their final state.
	const stopEntrance = () => {
		if (entering) setEntering(false);
	};

	// The column of the last preview day (2.14.0): the current week or the
	// next one. Placing it near the right edge keeps today, the next 7 days
	// and the current week in view.
	const previewWeek = useMemo(() => {
		const weeks = grid.weeks;
		for (let index = weeks.length - 1; index >= 0; index--) {
			if (weeks[index]!.days.some((cell) => cell.preview)) return index;
		}
		return null;
	}, [grid]);
	useLayoutEffect(() => {
		const scroller = scrollerRef.current;
		if (!scroller) return;
		const column = scroller.querySelector<HTMLElement>(
			previewWeek === null
				? "[data-current-week]"
				: `[role=gridcell][data-col="${previewWeek}"]`
		);
		// Another year (no current week): show its end, the most recent days.
		scroller.scrollLeft = column
			? scrollLeftFor(column, scroller.clientWidth)
			: scroller.scrollWidth;
	}, [grid.year, currentWeek, previewWeek, recenter]);

	// Keep panel navigation visible without moving the page or stealing focus.
	useLayoutEffect(() => {
		const scroller = scrollerRef.current;
		if (!scroller) return;
		const reveal = () => {
			const focused = document.activeElement;
			const cell =
				focused instanceof HTMLElement &&
				scroller.contains(focused) &&
				focused.dataset.date
					? focused
					: (scroller.querySelector<HTMLElement>(
							'[data-date="' + selectedDate + '"]'
						) ??
						scroller.querySelector<HTMLElement>('[data-date][tabindex="0"]'));
			if (!cell) return;
			const box = scroller.getBoundingClientRect(),
				target = cell.getBoundingClientRect();
			if (target.left < box.left + 40 || target.right > box.right - 4)
				scroller.scrollLeft +=
					target.left - box.left - scroller.clientWidth / 2;
		};
		reveal();
		if (typeof ResizeObserver === "undefined") return;
		const observer = new ResizeObserver(() => {
			scroller.toggleAttribute(
				"data-overflow",
				scroller.scrollWidth > scroller.clientWidth
			);
			// A hidden, transformed tooltip would otherwise retain its desktop
			// coordinates and widen the document after a mobile resize.
			spotShown.current = false;
			setSpotVisible(false);
			setSpot(null);
			reveal();
		});
		observer.observe(scroller);
		if (gridRef.current) observer.observe(gridRef.current);
		return () => observer.disconnect();
	}, [selectedDate, grid.year, recenter]);

	// Pulse today's square when its completed count goes up, dip it when it
	// goes down.
	const todayCompleted = todayCell?.completed;
	const previousCompleted = useRef(todayCompleted);
	useEffect(() => {
		const before = previousCompleted.current;
		previousCompleted.current = todayCompleted;
		if (reducedMotion || before === undefined || todayCompleted === undefined)
			return;
		if (todayCompleted === before) return;
		const cell = scrollerRef.current?.querySelector('[aria-current="date"]');
		(todayCompleted > before ? pulse : release)(cell);
	}, [todayCompleted, reducedMotion]);

	const linkOf = (date: string | undefined) =>
		date === undefined
			? null
			: scrollerRef.current?.querySelector<HTMLElement>(
					`[data-date="${date}"]`
				);

	// Layout is read here, in event handlers only, never while rendering.
	const showSpot = (element: HTMLElement) => {
		const container = containerRef.current;
		const date = element.dataset.date;
		const cell = date === undefined ? undefined : cells[indexOf.get(date)!];
		if (!container || !cell) return;
		const box = container.getBoundingClientRect();
		const rect = element.getBoundingClientRect();
		const center = rect.left + rect.width / 2 - box.left;
		// Appearing from hidden: place it at once instead of gliding from the
		// last spot. Reduced motion: never glide.
		setJump(reducedMotion || !spotShown.current);
		spotShown.current = true;
		setSpotVisible(true);
		setSpot({
			lens: {
				x: element.offsetLeft,
				y: element.offsetTop,
				size: element.offsetWidth,
				round: element.dataset.state === "perfect",
			},
			tooltip: {
				cell,
				x: Math.min(
					Math.max(center, TOOLTIP_HALF_WIDTH),
					Math.max(TOOLTIP_HALF_WIDTH, box.width - TOOLTIP_HALF_WIDTH)
				),
				y: rect.top - box.top,
			},
		});
	};

	const hideSpot = () => {
		spotShown.current = false;
		setSpotVisible(false);
	};

	const onPointerOver = (event: PointerEvent) => {
		// On touch screens a tap opens the day; no lens, no tooltip.
		if (event.pointerType === "touch") return;
		const element = (event.target as Element).closest<HTMLElement>(
			"[data-date]"
		);
		// Over the gaps between cells (or a label) the lens stays where it is,
		// so a sweep glides instead of flickering; it goes when leaving the grid.
		if (element) showSpot(element);
	};

	// Native `pointerleave`: React builds onPointerLeave from `pointerout`,
	// which can report leaving the grid while moving between two cells.
	const gridRef = useRef<HTMLDivElement>(null);
	useEffect(() => {
		const grid = gridRef.current;
		if (!grid) return;
		const leave = () => {
			spotShown.current = false;
			setSpotVisible(false);
		};
		grid.addEventListener("pointerleave", leave);
		return () => grid.removeEventListener("pointerleave", leave);
	}, []);

	const onFocus = (event: FocusEvent) => {
		const date = (event.target as HTMLElement).dataset.date;
		if (date === undefined) return;
		setCursor({ date, selection: selectedDate, recenter });
		showSpot(event.target as HTMLElement);
	};

	const onBlur = (event: FocusEvent) => {
		if (!event.currentTarget.contains(event.relatedTarget)) hideSpot();
	};

	const onKeyDown = (event: KeyboardEvent) => {
		stopEntrance();
		const date = (event.target as HTMLElement).dataset.date;
		const from = date === undefined ? undefined : indexOf.get(date);
		if (from === undefined) return;
		const next = nextCellIndex(navigable, from, event.key);
		if (next === null) {
			// Keep arrows from scrolling the page at the edges of the grid.
			if (event.key.startsWith("Arrow")) event.preventDefault();
			return;
		}
		event.preventDefault();
		linkOf(cells[next]!.date)?.focus();
	};

	return (
		<div
			ref={containerRef}
			className="@container relative overflow-x-clip"
			style={
				{
					"--heat-cell": `clamp(1.75rem, (100cqw - 2.5rem) / ${grid.weeks.length} - 0.25rem, 2.75rem)`,
				} as CSSProperties
			}
		>
			<div
				ref={scrollerRef}
				data-scrollbar="night"
				className="group relative touch-manipulation overflow-x-auto overscroll-x-contain scroll-pr-2 scroll-pl-12 pt-1 pr-2 pb-3"
				onScroll={hideSpot}
				onWheel={stopEntrance}
				onPointerDown={stopEntrance}
			>
				<div
					ref={gridRef}
					role="grid"
					aria-label={`Histórico de ${label ?? grid.year}`}
					aria-rowcount={7}
					aria-colcount={grid.weeks.length + 1}
					data-animate={animate ? "" : undefined}
					className="mx-auto flex w-max flex-col gap-1"
					onKeyDown={onKeyDown}
					onFocus={onFocus}
					onBlur={onBlur}
					onPointerOver={onPointerOver}
				>
					<div aria-hidden="true" className="flex gap-1">
						<div
							className={cn(
								WEEKDAY_COLUMN,
								"sticky left-0 z-10 shrink-0 bg-night-bg after:pointer-events-none after:absolute after:inset-y-0 after:left-full after:w-3 group-data-[overflow]:after:bg-linear-to-r after:from-night-bg after:to-transparent"
							)}
						/>
						{grid.weeks.map((week, index) => {
							const month = labels.get(index);
							return (
								<div
									key={week.start}
									className="relative h-5 w-touch shrink-0 md:w-[var(--heat-cell)]"
								>
									{month !== undefined && (
										<span className="absolute left-0 font-display text-xs font-semibold whitespace-nowrap text-night-subtle capitalize">
											{monthShortName(month)}
										</span>
									)}
								</div>
							);
						})}
					</div>

					{WEEKDAYS.map((weekday) => (
						<div key={weekday} role="row" className="flex gap-1">
							<div
								role="rowheader"
								className={cn(
									WEEKDAY_COLUMN,
									"sticky left-0 z-10 flex h-touch shrink-0 items-center bg-night-bg text-xs font-medium text-night-subtle md:h-[var(--heat-cell)] after:pointer-events-none after:absolute after:inset-y-0 after:left-full after:w-3 group-data-[overflow]:after:bg-linear-to-r after:from-night-bg after:to-transparent"
								)}
							>
								<span aria-hidden="true">{weekdayInitial(weekday)}</span>
								<span className="sr-only">{weekdayName(weekday)}</span>
							</div>
							{grid.weeks.map((week, index) => {
								const cell: GridCell = week.days[weekday]!;
								return (
									<HeatmapCell
										key={cell.date}
										cell={cell}
										col={index}
										step={Math.max(0, anchor - index)}
										tabbable={cell.date === tabStop}
										currentWeek={index === currentWeek}
										selected={cell.date === selectedDate}
										onSelect={onSelect}
									/>
								);
							})}
						</div>
					))}
				</div>
				<HeatmapLens
					box={spot?.lens ?? null}
					visible={spotVisible}
					jump={jump}
				/>
			</div>
			<HeatmapTooltip
				target={
					spot
						? {
								...spot.tooltip,
								cell:
									cells[indexOf.get(spot.tooltip.cell.date) ?? -1] ??
									spot.tooltip.cell,
							}
						: null
				}
				visible={spotVisible}
				jump={jump}
			/>
		</div>
	);
}
