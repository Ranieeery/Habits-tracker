import { GoalControls } from "../habits/goal-controls.tsx";
import { useHabitGoals } from "@/lib/goals.ts";
import { goalAt } from "@habits/core";
import { useScheduleOptions } from "@/lib/use-schedule-options.ts";
import type { CalendarDate } from "@habits/contracts";
import {
	ARCHIVED_BADGE,
	type DayItem,
	deadlineDoneLabel,
	deadlineLabel,
	exceptionDate,
	descriptionFirstLine,
	hasDescription,
	overdueLabel,
	rescheduleAvailability,
	rescheduledLabel,
} from "@habits/core";
import {
	ArchiveIcon,
	CalendarArrowUpIcon,
	CalendarClock,
	CalendarRange,
} from "lucide-react";
import { useEffect, useId, useMemo, useRef } from "react";
import { Button } from "@/components/ui/button.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { DescriptionPopover } from "@/features/habits/description-popover.tsx";
import { pulse, release } from "@/features/heatmap/pulse.ts";
import { usePrefersReducedMotion } from "@/lib/use-reduced-motion.ts";
import { errorMessage } from "@/lib/errors.ts";
import { cn } from "@/lib/utils.ts";
import {
	type HabitActionHandler,
	HabitActionsButton,
	HabitRowMenu,
	type RescheduleMenu,
} from "./habit-actions-menu.tsx";
import type {
	CompletionToggle,
	ToggleVariables,
} from "./use-toggle-completion.ts";

/**
 * One habit of a day with its checkbox: the whole row is the target (44px+).
 * Shared by the day view and the heatmap's "Hoje" panel. Checking pulses the
 * box and unchecking dips it (both skipped with reduced motion). An overdue
 * habit (2.8.0) carries the "Atrasado desde 11/10" badge (icon and text,
 * never color alone), read as "Nome, atrasado desde 11 de outubro".
 * 2.15.0: with `onAction` (the Hoje tab, `/today`, and since 2.16.1 the
 * days of `/day/*`), the actions menu, from the always visible "more
 * options" button at the end and from a right click inside the row; on the
 * heatmap's "Hoje" panel neither. Also the "Arquivado" badge of a habit
 * archived today or later that a day still lists. Memoized: it takes the
 * item from `dayItems` (memoized by the day) and stable handlers, and
 * builds its labels itself. 2.16.0: a postponed occurrence living on this
 * day carries "Adiado de 20/10" (icon and text; an overdue one keeps
 * "Atrasado desde" with a discreet "· adiado"), and the menu offers "Adiar"
 * as core's `rescheduleAvailability` says.
 */
