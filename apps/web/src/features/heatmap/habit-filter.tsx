import { isSupportedSchedule } from "@habits/contracts";
import {
	formatDayMonthYear,
	type MapHabit,
	toggleMapHabit,
} from "@habits/core";
import { CheckIcon, ChevronDownIcon, ListFilterIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "@/components/ui/popover.tsx";
import { matchesName } from "@/lib/matches-name.ts";

export function HabitFilter({
	habits,
	ids,
	onChange,
}: {
	habits: readonly MapHabit[];
	ids: readonly string[];
	onChange: (ids: string[]) => void;
}) {
	const [search, setSearch] = useState("");
	const selected = new Set(ids);
	const caption =
		ids.length === 0
			? "Filtrar"
			: ids.length === 1
				? habits.find((h) => selected.has(h.id))?.name
				: ids.length + " selecionados";
	const visible = habits.filter((h) => matchesName(h.name, search));
	return (
		<div className="flex items-center">
			<Popover onOpenChange={() => setSearch("")}>
				<PopoverTrigger asChild>
					<Button
						variant="ghost"
						aria-label={
							ids.length
								? "Filtrar por hábito, " + caption
								: "Filtrar por hábito"
						}
						className={
							ids.length
								? "bg-night-accent/15 text-night-accent-text"
								: "text-night-muted"
						}
					>
						<ListFilterIcon aria-hidden="true" />
						<span>Filtrar</span>
						<span
							aria-hidden="true"
							className="inline-grid w-6 place-items-center text-xs tabular-nums"
						>
							{ids.length || <ChevronDownIcon className="size-4" />}
						</span>
					</Button>
				</PopoverTrigger>
				<PopoverContent
					align="start"
					aria-label="Filtrar o mapa por hábito"
					className="w-80 max-w-[90vw] p-3"
				>
					<Input
						type="search"
						placeholder="Buscar por nome"
						aria-label="Buscar por nome"
						value={search}
						onChange={(e) => setSearch(e.target.value)}
					/>
					<div
						className="mt-2 max-h-[min(20rem,45vh)] overflow-y-auto"
						data-scrollbar="night"
					>
						{visible.map((h) => {
							const checked = selected.has(h.id);
							const schedule = "schedule" in h ? h.schedule : null;
							const date =
								schedule &&
								isSupportedSchedule(schedule) &&
								(schedule.type === "once"
									? schedule.date
									: schedule.type === "deadline"
										? schedule.due_date
										: null);
							return (
								<label
									key={h.id}
									className="relative my-0.5 flex min-h-touch cursor-pointer items-center justify-between gap-3 rounded-md px-3 py-2 text-sm hover:bg-night-surface-raised has-checked:bg-night-accent/15 has-checked:text-night-accent-text has-focus-visible:ring-2 has-focus-visible:ring-inset has-focus-visible:ring-night-accent-text"
								>
									<input
										type="checkbox"
										className="peer sr-only"
										checked={checked}
										onChange={() => onChange(toggleMapHabit(ids, h, habits))}
									/>
									<span className="min-w-0 break-words">
										{h.name}
										<span className="text-night-muted">
											{"history" in h && " · Meta semanal"}
											{date && " · " + formatDayMonthYear(date)}
											{h.archived_at !== null && " (arquivado)"}
										</span>
									</span>
									<CheckIcon
										aria-hidden="true"
										className="invisible size-4 shrink-0 text-night-accent-text peer-checked:visible"
										strokeWidth={2.5}
									/>
								</label>
							);
						})}
						{!visible.length && (
							<p role="status" className="p-2 text-sm text-night-muted">
								Nenhum resultado.
							</p>
						)}
					</div>
					<div className="mt-2 flex items-center justify-between border-t border-night-border pt-2 text-sm">
						<span role="status">
							{ids.length ? ids.length + " no mapa" : "Todos os hábitos"}
						</span>
						<Button
							variant="ghost"
							disabled={!ids.length}
							onClick={() => onChange([])}
						>
							Limpar
						</Button>
					</div>
				</PopoverContent>
			</Popover>
		</div>
	);
}
