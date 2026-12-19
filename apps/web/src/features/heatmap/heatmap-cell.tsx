import type { CalendarDate } from "@habits/contracts";
import { type GridCell, heatmapState } from "@habits/core";
import { Link } from "@tanstack/react-router";
import type { CSSProperties } from "react";
import { cn } from "@/lib/utils.ts";
import {
	CELL_SIZE,
	PAUSE_MARK,
	ZERO_MARK,
	PERFECT_MARK,
	cellLabel,
	LEVEL_CLASSES,
	PREVIEW_CLASSES,
} from "./heatmap-utils.ts";

const SHAPE = cn(CELL_SIZE, "block shrink-0 rounded-md md:rounded-sm");

/**
 * One day of the grid: a `gridcell` holding a link to the day (past days,
 * today and the preview days), an inert square (the rest of the year's
 * future days), or nothing (padding of other years). Preview days
 * (2.14.0) are dashed outlines with no level: what is planned only shows on
 * the day screen. `tabbable` is the grid's roving tab stop; `step` orders
 * the entrance sweep (0 plays first).
 */
export function HeatmapCell({
	cell,
	col,
	step = 0,
	tabbable = false,
	currentWeek = false,
	selected = false,
	onSelect,
}: {
	cell: GridCell;
	col: number;
	step?: number;
	tabbable?: boolean;
	currentWeek?: boolean;
	selected?: boolean;
	onSelect?: (date: CalendarDate) => void;
}) {
	const style = { "--step": step } as CSSProperties;
	const position = {
		"data-col": col,
		"data-current-week": currentWeek ? "" : undefined,
	};

	// Days of the neighbor years only keep the grid aligned.
	if (!cell.shown) {
		return (
			<div
				role="gridcell"
				{...position}
				className={cn(CELL_SIZE, "shrink-0")}
			/>
		);
	}

	// Future days after the preview (the rest of the year) stay placeholders,
	// like in the legacy app.
	if (cell.relation === "future" && !cell.preview) {
		return (
			<div role="gridcell" {...position} className="shrink-0">
				<div
					aria-hidden="true"
					data-relation="future"
					data-heat-cell=""
					style={style}
					className={cn(SHAPE, LEVEL_CLASSES[0], "opacity-40")}
				/>
			</div>
		);
	}

	const state = heatmapState(cell);
	const isToday = cell.relation === "today";
	return (
		<div
			role="gridcell"
			aria-selected={onSelect ? selected : undefined}
			{...position}
			className="shrink-0"
		>
			<Link
				to="/day/$date"
				params={{ date: cell.date }}
				aria-label={cellLabel(cell)}
				tabIndex={tabbable ? 0 : -1}
				data-date={cell.date}
				data-state={cell.weeklyOnly && cell.level ? "recorded" : state}
				data-level={cell.preview ? undefined : cell.level}
				data-relation={cell.relation}
				data-preview={cell.preview ? "" : undefined}
				data-heat-cell=""
				aria-current={isToday ? "date" : undefined}
				onClick={(event) => {
					if (
						!onSelect ||
						event.button !== 0 ||
						event.metaKey ||
						event.ctrlKey ||
						event.altKey ||
						event.shiftKey
					)
						return;
					event.preventDefault();
					onSelect(cell.date);
				}}
				style={style}
				className={cn(
					SHAPE,
					cell.preview ? PREVIEW_CLASSES : LEVEL_CLASSES[cell.level],
					cell.weeklyOnly &&
						cell.level > 0 &&
						"after:absolute after:inset-x-1/4 after:bottom-1/4 after:h-0.5 after:rounded-full after:bg-night-foreground",
					state === "paused" && PAUSE_MARK,
					state === "zero" && ZERO_MARK,
					state === "perfect" && [PERFECT_MARK, "md:rounded-full"],
					// Keep the intensity unchanged beneath the lens in either palette.
					"relative",
					isToday && "outline-2 outline-offset-2 outline-night-foreground",
					selected &&
						!isToday &&
						"outline-2 outline-offset-2 outline-night-accent-text"
				)}
			/>
		</div>
	);
}