export function DayHabitItem({
	item,
	date,
	today,
	editable,
	onToggle,
	onAction,
	completion,
	highlighted = false,
	firstHabit = false,
}: {
	item: DayItem;
	date: CalendarDate;
	/** The user's today (for "Adiar" and the badges' years). */
	today: CalendarDate;
	editable: boolean;
	onToggle: (change: ToggleVariables) => void;
	completion: ReturnType<CompletionToggle["rows"]["get"]>;
	highlighted?: boolean;
	firstHabit?: boolean;
	/** The actions menu (`/today` and `/day/*`); absent on the home panel. */
	onAction?: HabitActionHandler;
}) {
	const { habit, done: completed } = item;
	const overdue =
		item.overdueSince === null
			? null
			: overdueLabel(item.overdueSince, date, item.rescheduledFrom ?? null);
	// 2.16.0: "Adiado de 20/10" (an overdue one says it in its own badge).
	const moved =
		item.rescheduledFrom !== undefined && overdue === null
			? rescheduledLabel(item.rescheduledFrom, today)
			: null;
	const { options } = useScheduleOptions();
	const effective = item.overdueSince ?? date;
	const goals = useHabitGoals(habit.id);
	const quantitative =
		goalAt(
			goals.history,
			item.rescheduledFrom ??
				options.reschedules.byHabit.get(habit.id)?.byEffective.get(effective)
					?.original ??
				effective
		).type !== "binary";
	const count = item.overdueSince
		? (options.reschedules.byHabit.get(habit.id)?.byEffective.get(effective)
				?.count ?? 0)
		: (item.rescheduleCount ?? 0);
	const reschedule = useMemo(
		(): RescheduleMenu => ({
			availability: rescheduleAvailability(item.habit, {
				date: effective,
				today,
				overdue: item.overdueSince !== null,
				done: item.done,
				rescheduledFrom: item.rescheduledFrom ?? null,
				count,
			}),
			occurrence: {
				exceptionDate:
					editable && !completion?.pending ? exceptionDate(item, date) : null,
				original: item.rescheduledFrom ?? effective,
				effective,
				count,
			},
		}),
		[item, date, today, editable, completion?.pending, count, effective]
	);
	// An open deadline task (2.13.0): "Até 20/10 · faltam 7 dias".
	const due = item.dueDate === null ? null : deadlineLabel(item.dueDate, date);
	// A deadline task first completed on another day (2.13.0): "Já concluída
	// em 22/10", shown checked and disabled (no second completion).
	const doneOn =
		item.completedOn === null
			? null
			: deadlineDoneLabel(item.completedOn, date);
	const id = useId();
	const lineId = useId();
	const statusId = useId();
	const firstHintId = useId();
	// 2.12.0: the description's first line under the name.
	const firstLine = descriptionFirstLine(habit.description);
	const box = useRef<HTMLButtonElement>(null);
	const reducedMotion = usePrefersReducedMotion();
	const archived = habit.archived_at !== null;
	const pending = completion?.pending === true;
	const failure = completion?.error;
	useEffect(() => {
		if (firstHabit) box.current?.focus();
	}, [firstHabit]);

	const row = (
		<li
			className={cn(
				"flex flex-wrap items-center gap-x-1 rounded-lg",
				highlighted && "bg-night-accent/15"
			)}
		>
			{(goals.isPending || goals.isError) &&
			!goals.history.length &&
			habit.schedule.type !== "once" &&
			habit.schedule.type !== "deadline" ? (
				<span role="status" className="min-w-0 flex-1 text-sm text-night-muted">
					{habit.name +
						" · " +
						(goals.isError
							? "Não foi possível carregar a meta."
							: "Carregando meta…")}
				</span>
			) : quantitative ? (
				<GoalControls
					habit={habit}
					today={today}
					date={date}
					origin={item.rescheduledFrom ?? effective}
					firstHabit={firstHabit}
					description={firstLine}
					day
					editable={editable && !archived}
					badge={overdue?.text ?? moved?.text}
				/>
			) : (
				<label
					htmlFor={id}
					className={cn(
						"flex min-h-touch min-w-0 flex-1 items-center gap-3 rounded-lg px-2 py-1.5 motion-safe:transition-colors motion-safe:duration-150",
						editable
							? "cursor-pointer hover:bg-night-surface-raised"
							: "cursor-default"
					)}
				>
					<Checkbox
						completion
						ref={box}
						id={id}
						// Explicit: a hidden text inside the label would be read with a
						// space before the comma ("Nome , atrasado…").
						// The description line is not part of the name: it describes it.
						aria-label={[
							habit.name,
							overdue?.spoken,
							due?.spoken,
							moved?.spoken,
							doneOn?.spoken,
							archived && "arquivado",
						]
							.filter(Boolean)
							.join(", ")}
						aria-describedby={
							[
								firstLine && lineId,
								(pending || failure) && statusId,
								firstHabit && !completed && firstHintId,
							]
								.filter(Boolean)
								.join(" ") || undefined
						}
						aria-disabled={pending || undefined}
						checked={completed || doneOn !== null}
						disabled={!editable || doneOn !== null}
						onCheckedChange={(checked) => {
							if (pending) return;
							const value = checked === true;
							if (!reducedMotion) (value ? pulse : release)(box.current);
							onToggle({
								habitId: habit.id,
								habitName: habit.name,
								completed: value,
							});
						}}
					/>
					<span className="flex min-w-0 flex-1 flex-col gap-0.5">
						<span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
							<span
								className={cn(
									"min-w-0 font-medium break-words motion-safe:transition-colors motion-safe:duration-150",
									completed && "text-night-muted line-through"
								)}
							>
								{habit.name}
							</span>
							{overdue && (
								<span
									aria-hidden="true"
									className="inline-flex items-center gap-1 rounded-md border border-night-warning/60 bg-night-warning-surface px-1.5 py-0.5 text-xs font-medium whitespace-nowrap text-night-warning"
								>
									<CalendarClock className="size-3.5 shrink-0" />
									{overdue.text}
								</span>
							)}
							{due && (
								<span
									aria-hidden="true"
									className={cn(
										"inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-xs font-medium whitespace-nowrap",
										due.dueToday
											? "border-night-warning/60 bg-night-warning-surface text-night-warning"
											: "border-night-accent/40 bg-night-accent/15 text-night-accent-text"
									)}
								>
									<CalendarRange className="size-3.5 shrink-0" />
									{due.text}
								</span>
							)}
							{moved && (
								<span
									aria-hidden="true"
									className="inline-flex items-center gap-1 rounded-md border border-night-border-strong px-1.5 py-0.5 text-xs font-medium whitespace-nowrap text-night-muted"
								>
									<CalendarArrowUpIcon className="size-3.5 shrink-0" />
									{moved.text}
								</span>
							)}
							{item.mergedHistory && (
								<span className="text-xs text-night-muted">
									Histórico unificado · desfaça a união para editar
								</span>
							)}
							{archived && (
								<span
									aria-hidden="true"
									className="inline-flex items-center gap-1 rounded-md border border-night-border-strong px-1.5 py-0.5 text-xs font-medium whitespace-nowrap text-night-muted"
								>
									<ArchiveIcon className="size-3.5 shrink-0" />
									{ARCHIVED_BADGE}
								</span>
							)}
							{doneOn && (
								<span aria-hidden="true" className="text-xs text-night-muted">
									{doneOn.text}
								</span>
							)}
						</span>
						{firstLine && (
							<span
								id={lineId}
								className={cn(
									"truncate text-sm text-night-muted motion-safe:transition-opacity motion-safe:duration-150",
									completed && "opacity-70"
								)}
							>
								{firstLine}
							</span>
						)}
						{firstHabit && !completed && (
							<span id={firstHintId} className="text-sm text-night-muted">
								Marque para registrar o primeiro dia.
							</span>
						)}
					</span>
				</label>
			)}
			{/* Its own target, outside the label: marking stays a click on the row. */}
			{hasDescription(habit) && <DescriptionPopover habit={habit} />}
			{onAction && (
				<HabitActionsButton
					habit={habit}
					reschedule={reschedule}
					onAction={onAction}
				/>
			)}
			{pending && (
				<p
					id={statusId}
					role="status"
					className="w-full px-2 pb-1 text-sm text-night-muted"
				>
					Salvando…
				</p>
			)}
			{failure && completion && (
				<div className="flex w-full flex-wrap items-center gap-x-3 px-2 pb-1 text-sm">
					<div id={statusId} role="alert" className="text-night-danger">
						<p>Não foi possível salvar</p>
						<p>{errorMessage(failure)}</p>
					</div>
					{editable && (
						<Button
							variant="ghost"
							size="sm"
							aria-label={`Tentar novamente: ${habit.name}`}
							onClick={() => {
								box.current?.focus();
								onToggle(completion.change);
							}}
						>
							Tentar novamente
						</Button>
					)}
				</div>
			)}
		</li>
	);
	return onAction ? (
		<HabitRowMenu habit={habit} reschedule={reschedule} onAction={onAction}>
			{row}
		</HabitRowMenu>
	) : (
		row
	);
}
