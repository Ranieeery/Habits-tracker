import {
	filterManagementHistory,
	managementLabels,
	historyStatuses,
	type ManagementItem,
	type ManagementStatus,
} from "@habits/core";
import { Tabs } from "radix-ui";
import { type ReactNode, useState } from "react";
import { Button } from "@/components/ui/button.tsx";
import { EmptyState } from "@/components/states.tsx";
import { cn } from "@/lib/utils.ts";
import { SearchIcon } from "lucide-react";

const tabStyle =
	"min-h-touch rounded-lg px-2 text-sm font-semibold text-night-muted data-[state=active]:bg-night-surface-raised data-[state=active]:text-night-accent-text focus-visible:ring-2 focus-visible:ring-night-accent-text";
const fieldStyle =
	"min-h-touch w-full min-w-0 rounded-lg border border-night-border-control bg-night-surface px-3 text-base text-night-foreground focus-visible:ring-2 focus-visible:ring-night-accent-text";
type RenderList = (items: ManagementItem[]) => ReactNode;

export function ManagementTabs({
	historyOpen,
	setHistoryOpen,
	active,
	history,
	renderActive,
	renderHistory,
}: {
	historyOpen: boolean;
	setHistoryOpen: (open: boolean) => void;
	active: ManagementItem[];
	history: ManagementItem[];
	renderActive: RenderList;
	renderHistory: RenderList;
}) {
	const [search, setSearch] = useState("");
	const [kind, setKind] = useState<ManagementItem["kind"]>(null);
	const [status, setStatus] = useState<ManagementStatus | null>(null);
	const results = filterManagementHistory(history, { search, kind, status });
	return (
		<Tabs.Root
			value={historyOpen ? "history" : "active"}
			onValueChange={(v) => setHistoryOpen(v === "history")}
			className="flex flex-col gap-4"
		>
			<Tabs.List
				aria-label="Organização de hábitos"
				className="grid grid-cols-2 gap-1 rounded-xl border border-night-border bg-night-surface p-1"
			>
				<Tabs.Trigger value="active" className={tabStyle}>
					Ativos ({active.length})
				</Tabs.Trigger>
				<Tabs.Trigger value="history" className={tabStyle}>
					Histórico ({history.length})
				</Tabs.Trigger>
			</Tabs.List>
			<Tabs.Content value="active">
				{active.length ? (
					renderActive(active)
				) : (
					<EmptyState
						title={
							history.length ? "Nenhum hábito ativo" : "Nenhum hábito ainda"
						}
						description={
							history.length
								? "Consulte o Histórico para retomar uma rotina ou repetir uma tarefa."
								: "Crie um hábito e escolha quando ele se repete."
						}
					/>
				)}
			</Tabs.Content>
			<Tabs.Content
				value="history"
				className="flex flex-col gap-4 data-[state=inactive]:hidden"
			>
				{history.length || search || kind || status ? (
					<>
						<div className="grid grid-cols-2 items-end gap-3 sm:grid-cols-[2fr_1fr_1fr]">
							<label className="relative col-span-2 sm:col-span-1">
								<SearchIcon
									aria-hidden="true"
									className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-night-muted"
								/>
								<input
									type="search"
									aria-label="Buscar por nome no histórico"
									placeholder="Buscar por nome"
									className={cn(
										fieldStyle,
										"pl-10 placeholder:text-night-muted"
									)}
									value={search}
									onChange={(e) => setSearch(e.target.value)}
								/>
							</label>
							<label className="flex min-w-0 flex-col gap-1 text-sm text-night-muted">
								Tipo
								<select
									className={fieldStyle}
									value={kind ?? ""}
									onChange={(e) =>
										setKind(
											e.target.value === "task"
												? "task"
												: e.target.value === "routine"
													? "routine"
													: null
										)
									}
								>
									<option value="">Todos</option>
									<option value="task">Tarefas</option>
									<option value="routine">Rotinas</option>
								</select>
							</label>
							<label className="flex min-w-0 flex-col gap-1 text-sm text-night-muted">
								Situação
								<select
									className={fieldStyle}
									value={status ?? ""}
									onChange={(e) =>
										setStatus(
											historyStatuses.find((s) => s === e.target.value) ?? null
										)
									}
								>
									<option value="">Todas</option>
									{historyStatuses.map((s) => (
										<option key={s} value={s}>
											{managementLabels[s]}
										</option>
									))}
								</select>
							</label>
						</div>
						{(search || kind || status) && (
							<div className="flex flex-wrap items-center justify-between text-sm text-night-muted">
								<span role="status">
									{results.length === 1
										? "1 resultado"
										: results.length + " resultados"}
								</span>
								<Button
									variant="ghost"
									onClick={() => {
										setSearch("");
										setKind(null);
										setStatus(null);
									}}
								>
									Limpar filtros
								</Button>
							</div>
						)}
						{results.length ? (
							renderHistory(results)
						) : (
							<EmptyState
								title="Nenhum resultado"
								description="Tente outro nome ou altere os filtros."
							/>
						)}
					</>
				) : (
					<EmptyState
						title="Histórico vazio"
						description="Aqui você verá tarefas concluídas, canceladas ou expiradas, rotinas encerradas e itens arquivados."
					/>
				)}
			</Tabs.Content>
		</Tabs.Root>
	);
}
