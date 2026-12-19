import { useWeeklyRange } from "../weekly/use-weekly.ts";
import { WeeklyDay } from "../weekly/weekly-section.tsx";
import { PanelDate } from "./panel-date.tsx";
import type { CalendarDate } from "@habits/contracts";
import {
	extrasOnlyText,
	recoveredText,
	BACKFILL_DAYS,
	completionRatio,
	type DayItem,
	type DayProgress,
	getDayEditState,
	isDayEditable,
} from "@habits/core";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";
import { EmptyState, ErrorState } from "@/components/states.tsx";
import { buttonVariants } from "@/components/ui/button.tsx";
import { Progress } from "@/components/ui/progress.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import {
	formatLongDate,
	formatPercent,
	formatShortDate,
} from "@/lib/format.ts";
import { habitsQuery } from "@/lib/queries.ts";
import { useServices } from "@/lib/services.ts";
import { DayItemsList } from "./day-items-list.tsx";
import { MovedOutNotes } from "./moved-out-notes.tsx";
import { ExceptionNotes } from "./occurrence-exceptions.tsx";
import { NewHabitDialog } from "./new-habit-dialog.tsx";
import { PastDayBar } from "./past-day-bar.tsx";
import { UpcomingSection } from "./upcoming-section.tsx";
import { useDayItems } from "./use-day-items.ts";

/**
 * The habits possible on `date` and their completion. Today is editable; a
 * past day inside the backfill window opens read-only and can be unlocked
 * with a confirmation ("Editar este dia"); older and future days stay
 * read-only (core's `getDayEditState`). The unlock is this component's
 * state only: `DayPage` keys it by date, so changing days or leaving the
 * screen locks the day again. Today also offers "Novo hábito": in the
 * header, or as the empty state's action, and lists the overdue fixed-day
 * habits first (2.8.0, `useDayItems`).
 */
