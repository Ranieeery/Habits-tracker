import { EvolutionTrigger } from "../insights/evolution-trigger.tsx";
import { GoalControls } from "../habits/goal-controls.tsx";
import {
	type CalendarDate,
	type DesktopHabitClassification,
	type Habit,
	isSupportedSchedule,
} from "@habits/contracts";
import {
	deadlineLabel,
	managementLabels,
	type ManagementItem,
	parseDescription,
	formatSchedule,
	formatDayMonthYear,
	effectiveDueDate,
	formatRelativeDate,
	nextOccurrence,
	overdueLabel,
	periodLabel,
	routineStatus,
} from "@habits/core";
import { DescriptionText } from "@/components/description-text.tsx";
import type { CSSProperties, ReactNode, Ref } from "react";
import { useScheduleOptions } from "@/lib/use-schedule-options.ts";
import { cn } from "@/lib/utils.ts";
import { ScheduleStrip } from "./schedule-summary.tsx";

/**
 * "Hoje" when it happens today, otherwise when it happens next (2.16.0: on
 * the effective date of a postponed occurrence).
 */
export function NextBadge({
	habit,
	today,
}: {
	habit: Habit;
	today: CalendarDate;
}) {
	const { options } = useScheduleOptions();
	if (habit.archived_at !== null) return null;
	if (routineStatus(habit, today) === "paused") return null;
	// A task with a deadline (2.13.0): how long is left, or overdue.
	const due = effectiveDueDate(habit, options.reschedules);
	if (due) {
		const label =
			due < today
				? {
						text: overdueLabel(due, today).text,
						dueToday: false,
						late: true,
					}
				: { ...deadlineLabel(due, today), late: false };
		return (
			<span
				className={cn(
					"rounded-full px-2 py-0.5 text-xs font-semibold",
					label.late || label.dueToday
						? "bg-night-warning-surface text-night-warning"
						: "bg-night-accent/15 text-night-accent-text"
				)}
			>
				{label.text}
			</span>
		);
	}
	const next = nextOccurrence(habit, today, options);
	if (next === null) return null;
	if (next === today) {
		return (
			<span className="rounded-full bg-night-surface-raised px-2 py-0.5 text-xs font-semibold text-night-foreground">
				Hoje
			</span>
		);
	}
	return (
		<span className="rounded-full border border-night-border px-2 py-0.5 text-xs text-night-muted">
			Próxima: {formatRelativeDate(next, today)}
		</span>
	);
}

export interface HabitCardProps {
	management?: ManagementItem;
	inArchive?: boolean;
	habit: Habit;
	today: CalendarDate;
	/** Past single dates and archived habits. */
	muted?: boolean;
	/** The drag handle (reorderable lists only). */
	handle?: ReactNode;
	actions: ReactNode;
	overdueActions?: ReactNode;
	classification?: DesktopHabitClassification | null;
	merged?: boolean;
	ref?: Ref<HTMLLIElement>;
	style?: CSSProperties;
	className?: string;
}

/** One habit in the habits screen: name, when it happens, and its actions. */
export function HabitCard({
	management,
	inArchive,
	habit,
	today,
	muted = false,
	handle,
	actions,
	overdueActions,
	classification,
	merged = false,
	ref,
	style,
	className,
}: HabitCardProps) {
	const supported = isSupportedSchedule(habit.schedule);
	const period = periodLabel(habit, today);
	return (
		<li
			ref={ref}
			style={style}
			data-habit-id={habit.id}
			className={cn(
				"flex flex-wrap items-center gap-2 rounded-xl border border-night-border bg-night-surface py-3 pr-2 transition-colors hover:border-night-border-strong",
				handle ? "pl-1" : "pl-4",
				className
			)}
		>
			{handle}
			<div className="flex min-w-0 flex-1 basis-32 flex-col gap-2">
				<div className="flex flex-wrap items-center gap-x-3 gap-y-1">
					<span
						className={cn(
							"min-w-0 break-words",
							muted ? "text-night-muted" : "font-semibold"
						)}
					>
						{habit.name}
					</span>
					{inArchive && (
						<span className="rounded-full border border-night-border-strong px-2 py-0.5 text-xs font-medium text-night-muted">
							Em Arquivados
						</span>
					)}
					{classification && (
						<span className="text-xs text-night-muted">
							{classification === "routine"
								? "Rotina"
								: merged
									? "Tarefa unida"
									: "Tarefa"}
						</span>
					)}
					{management &&
						!(
							period &&
							(management.status === "paused" || management.status === "ended")
						) && (
							<span
								className={
									management.status === "overdue"
										? "text-xs font-semibold text-night-warning"
										: "text-xs font-medium text-night-accent-text"
								}
							>
								{managementLabels[management.status]}
								{management.completedOn &&
									(management.status === "completed"
										? " em "
										: " · Concluída em ") +
										formatDayMonthYear(management.completedOn)}
							</span>
						)}
					{supported && !muted && <NextBadge habit={habit} today={today} />}
				</div>
				{period && <span className="text-sm text-night-muted">{period}</span>}
				{supported ? (
					<ScheduleStrip habit={habit} today={today} muted={muted} />
				) : (
					<p className="flex flex-wrap items-center gap-2 text-xs text-night-muted">
						<span className="rounded-sm border border-night-danger px-1 font-semibold text-night-danger">
							Incompatível
						</span>
						Atualize o app para ver a repetição.
					</p>
				)}
			</div>
			<div className="ml-auto flex max-w-full flex-wrap items-center justify-end">
				{supported && (
					<EvolutionTrigger
						id={management?.primaryId ?? habit.id}
						name={habit.name}
					/>
				)}
				{actions}
			</div>
			{!overdueActions && supported && (
				<GoalControls habit={habit} today={today} />
			)}
			{overdueActions}
			{management && management.occurrences.length > 0 && (
				<details className="w-full min-w-0 border-t border-night-border">
					<summary className="min-h-touch cursor-pointer py-3 text-sm font-semibold text-night-accent-text">
						Ocorrências vinculadas ({management.occurrences.length})
					</summary>
					<ul className="space-y-3">
						{management.occurrences.map((row) => (
							<li key={row.habit.id} className="break-words text-sm">
								<strong>{row.habit.name}</strong>
								{row.habit.id === management.primaryId && " · Principal"}
								<p className="text-night-muted">
									{formatSchedule(row.habit.schedule)} ·{" "}
									{managementLabels[row.status]}
									{row.completedOn &&
										(row.status === "completed" ? " em " : " · Concluída em ") +
											formatDayMonthYear(row.completedOn)}
								</p>
								{row.habit.description && (
									<DescriptionText
										blocks={parseDescription(row.habit.description)}
									/>
								)}
							</li>
						))}
					</ul>
				</details>
			)}
		</li>
	);
}
