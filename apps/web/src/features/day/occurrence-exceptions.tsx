import { useHabitGoals } from "@/lib/goals.ts";
import { goalVersionAt, goalValue, goalProgress } from "@habits/core";
import { useScheduleOptions } from "@/lib/use-schedule-options.ts";
import {
	EXCEPTION_REASON_MAX_LENGTH,
	type CalendarDate,
	type ExceptionChange,
	type Habit,
	type OccurrenceException,
} from "@habits/contracts";
import { exceptionAt, formatDayMonthYear } from "@habits/core";
import { useMutation } from "@tanstack/react-query";
import { CircleMinusIcon, CircleXIcon, Undo2Icon } from "lucide-react";
import { useId, useState } from "react";
import { toast } from "sonner";
import { FieldError } from "@/components/states.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { errorMessage } from "@/lib/errors.ts";
import { invalidateHabitData, setException } from "@/lib/queries.ts";
import { useServices } from "@/lib/services.ts";

function useException(
	onSaved?: (habit: Habit, change: ExceptionChange) => void
) {
	const { api } = useServices();
	return useMutation({
		mutationFn: ({
			habit,
			change,
		}: {
			habit: Habit;
			change: ExceptionChange;
		}) => setException(api, habit.id, change),
		onError: (error, { change }) => {
			if (!change.exception)
				toast.error("Não foi possível desfazer", {
					description: errorMessage(error),
				});
		},
		onSuccess: (_data, { habit, change }) => {
			onSaved?.(habit, change);
			if (!change.exception) toast.success("Ocorrência restaurada");
		},
		onSettled: (_data, _error, _input, _result, { client }) =>
			invalidateHabitData(client),
	});
}

export function ExceptionDialog({
	habit,
	date,
	day,
	kind,
	onClose,
}: {
	habit: Habit;
	date: CalendarDate;
	day: CalendarDate;
	kind: OccurrenceException["kind"];
	onClose: () => void;
}) {
	const missed = kind === "missed";
	const { entries, history } = useHabitGoals(habit.id);
	const { options } = useScheduleOptions();
	const origin =
		options.reschedules.byHabit.get(habit.id)?.byEffective.get(date)
			?.original ?? date;
	const goal = goalVersionAt(history, origin)?.goal;
	const partial =
		goal && goal.type !== "binary"
			? goalProgress(
					goal,
					entries.filter((e) => e.mutation.origin_date === origin)
				)?.total
			: 0;
	const { mutate: undo } = useException();
	const { mutate, isPending, error } = useException((habit, { exception }) => {
		if (!exception) return;
		// An overdue row disappears from today. Its permanent undo lives on the missed date.
		if (date !== day)
			toast(missed ? "Falta registrada" : "Ocorrência dispensada", {
				description: habit.name + " · " + formatDayMonthYear(date),
				duration: 6000,
				action: {
					label: "Desfazer",
					onClick: () =>
						undo({
							habit,
							change: { date, expected: exception, exception: null },
						}),
				},
			});
		onClose();
	});
	const field = useId();
	const [reason, setReason] = useState("");
	const title = missed ? "Registrar falta" : "Dispensar ocorrência";
	return (
		<Dialog
			open
			onOpenChange={(open) => {
				if (!open && !isPending) onClose();
			}}
		>
			<DialogContent hideClose={isPending}>
				<DialogHeader>
					<DialogTitle>{title}</DialogTitle>
					<DialogDescription className="wrap-anywhere">
						<strong className="text-night-foreground">{habit.name}</strong> em{" "}
						{formatDayMonthYear(date)}.{" "}
						{missed
							? "A falta conta como uma ocorrência não concluída na taxa do dia."
							: "Esta ocorrência sai da meta do dia sem reduzir a taxa de conclusão."}
						{!!partial && goal && goal.type !== "binary" && (
							<strong className="block">
								O saldo de {goalValue(partial, goal)} ficará guardado no
								histórico.
							</strong>
						)}
					</DialogDescription>
				</DialogHeader>
				<form
					className="flex flex-col gap-4"
					onSubmit={(event) => {
						event.preventDefault();
						if (isPending) return;
						const exception: OccurrenceException = {
							date,
							kind,
							...(missed && reason.trim() && { reason: reason.trim() }),
						};
						mutate({ habit, change: { date, expected: null, exception } });
					}}
				>
					{missed && (
						<div className="flex flex-col gap-2">
							<label htmlFor={field} className="text-sm font-medium">
								Justificativa (opcional)
							</label>
							<Textarea
								id={field}
								value={reason}
								disabled={isPending}
								maxLength={EXCEPTION_REASON_MAX_LENGTH}
								onChange={(e) => setReason(e.target.value)}
							/>
						</div>
					)}
					{error && <FieldError>{errorMessage(error)}</FieldError>}
					<div className="flex flex-wrap justify-end gap-2">
						<Button
							variant="outline"
							type="button"
							onClick={onClose}
							disabled={isPending}
						>
							Cancelar
						</Button>
						<Button type="submit" disabled={isPending}>
							{isPending ? "Salvando…" : title}
						</Button>
					</div>
				</form>
			</DialogContent>
		</Dialog>
	);
}

export function ExceptionNotes({
	habits,
	date,
	editable,
	merged,
}: {
	habits: readonly Habit[];
	date: CalendarDate;
	editable: boolean;
	merged?: readonly string[];
}) {
	const { mutate, isPending } = useException();
	return (
		<ul aria-label="Dispensas e faltas" className="flex flex-col gap-2">
			{habits.map((habit) => {
				const expected = exceptionAt(habit, date);
				if (!expected) return null;
				const missed = expected.kind === "missed";
				const Icon = missed ? CircleXIcon : CircleMinusIcon;
				return (
					<li key={habit.id} className="flex min-h-touch items-start gap-3">
						<Icon
							aria-hidden="true"
							className={
								missed
									? "mt-3 size-5 shrink-0 text-night-warning"
									: "mt-3 size-5 shrink-0 text-night-muted"
							}
						/>
						<div className="min-w-0 flex-1 wrap-anywhere py-1">
							<p className="font-medium">{habit.name}</p>
							<p className="text-sm text-night-muted">
								{missed ? "Falta registrada" : "Dispensado da meta"}
							</p>
							{expected.reason && (
								<p className="mt-1 text-sm whitespace-pre-wrap">
									{expected.reason}
								</p>
							)}
						</div>
						{editable &&
							habit.archived_at === null &&
							!merged?.includes(habit.id) && (
								<Button
									variant="ghost"
									size="sm"
									disabled={isPending}
									aria-label={`Desfazer ${missed ? "falta" : "dispensa"} de ${habit.name}`}
									onClick={() =>
										mutate({
											habit,
											change: { date, expected, exception: null },
										})
									}
								>
									<Undo2Icon aria-hidden="true" /> Desfazer
								</Button>
							)}
					</li>
				);
			})}
		</ul>
	);
}