export function DayView({
	date,
	today,
	actions = false,
	panel = false,
	showUpcoming = true,
	backToToday,
	highlightedHabits,
	firstHabit,
	onFirstCreated,
}: {
	date: CalendarDate;
	today: CalendarDate;
	/** Enable row actions in the home panel and on day routes. */
	actions?: boolean;
	panel?: boolean;
	showUpcoming?: boolean;
	backToToday?: React.ReactNode;
	highlightedHabits?: readonly string[];
	firstHabit?: string;
	onFirstCreated?: (habitId: string) => void;
}) {
	const { day, view, toggle } = useDayItems(date);
	const { api } = useServices();
	const habits = useQuery({ ...habitsQuery(api), enabled: date === today });
	const editState = toggle.dateLocked
		? "past_locked"
		: getDayEditState(date, today);
	const [unlocked, setUnlocked] = useState(false);
	const isToday = date === today;
	const editable = isDayEditable(editState, unlocked);
	const hasHabits = (view?.items.length ?? 0) > 0;
	const hasExceptions = !!view?.exceptions?.length;
	const weekly = useWeeklyRange("1900-01-07", "9999-12-25");
	const hasWeekly = weekly.data?.routines.some(
		(r) =>
			r.start_date <= date &&
			(!r.lifecycle.end_date || r.lifecycle.end_date >= date)
	);
	const confirmedEmpty =
		!weekly.data?.routines.length &&
		!hasExceptions &&
		!hasHabits &&
		habits.data?.length === 0;
	const showCreate = isToday && (hasHabits || habits.isSuccess);

	const [weekday = "", ...rest] = formatLongDate(date).split(", ");

	return (
		<section
			aria-labelledby="day-title"
			className={
				panel
					? "flex min-w-0 flex-col gap-4 rounded-xl border border-night-border bg-night-surface p-5"
					: "mx-auto flex w-full max-w-2xl flex-col gap-6"
			}
		>
			<header
				className={
					panel
						? "flex flex-col items-start gap-4"
						: "flex flex-wrap items-end justify-between gap-4"
				}
			>
				{panel ? (
					<PanelDate date={date} today={today} />
				) : (
					<div className="flex flex-col gap-1">
						{/* first-letter, not capitalize: "5 de outubro", never "5 De Outubro". */}
						<p className="font-semibold text-night-muted first-letter:uppercase">
							{isToday ? "Hoje" : rest.join(", ")}
						</p>
						<h1
							id="day-title"
							className="font-display text-4xl font-bold tracking-tight first-letter:uppercase"
						>
							{weekday}{" "}
							<span className="text-night-subtle tabular-nums">
								{formatShortDate(date)}
							</span>
						</h1>
					</div>
				)}
				{showCreate && (
					<NewHabitDialog
						today={today}
						firstHabit={confirmedEmpty}
						onFirstCreated={onFirstCreated}
					/>
				)}
			</header>
			{backToToday}

			{day.isPending ? (
				<div className="flex flex-col gap-3" aria-busy="true">
					<Skeleton className="h-3 w-full" />
					<Skeleton className="h-12 w-full" />
					<Skeleton className="h-12 w-full" />
				</div>
			) : day.isError && !day.data ? (
				<ErrorState error={day.error} onRetry={() => day.refetch()} />
			) : view === null ? null : !hasHabits &&
			  !hasExceptions &&
			  hasWeekly ? null : !hasHabits && !hasExceptions && isToday ? (
				habits.isPending ? (
					<Skeleton className="h-12 w-full" />
				) : habits.isError ? (
					<ErrorState error={habits.error} onRetry={() => habits.refetch()} />
				) : (
					<p className="text-sm text-night-muted">
						{confirmedEmpty
							? "Nenhum hábito ainda"
							: "Nenhum hábito previsto para hoje."}
					</p>
				)
			) : !hasHabits && !hasExceptions ? (
				<EmptyState
					title="Nenhum hábito para este dia"
					description="Hábitos aparecem nos dias em que se repetem."
					action={
						<Link
							to="/habits"
							className={buttonVariants({ variant: "outline" })}
						>
							Gerenciar hábitos
						</Link>
					}
				/>
			) : (
				<DayContent
					date={date}
					actions={actions}
					items={view.items}
					progress={view.progress}
					recovered={view.recovered ?? 0}
					editable={editable}
					toggle={toggle}
					highlightedHabits={highlightedHabits}
					firstHabit={isToday ? firstHabit : undefined}
					bar={
						editState === "today" ? null : (
							<PastDayBar
								date={date}
								state={editState}
								backfillDays={BACKFILL_DAYS}
								unlocked={unlocked && !toggle.dateLocked}
								onUnlock={() => setUnlocked(true)}
								onLock={() => {
									toggle.dismissUndo();
									setUnlocked(false);
								}}
							/>
						)
					}
				/>
			)}

			{view?.exceptions?.length ? (
				<ExceptionNotes
					date={date}
					habits={view.exceptions}
					editable={actions && editable}
					merged={day.data?.merged_history_ids}
				/>
			) : null}

			{/* 2.16.0: on today (/today, /day/<today>), occurrences postponed away. */}
			{actions && isToday && view && (
				<MovedOutNotes items={view.movedOut} today={today} />
			)}

			<WeeklyDay date={date} today={today} />
			{isToday && showUpcoming && <UpcomingSection today={today} />}
		</section>
	);
}

function DayContent({
	date,
	actions,
	items,
	progress,
	recovered,
	editable,
	toggle,
	highlightedHabits,
	firstHabit,
	bar,
}: {
	date: CalendarDate;
	actions: boolean;
	items: readonly DayItem[];
	progress: DayProgress;
	recovered: number;
	editable: boolean;
	toggle: ReturnType<typeof useDayItems>["toggle"];
	highlightedHabits?: readonly string[];
	firstHabit?: string;
	/** Read-only notice or past-day editing controls, above the list. */
	bar: ReactNode;
}) {
	const { completed, possible } = progress;
	const ratio = completionRatio(completed, possible);

	return (
		<>
			{possible === 0 && !items.length ? null : possible === 0 ? (
				// Only overdue habits or deadline tasks not due: no "0 de 0" bar.
				<p className="text-sm text-night-muted">{extrasOnlyText(items)}</p>
			) : (
				<div className="flex flex-col gap-2">
					<Progress
						value={ratio * 100}
						aria-label="Progresso do dia"
						aria-valuetext={`${completed} de ${possible} hábitos concluídos`}
					/>
					<p className="text-sm text-night-muted tabular-nums">
						{completed} de {possible} concluídos ({formatPercent(ratio)})
					</p>
				</div>
			)}

			{recovered > 0 && (
				<p
					role="status"
					className="text-sm font-medium text-night-success tabular-nums"
				>
					{recoveredText(recovered)}
				</p>
			)}
			{bar}

			<DayItemsList
				date={date}
				items={items}
				editable={editable}
				actions={actions}
				toggle={toggle}
				highlightedHabits={highlightedHabits}
				firstHabit={firstHabit}
			/>
		</>
	);
}
