import type { CalendarDate } from "@habits/contracts";
import { DAY_ORDER_LABELS, type DayItem } from "@habits/core";
import { CalendarRange, ChevronDown } from "lucide-react";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button.tsx";
import { Select } from "@/components/ui/select.tsx";
import { useDayOrder } from "./use-day-order.ts";
import { EditHabitDialog } from "@/features/habits/edit-habit-dialog.tsx";
import { useToday } from "@/lib/use-today.ts";
import { DayHabitItem } from "./day-habit-item.tsx";
import { ExceptionDialog } from "./occurrence-exceptions.tsx";
import { RescheduleDialog } from "./reschedule-dialog.tsx";
import { useHabitActions } from "./use-habit-actions.ts";
import type { CompletionToggle } from "./use-toggle-completion.ts";

/** Group today without changing the synced order or the history view. */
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
	const completedId = useId();
	const [expanded, setExpanded] = useState(true);
	const {
		groups: { regular: dayRows, deadlines: deadlineRows, completed },
		container,
		disclosure,
		order,
		changeOrder,
		onToggle,
	} = useDayOrder(items, date === today, toggle);
	const row = (item: DayItem) => (
		<DayHabitItem
			key={item.habit.id}
			item={item}
			date={date}
			today={today}
			editable={editable && !toggle.dateLocked && !item.mergedHistory}
			completion={toggle.rows.get(item.habit.id)}
			onToggle={onToggle}
			highlighted={highlightedHabits?.includes(item.habit.id) ?? false}
			firstHabit={!item.done && item.habit.id === firstHabit}
			onAction={actions && !item.mergedHistory ? menu.onAction : undefined}
		/>
	);
	return (
		<div ref={container} className="flex flex-col gap-3">
			{date === today && items.length > 0 && (
				<Select
					className="w-full text-sm"
					aria-label="Ordem de hoje"
					value={order}
					onChange={(event) => changeOrder(event.target.value)}
				>
					<option value="pending">{DAY_ORDER_LABELS.pending}</option>
					<option value="custom">{DAY_ORDER_LABELS.custom}</option>
				</Select>
			)}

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

			{completed.length > 0 && (
				<div className="border-t border-night-border">
					<Button
						ref={disclosure}
						variant="ghost"
						className="w-full justify-between px-0"
						aria-expanded={expanded}
						aria-controls={completedId}
						onClick={() => setExpanded(!expanded)}
					>
						Concluídos ({completed.length})
						<ChevronDown
							aria-hidden="true"
							className={expanded ? "size-4 rotate-180" : "size-4"}
						/>
					</Button>
					<ul id={completedId} hidden={!expanded} className="-mx-2">
						{completed.map(row)}
					</ul>
				</div>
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
