import { GoalControls } from "../habits/goal-controls.tsx";
import { useHabitGoals } from "@/lib/goals.ts";
import { goalAt } from "@habits/core";
import type { CalendarDate, Habit } from "@habits/contracts";
import {
	formatDayMonthYear,
	isWithinWriteWindow,
	overdueReschedule,
	type ScheduleOptions,
} from "@habits/core";
import { CheckIcon } from "lucide-react";
import { useState } from "react";
import { FieldError } from "@/components/states.tsx";
import { Button } from "@/components/ui/button.tsx";
import { ExceptionDialog } from "@/features/day/occurrence-exceptions.tsx";
import { RescheduleDialog } from "@/features/day/reschedule-dialog.tsx";
import type { CompletionToggle } from "@/features/day/use-toggle-completion.ts";
import { errorMessage } from "@/lib/errors.ts";

/** Completing is a write on today. The other actions target the missed date. */
export function OverdueActions({
	habit,
	since,
	today,
	toggle,
	options,
	locked,
}: {
	habit: Habit;
	since: CalendarDate;
	today: CalendarDate;
	toggle: CompletionToggle;
	options: ScheduleOptions;
	locked: boolean;
}) {
	const [dialog, setDialog] = useState<"move" | "excuse" | null>(null);
	const completion = toggle.rows.get(habit.id);
	const pending = toggle.dateLocked || completion?.pending;
	const goals = useHabitGoals(habit.id);
	const quantitative =
		goalAt(
			goals.history,
			options.reschedules.byHabit.get(habit.id)?.byEffective.get(since)
				?.original ?? since
		).type !== "binary";
	const occurrence = overdueReschedule(habit, since, today, options);
	const { availability } = occurrence;
	const canExcuse = !locked && isWithinWriteWindow(since, today);
	return (
		<div className="w-full min-w-0 border-t border-night-border pt-2 pl-2 sm:pl-11">
			<div
				role="group"
				aria-label={`Atraso de ${habit.name}`}
				className="flex flex-wrap items-center gap-1"
			>
				<span className="mr-auto basis-full text-xs text-night-muted sm:basis-auto">
					Pendente desde {formatDayMonthYear(since)}
				</span>
				{(goals.isPending || goals.isError) &&
				!goals.history.length &&
				habit.schedule.type !== "once" &&
				habit.schedule.type !== "deadline" ? (
					<span
						role="status"
						className="min-w-0 flex-1 text-sm text-night-muted"
					>
						{goals.isError
							? "Não foi possível carregar a meta."
							: "Carregando meta…"}
					</span>
				) : quantitative ? (
					<GoalControls
						habit={habit}
						today={today}
						origin={since}
						editable={!locked}
					/>
				) : (
					<Button
						size="sm"
						variant="outline"
						aria-label={`Concluir ${habit.name} hoje`}
						disabled={pending}
						onClick={() =>
							toggle.mutate({
								habitId: habit.id,
								habitName: habit.name,
								completed: true,
							})
						}
					>
						<CheckIcon
							className="size-4 text-night-accent-text"
							aria-hidden="true"
						/>
						Concluir
					</Button>
				)}
				{!locked && availability.state !== "hidden" && (
					<Button
						size="sm"
						variant="ghost"
						aria-label={`Adiar ${habit.name}`}
						disabled={pending || availability.state === "disabled"}
						onClick={() => setDialog("move")}
					>
						Adiar
					</Button>
				)}
				{canExcuse && (
					<Button
						size="sm"
						variant="ghost"
						aria-label={`Dispensar ${habit.name}`}
						disabled={pending}
						onClick={() => setDialog("excuse")}
					>
						Dispensar
					</Button>
				)}
			</div>
			{!locked && availability.state === "disabled" && (
				<p className="text-xs text-night-muted">{availability.reason}</p>
			)}
			{completion?.error ? (
				<FieldError>{errorMessage(completion.error)}</FieldError>
			) : null}
			{dialog === "excuse" && (
				<ExceptionDialog
					habit={habit}
					date={since}
					day={today}
					kind="excused"
					onClose={() => setDialog(null)}
				/>
			)}
			{dialog === "move" && (
				<RescheduleDialog
					habit={habit}
					occurrence={occurrence}
					open
					onOpenChange={(open) => {
						if (!open) setDialog(null);
					}}
				/>
			)}
		</div>
	);
}
