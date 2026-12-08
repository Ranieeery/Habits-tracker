import { type ArchivedTask, isSupportedSchedule } from "@habits/contracts";
import { formatDayMonthYear } from "@habits/core";
import { useQuery } from "@tanstack/react-query";
import { FieldError } from "@/components/states.tsx";
import { Button } from "@/components/ui/button.tsx";
import { matchesName } from "@/lib/matches-name.ts";
import { archivedTasksQuery } from "@/lib/queries.ts";
import { useServices } from "@/lib/services.ts";

export function ArchivedTaskPicker({
	search,
	onChoose,
}: {
	search: string;
	onChoose: (task: ArchivedTask) => void;
}) {
	const { api } = useServices();
	const query = useQuery(archivedTasksQuery(api));
	const filtered = query.data?.filter(({ habit }) =>
		matchesName(habit.name, search)
	);
	return (
		<div className="flex flex-col gap-2">
			{query.isPending && <p role="status">Buscando tarefas anteriores…</p>}
			{query.isError && (
				<>
					<FieldError>
						Não foi possível buscar as tarefas anteriores.
					</FieldError>
					<Button
						type="button"
						variant="outline"
						onClick={() => void query.refetch()}
					>
						Tentar novamente
					</Button>
				</>
			)}
			{filtered?.length === 0 && (
				<p role="status">Nenhuma tarefa anterior encontrada.</p>
			)}
			{filtered && filtered.length > 0 && (
				<>
					<div
						role="group"
						aria-label="Tarefas anteriores"
						className="max-h-48 overflow-y-auto rounded-md border border-night-border p-1"
						data-scrollbar="night"
					>
						{filtered.map((task) => {
							const { habit } = task;
							let date = habit.start_date;
							if (isSupportedSchedule(habit.schedule)) {
								if (habit.schedule.type === "once") date = habit.schedule.date;
								if (habit.schedule.type === "deadline")
									date = habit.schedule.due_date;
							}
							const status =
								habit.archived_at !== null ? "Arquivada" : "Passada";
							return (
								<Button
									type="button"
									variant="ghost"
									className="h-auto min-h-touch w-full justify-start whitespace-normal break-words text-left"
									key={habit.id}
									onClick={() => onChoose(task)}
								>
									{habit.name} · {formatDayMonthYear(date)} · {status}
								</Button>
							);
						})}
					</div>
				</>
			)}
		</div>
	);
}
