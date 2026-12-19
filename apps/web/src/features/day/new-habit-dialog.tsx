import { finishHabitSave } from "@habits/core";
import type { CalendarDate } from "@habits/contracts";
import { newHabitNotice, NO_RESCHEDULES } from "@habits/core";
import { PlusIcon } from "lucide-react";
import { useRef, useState } from "react";
import { DiscardChangesDialog } from "@/components/discard-changes-dialog.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
	Dialog,
	DialogContent,
	DialogTrigger,
} from "@/components/ui/dialog.tsx";
import { errorMessage } from "@/lib/errors.ts";
import { isUnauthorized } from "@/lib/query-client.ts";
import { useServices } from "@/lib/services.ts";
import { useUserTimeZone } from "@/lib/use-today.ts";
import { HabitForm } from "../habits/habit-form.tsx";
import { useDiscardGuard } from "../habits/use-discard-guard.ts";
import { useCreateHabitToday } from "./use-create-habit-today.ts";

/**
 * "Novo hábito" on today's view: a dialog with the habits form (every
 * weekday selected, starting today), creating the habit. Radix traps the focus,
 * closes on Esc and gives the focus back to this button. With unsaved
 * changes, closing asks first (2.16.2, `useDiscardGuard`).
 */
export function NewHabitDialog({
	today,
	className,
	firstHabit = false,
	onFirstCreated,
}: {
	today: CalendarDate;
	className?: string;
	firstHabit?: boolean;
	onFirstCreated?: (habitId: string) => void;
}) {
	const { newId } = useServices();
	const timeZone = useUserTimeZone();
	const create = useCreateHabitToday(today);
	// The id of the habit being created: one per opening, null when closed.
	const [habitId, setHabitId] = useState<string | null>(null);
	const [compact, setCompact] = useState(firstHabit);
	const focusFirst = useRef<string | null>(null);

	const close = () => {
		if (!create.isPending) setHabitId(null);
	};
	const guard = useDiscardGuard(close);

	const onOpenChange = (open: boolean) => {
		if (open) {
			focusFirst.current = null;
			create.reset();
			setCompact(firstHabit);
			setHabitId(newId());
		} else if (!create.isPending) {
			guard.onOpenChange(false);
		}
	};

	const error =
		create.error && !isUnauthorized(create.error)
			? `Não foi possível criar o hábito. ${errorMessage(create.error)}`
			: undefined;

	return (
		<Dialog open={habitId !== null} onOpenChange={onOpenChange}>
			<DialogTrigger asChild>
				<Button variant="outline" className={className}>
					<PlusIcon className="text-night-accent-text" aria-hidden="true" />
					{firstHabit ? "Criar primeiro hábito" : "Novo hábito"}
				</Button>
			</DialogTrigger>
			<DialogContent
				className="flex flex-col gap-0 overflow-hidden p-0"
				onCloseAutoFocus={(event) => {
					if (!focusFirst.current || !onFirstCreated) return;
					event.preventDefault();
					onFirstCreated(focusFirst.current);
				}}
			>
				{habitId && (
					<HabitForm
						onWeeklySaved={() => setHabitId(null)}
						dialogTitle="Novo hábito"
						key={habitId}
						today={today}
						timeZone={timeZone}
						submitLabel="Criar"
						autoFocusName
						firstHabit={compact}
						allowArchivedReuse
						onDirtyChange={guard.onDirtyChange}
						pending={create.isPending}
						error={error}
						saveError={create.error}
						onSubmit={({ saveGoal, ...values }) =>
							values.schedule &&
							create.submit(
								{ id: habitId, ...values, schedule: values.schedule },
								(habit) => {
									finishHabitSave(saveGoal, habitId, () => {
										if (
											compact &&
											habit &&
											onFirstCreated &&
											newHabitNotice(habit, today, {
												timeZone,
												reschedules: NO_RESCHEDULES,
											}) === null
										) {
											focusFirst.current = habit.id;
										}
										setHabitId(null);
									});
								}
							)
						}
					/>
				)}
				<DiscardChangesDialog {...guard.confirm} />
			</DialogContent>
		</Dialog>
	);
}
