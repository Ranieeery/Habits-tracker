import { ApiClientError } from "@habits/api-client";
import { type Habit, isSupportedSchedule } from "@habits/contracts";
import { formatDayMonthYear } from "@habits/core";
import { useMutation } from "@tanstack/react-query";
import { CheckIcon, CircleDotIcon, MergeIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button.tsx";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog.tsx";
import { errorMessage } from "@/lib/errors.ts";
import { confirmTaskMerge, previewTaskMerge } from "@/lib/queries.ts";
import { isUnauthorized } from "@/lib/query-client.ts";
import { useServices } from "@/lib/services.ts";
import type { useHabitOrganization } from "./use-habit-organization.ts";

const selectionStyle =
	"relative my-0.5 flex min-h-touch cursor-pointer items-center justify-between gap-3 rounded-md px-3 py-2 text-sm hover:bg-night-surface-raised has-checked:bg-night-accent/15 has-checked:text-night-accent-text has-focus-visible:ring-2 has-focus-visible:ring-inset has-focus-visible:ring-night-accent-text";

function TaskName({ habit }: { habit: Habit }) {
	const schedule = habit.schedule;
	const date = isSupportedSchedule(schedule)
		? schedule.type === "once"
			? schedule.date
			: schedule.type === "deadline"
				? schedule.due_date
				: undefined
		: undefined;
	return (
		<span className="min-w-0 break-words">
			<span>{habit.name}</span>
			{date ? (
				<span className="block text-xs text-night-muted">
					{formatDayMonthYear(date)}
				</span>
			) : (
				<span className="block text-xs text-night-muted">
					Início em {formatDayMonthYear(habit.start_date)}
				</span>
			)}
			{habit.archived_at !== null && (
				<span className="block text-xs text-night-muted">Arquivada</span>
			)}
		</span>
	);
}

export function TaskMergeDialog({
	tasks,
	organization,
	onClose,
}: {
	tasks: Habit[];
	organization: ReturnType<typeof useHabitOrganization>;
	onClose: () => void;
}) {
	const { api, newId } = useServices();
	const [selected, setSelected] = useState<string[]>([]);
	const [primaryId, setPrimaryId] = useState<string>();
	const [mergeId] = useState(newId);
	const preview = useMutation({
		mutationFn: (selection: Parameters<typeof previewTaskMerge>[1]) =>
			previewTaskMerge(api, selection),
	});
	const confirm = useMutation({
		mutationFn: (data: NonNullable<typeof preview.data>) =>
			confirmTaskMerge(api, { ...data, id: mergeId }),
		onSuccess: async (data) => {
			await organization.refreshAfterMerge(data);
			toast.success("Tarefas unidas");
			onClose();
		},
	});
	const chosen = tasks.filter(({ id }) => selected.includes(id));
	const primary = chosen.find(({ id }) => id === primaryId);
	const review = preview.data;
	const busy = preview.isPending || confirm.isPending;
	const error = confirm.error ?? preview.error;
	const stale =
		confirm.error instanceof ApiClientError && confirm.error.status === 409;

	return (
		<Dialog
			open
			onOpenChange={(open) => {
				if (!open && !confirm.isPending) onClose();
			}}
		>
			<DialogContent className="max-h-[90dvh] overflow-y-auto">
				<DialogHeader>
					<DialogTitle>{review ? "Revisar união" : "Unir tarefas"}</DialogTitle>
					<DialogDescription>
						{review
							? "Confira como o histórico ficará antes de confirmar."
							: "Selecione pelo menos duas tarefas e escolha qual ficará na lista."}
					</DialogDescription>
				</DialogHeader>
				{review ? (
					<div className="flex flex-col gap-3">
						<dl className="grid gap-2 rounded-md border border-night-border p-3 text-sm">
							<div className="flex flex-wrap justify-between gap-x-3">
								<dt className="text-night-muted">Tarefa principal</dt>
								<dd className="font-semibold">
									{primary && <TaskName habit={primary} />}
								</dd>
							</div>
							<div className="flex flex-wrap justify-between gap-x-3">
								<dt className="text-night-muted">
									Dias concluídos nas outras tarefas
								</dt>
								<dd>{review.historicalCompletedDates.length}</dd>
							</div>
							<div className="flex flex-wrap justify-between gap-x-3">
								<dt className="text-night-muted">
									Novos dias concluídos na principal
								</dt>
								<dd>{review.historicalAddedDates.length}</dd>
							</div>
						</dl>
						<table className="w-full text-left text-sm">
							<caption className="pb-2 text-left font-medium">
								Totais das tarefas selecionadas de {review.impact.fromYear} até{" "}
								{formatDayMonthYear(review.effectiveDate)}
							</caption>
							<thead className="text-night-muted">
								<tr>
									<th scope="col" className="sr-only">
										Período
									</th>
									<th scope="col" className="py-1 font-medium">
										Concluídas
									</th>
									<th scope="col" className="py-1 font-medium">
										Previstas
									</th>
								</tr>
							</thead>
							<tbody className="tabular-nums">
								<tr className="border-t border-night-border">
									<th scope="row" className="py-1 font-medium">
										Antes
									</th>
									<td>{review.impact.before.completed}</td>
									<td>{review.impact.before.possible}</td>
								</tr>
								<tr className="border-t border-night-border">
									<th scope="row" className="py-1 font-medium">
										Depois
									</th>
									<td>{review.impact.after.completed}</td>
									<td>{review.impact.after.possible}</td>
								</tr>
							</tbody>
						</table>
						{!!review.impact.changedDays?.length && (
							<details className="rounded-md border border-night-border p-3 text-sm">
								<summary className="cursor-pointer font-medium">
									Dias com mudança na contagem (
									{review.impact.changedDays.length})
								</summary>
								<ul className="mt-2 max-h-32 overflow-auto text-night-muted tabular-nums">
									{review.impact.changedDays.map((day) => (
										<li
											className="flex justify-between gap-3 py-1"
											key={day.date}
										>
											{formatDayMonthYear(day.date)}{" "}
											<span>
												{day.beforeCompleted} de {day.beforePossible} →{" "}
												{day.afterCompleted} de {day.afterPossible}
											</span>
										</li>
									))}
								</ul>
							</details>
						)}
						{review.historicalAddedDates.length > 0 && (
							<details className="rounded-md border border-night-border p-3 text-sm">
								<summary className="cursor-pointer font-medium">
									Datas adicionadas
								</summary>
								<ul className="mt-2 grid max-h-28 grid-cols-2 gap-x-3 gap-y-1 overflow-y-auto text-night-muted">
									{review.historicalAddedDates.map((date) => (
										<li key={date}>{formatDayMonthYear(date)}</li>
									))}
								</ul>
							</details>
						)}
						<p className="text-sm text-night-muted">
							Até ontem, cada dia conta uma vez e basta uma marcação. A partir
							de hoje vale a programação da principal. As demais saem da lista.
							Você pode desfazer a união no menu da tarefa principal.
						</p>
					</div>
				) : (
					<>
						<fieldset disabled={busy} className="min-w-0">
							<legend className="mb-2 text-sm font-medium">
								Tarefas disponíveis
							</legend>
							{tasks.length < 2 ? (
								<p className="text-sm text-night-muted">
									Classifique pelo menos dois itens como Tarefa para poder
									uni-los.
								</p>
							) : (
								<div className="max-h-52 overflow-y-auto rounded-md border border-night-border px-2">
									{tasks.map((habit) => (
										<label key={habit.id} className={selectionStyle}>
											<input
												type="checkbox"
												className="peer sr-only"
												checked={selected.includes(habit.id)}
												onChange={(event) => {
													const checked = event.currentTarget.checked;
													setSelected((current) =>
														checked
															? [...current, habit.id]
															: current.filter((id) => id !== habit.id)
													);
													if (!checked && primaryId === habit.id)
														setPrimaryId(undefined);
												}}
											/>
											<TaskName habit={habit} />
											<CheckIcon
												aria-hidden="true"
												className="size-4 shrink-0 opacity-0 peer-checked:opacity-100"
											/>
										</label>
									))}
								</div>
							)}
						</fieldset>
						{chosen.length >= 2 && (
							<fieldset disabled={busy} className="min-w-0">
								<legend className="mb-2 text-sm font-medium">
									Tarefa principal
								</legend>
								<div className="max-h-36 overflow-y-auto rounded-md border border-night-border px-2">
									{chosen.map((habit) => (
										<label key={habit.id} className={selectionStyle}>
											<input
												type="radio"
												name="principal"
												className="peer sr-only"
												checked={primaryId === habit.id}
												onChange={() => setPrimaryId(habit.id)}
											/>
											<TaskName habit={habit} />
											<CircleDotIcon
												aria-hidden="true"
												className="size-4 shrink-0 opacity-0 peer-checked:opacity-100"
											/>
										</label>
									))}
								</div>
							</fieldset>
						)}
					</>
				)}
				{error && !isUnauthorized(error) && (
					<p role="alert" className="text-sm text-night-danger">
						{stale
							? "Os dados mudaram depois da prévia. Volte e calcule uma nova prévia."
							: error instanceof ApiClientError &&
								  error.message.includes("effective date")
								? "Escolha como principal a tarefa que tem marcação de hoje ou posterior."
								: errorMessage(error)}
					</p>
				)}
				<div className="flex flex-wrap justify-end gap-2">
					<Button
						variant="ghost"
						disabled={busy}
						onClick={
							review
								? () => {
										preview.reset();
										confirm.reset();
									}
								: onClose
						}
					>
						{review ? "Voltar" : "Cancelar"}
					</Button>
					{review ? (
						<Button
							disabled={busy || stale}
							onClick={() => confirm.mutate(review)}
						>
							<MergeIcon aria-hidden="true" />
							{confirm.isPending ? "Unindo tarefas…" : "Confirmar união"}
						</Button>
					) : (
						<Button
							disabled={busy || !primary || chosen.length < 2}
							onClick={() => {
								if (primary)
									preview.mutate({
										primaryId: primary.id,
										sourceIds: chosen
											.filter(({ id }) => id !== primary.id)
											.map(({ id }) => id),
									});
							}}
						>
							{preview.isPending ? "Calculando prévia…" : "Prévia da união"}
						</Button>
					)}
				</div>
			</DialogContent>
		</Dialog>
	);
}
