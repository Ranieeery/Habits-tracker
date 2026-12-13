import type { CalendarDate } from "@habits/contracts";
import type { DayItem } from "@habits/core";
import { CalendarRange } from "lucide-react";
import { useId } from "react";
import { EditHabitDialog } from "@/features/habits/edit-habit-dialog.tsx";
import { useToday } from "@/lib/use-today.ts";
import { DayHabitItem } from "./day-habit-item.tsx";
import { ExceptionDialog } from "./occurrence-exceptions.tsx";
import { RescheduleDialog } from "./reschedule-dialog.tsx";
import { useHabitActions } from "./use-habit-actions.ts";
import type { CompletionToggle } from "./use-toggle-completion.ts";

/**
 * A day's rows (`useDayItems`): overdue habits first with their badge, then
 * the day's habits, then (today, 2.13.0) the open deadline tasks under "Com
 * prazo", by due date. Shared by the day view and the heatmap's "Hoje" panel.
 * 2.15.0: with `actions` (the Hoje tab, `/today`, and since 2.16.1 the days
 * of `/day/*`; never the home panel), every row has the
 * habit's actions menu, with one edit dialog for the whole list; 2.16.0:
 * also "Adiar" (one postponement dialog for the list) on the rows whose
 * occurrence lives on the day shown.
 */
export function DayItemsList({
	date,
	items,
	editable,
	actions = false,
	toggle,
	highlightedHabits,
	firstHabit,
}: {
	date: CalendarDate;
	items: readonly DayItem[];
	editable: boolean;
	actions?: boolean;
	toggle: CompletionToggle;
	highlightedHabits?: readonly string[];
	firstHabit?: string;
}) {
	const headingId = useId();
	const menu = useHabitActions();
	const today = useToday();
	const row = (item: DayItem) => (
		<DayHabitItem
			key={item.habit.id}
			item={item}
			date={date}
			today={today}
			editable={editable && !toggle.dateLocked && !item.mergedHistory}
			completion={toggle.rows.get(item.habit.id)}
			onToggle={toggle.mutate}
			highlighted={highlightedHabits?.includes(item.habit.id) ?? false}
			firstHabit={item.habit.id === firstHabit}
			onAction={actions && !item.mergedHistory ? menu.onAction : undefined}
		/>
	);
	const dayRows = items.filter((item) => item.dueDate === null);
	const deadlineRows = items.filter((item) => item.dueDate !== null);
	return (
		<div className="flex flex-col gap-3">
			{dayRows.length > 0 && (
				<ul className="-mx-2 flex flex-col">{dayRows.map(row)}</ul>
			)}
			{deadlineRows.length > 0 && (
				<section aria-labelledby={headingId} className="flex flex-col gap-1">
					<h3
						id={headingId}
						className="flex items-center gap-2 text-sm font-semibold text-night-muted"
					>
						<CalendarRange
							className="size-4 text-night-accent-text"
							aria-hidden="true"
						/>
						Com prazo
					</h3>
					<ul className="-mx-2 flex flex-col">{deadlineRows.map(row)}</ul>
				</section>
			)}
			{actions && menu.editing && (
				<EditHabitDialog
					habit={menu.editing}
					open={menu.open}
					onOpenChange={menu.setOpen}
				/>
			)}
			{actions && editable && menu.exception && (
				<ExceptionDialog
					{...menu.exception}
					day={date}
					onClose={() => menu.setException(null)}
				/>
			)}
			{actions && menu.postponing && (
				<RescheduleDialog
					habit={menu.postponing.habit}
					occurrence={menu.postponing.occurrence}
					open={menu.postponeOpen}
					onOpenChange={menu.setPostponeOpen}
				/>
			)}
		</div>
	);
}
