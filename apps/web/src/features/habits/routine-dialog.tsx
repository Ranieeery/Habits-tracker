import type { CalendarDate, Habit } from "@habits/contracts";
import {
	addDays,
	formatDayMonthYear,
	pauseRoutine,
	resumeRoutine,
	setRoutineEnd,
} from "@habits/core";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { FieldError } from "@/components/states.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog.tsx";
import { errorMessage } from "@/lib/errors.ts";
import { invalidateHabitData, updateHabit } from "@/lib/queries.ts";
import { useServices } from "@/lib/services.ts";
import { DateField } from "./date-field.tsx";

export type RoutineAction =
	| { type: "pause" | "end" | "resume"; habit: Habit }
	| { type: "vacation"; habits: Habit[] };

const titles = {
	pause: "Pausar rotina",
	end: "Encerrar rotina",
	resume: "Retomar rotina",
	vacation: "Modo férias",
};
const descriptions = {
	pause:
		"A pausa começa hoje. As pendências de hoje e os atrasos saem da lista. O progresso fica salvo. Durante a pausa não há faltas nem lembretes.",
	end: "Hoje será o último dia. A partir de amanhã, as pendências e os atrasos saem da lista. O progresso fica salvo.",
	resume:
		"A rotina volta hoje. Os dias sem atividade continuam fora da contagem.",
	vacation:
		"Escolha as rotinas que quer pausar a partir de hoje. As pendências de hoje e os atrasos das selecionadas saem da lista. O progresso fica salvo. A pausa não gera faltas nem lembretes.",
};

export function RoutineDialog({
	action,
	today,
	onClose,
}: {
	action: RoutineAction;
	today: CalendarDate;
	onClose: () => void;
}) {
	const { api } = useServices();
	const queryClient = useQueryClient();
	const [resumeDate, setResumeDate] = useState(addDays(today, 1));
	const [selected, setSelected] = useState<string[]>([]);
	const [savedIds, setSavedIds] = useState<string[]>([]);
	const [problem, setProblem] = useState("");
	const pausing = action.type === "pause" || action.type === "vacation";
	const routines =
		action.type === "vacation"
			? action.habits.filter((h) => selected.includes(h.id))
			: [action.habit];
	const ending = routines.filter(
		(h) => h.lifecycle?.end_date && h.lifecycle.end_date < resumeDate
	);
	const save = useMutation({
		mutationFn: async () => {
			const changes = routines.map((habit) => ({
				habit,
				lifecycle:
					action.type === "end"
						? setRoutineEnd(habit, today, today)
						: action.type === "resume"
							? resumeRoutine(habit, today)
							: pauseRoutine(habit, today, resumeDate),
			}));
			// Independent PATCHes. Keep a list of failures so retries never replay successes.
			const failures: { habit: Habit; reason: string }[] = [];
			for (const { habit, lifecycle } of changes) {
				try {
					await updateHabit(api, habit.id, {
						lifecycle,
						expected_lifecycle: habit.lifecycle ?? null,
					});
				} catch (error) {
					failures.push({ habit, reason: errorMessage(error) });
				}
			}
			return failures;
		},
		onSuccess: (failures) => {
			if (failures.length) {
				setSelected(failures.map((f) => f.habit.id));
				const saved = routines.length - failures.length;
				setSavedIds((previous) => [
					...previous,
					...routines
						.filter((habit) => !failures.some((f) => f.habit.id === habit.id))
						.map((habit) => habit.id),
				]);
				setProblem(
					(saved ? `Pausadas: ${saved}. ` : "") +
						failures
							.map(({ habit, reason }) => `${habit.name}: ${reason}`)
							.join(" ")
				);
				return;
			}
			toast.success(
				action.type === "end"
					? "Rotina encerrada"
					: action.type === "resume"
						? "Rotina retomada"
						: routines.length === 1
							? "Rotina pausada"
							: "Rotinas pausadas"
			);
			onClose();
		},
		onError: () => setProblem("Confira as datas e tente novamente."),
		onSettled: () => invalidateHabitData(queryClient),
	});
	return (
		<Dialog
			open
			onOpenChange={(open) => {
				if (!open && !save.isPending) onClose();
			}}
		>
			<DialogContent hideClose={save.isPending}>
				<DialogHeader>
					<DialogTitle>{titles[action.type]}</DialogTitle>
					<DialogDescription>
						{action.type !== "vacation" && (
							<strong className="mb-2 block break-words text-night-foreground">
								{action.habit.name}
							</strong>
						)}
						{descriptions[action.type]}
					</DialogDescription>
				</DialogHeader>
				{action.type === "vacation" && (
					<fieldset disabled={save.isPending} className="flex flex-col gap-2">
						<legend className="text-sm font-semibold">
							Rotinas ativas ({selected.length} selecionadas)
						</legend>
						<div
							className="max-h-56 overflow-y-auto p-1"
							data-scrollbar="night"
						>
							{action.habits.map((habit) => {
								const saved = savedIds.includes(habit.id);
								return (
									<label
										key={habit.id}
										className="flex min-h-touch cursor-pointer items-center gap-3 break-words text-sm"
									>
										<Checkbox
											checked={selected.includes(habit.id)}
											disabled={save.isPending || saved}
											onCheckedChange={(checked) =>
												setSelected((prev) =>
													checked
														? [...prev, habit.id]
														: prev.filter((id) => id !== habit.id)
												)
											}
										/>
										<span className="min-w-0">
											{habit.name}
											{saved && " · Pausada"}
										</span>
									</label>
								);
							})}
						</div>
					</fieldset>
				)}
				{pausing && (
					<div className="flex flex-col gap-2">
						<DateField
							label="Retomar em"
							min={addDays(today, 1)}
							value={resumeDate}
							onChange={setResumeDate}
						/>
						{ending.length > 0 && (
							<p className="text-sm text-night-warning">
								O término continua valendo. Estas rotinas terminam antes da
								retomada: {ending.map((h) => h.name).join(", ")}.
							</p>
						)}
					</div>
				)}
				{action.type === "end" && (
					<p className="text-sm">Último dia: {formatDayMonthYear(today)}</p>
				)}
				<FieldError>{problem}</FieldError>
				<div className="flex flex-wrap justify-end gap-2">
					<Button variant="outline" disabled={save.isPending} onClick={onClose}>
						Cancelar
					</Button>
					<Button
						disabled={save.isPending || !routines.length}
						onClick={() => {
							setProblem("");
							save.mutate();
						}}
					>
						{save.isPending
							? "Salvando…"
							: action.type === "vacation"
								? "Pausar selecionadas"
								: titles[action.type]}
					</Button>
				</div>
			</DialogContent>
		</Dialog>
	);
}
