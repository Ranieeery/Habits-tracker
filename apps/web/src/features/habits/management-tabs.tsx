import { useWeeklyRange } from "../weekly/use-weekly.ts";
import { WeeklyList } from "../weekly/weekly-section.tsx";
import { routineStatus, matchesHabitName } from "@habits/core";
import {
	useListPosition,
	type useManagementView,
} from "./use-management-view.ts";
import {
	filterManagementHistory,
	isHistoryArchived,
	managementLabels,
	historyStatuses,
	type ManagementItem,
} from "@habits/core";
import { Tabs } from "radix-ui";
import { type ReactNode } from "react";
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
	management,
	today,
	moveWeekly,
	ready,
	active,
	history,
	renderActive,
	renderHistory,
	placements,
	unavailable,
	retry,
}: {
	today: string;
	moveWeekly?: (id: string, archived: boolean) => void;
	management: ReturnType<typeof useManagementView>;
	ready: boolean;
	active: ManagementItem[];
	history: ManagementItem[];
	renderActive: RenderList;
	renderHistory: RenderList;
	placements?: Readonly<Record<string, boolean>>;
	unavailable: boolean;
	retry: () => void;
}) {
	const {
		view: { historyOpen, archived, search, kind, status },
		update,
		scrollKey,
	} = management;
	useListPosition(scrollKey, ready);
	const setKind = (kind: ManagementItem["kind"]) => update({ kind });
	const setStatus = (status: typeof management.view.status) =>
		update({ status });
	const weekly = useWeeklyRange("1900-01-07", "9999-12-25");
	const routines = weekly.data?.routines ?? [];
	const current = routines.filter((r) => routineStatus(r, today) !== "ended");
	const ended = routines.filter((r) => routineStatus(r, today) === "ended");
	const found = ended.filter(
		(r) =>
			(!kind || kind === "routine") &&
			(!status || status === "ended") &&
			(search.trim() || !!placements?.[r.id] === archived) &&
			matchesHabitName(r.name, search)
	);
	const weeklyItems = (items: typeof routines) => (
		<WeeklyList
			routines={items}
			entries={weekly.data?.entries ?? []}
			today={today}
			placements={placements}
			move={moveWeekly}
		/>
	);
	const totalHistory = history.length + ended.length;
	const count =
		ended.filter((r) => placements?.[r.id]).length +
		history.filter((item) => isHistoryArchived(item, placements)).length;
	const results = filterManagementHistory(history, {
		search,
		kind,
		status,
		archived,
		placements,
	});
	const n = results.length + found.length;
	const list = n ? (
		<>
			{" "}
			{results.length > 0 && renderHistory(results)}
			{weeklyItems(found)}
		</>
	) : search.trim() || kind || status ? (
		<EmptyState
			title="Nenhum resultado"
			description="Tente outro nome ou altere os filtros."
		/>
	) : (
		<EmptyState
			title={archived ? "Nenhum item em Arquivados" : "Nenhum item em Geral"}
			description={
				archived
					? "Use o menu de um item para movê-lo para Arquivados."
					: "Consulte também os itens em Arquivados."
			}
		/>
	);
	return (
		<Tabs.Root
			value={historyOpen ? "history" : "active"}
			onValueChange={(v) => update({ historyOpen: v === "history" })}
			className="flex flex-col gap-4"
		>
			{weekly.isError && (
				<Button variant="ghost" onClick={() => void weekly.refetch()}>
					Recarregar metas semanais
				</Button>
			)}
			<Tabs.List
				aria-label="Organização de hábitos"
				className="grid grid-cols-2 gap-1 rounded-xl border border-night-border bg-night-surface p-1"
			>
				<Tabs.Trigger value="active" className={tabStyle}>
					Ativos ({active.length + current.length})
				</Tabs.Trigger>
				<Tabs.Trigger value="history" className={tabStyle}>
					Histórico ({totalHistory})
				</Tabs.Trigger>
			</Tabs.List>
			<Tabs.Content value="active">
				{active.length || current.length ? (
					<>
						{" "}
						{active.length > 0 && renderActive(active)}
						{weeklyItems(current)}
					</>
				) : (
					<EmptyState
						title={totalHistory ? "Nenhum hábito ativo" : "Nenhum hábito ainda"}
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
				{totalHistory || search || kind || status ? (
					<>
						{unavailable && (
							<div
								role="alert"
								className="flex flex-wrap items-center gap-2 text-sm text-night-warning"
							>
								Não foi possível atualizar as abas do Histórico. A divisão pode
								estar desatualizada.
								<Button variant="ghost" onClick={retry}>
									Tentar novamente
								</Button>
							</div>
						)}
						<Tabs.Root
							value={archived ? "archived" : "general"}
							onValueChange={(value) =>
								update({ archived: value === "archived" })
							}
							className="flex flex-col gap-4"
						>
							<Tabs.List
								aria-label="Seções do histórico"
								className="flex flex-wrap gap-2 border-b border-night-border"
							>
								<Tabs.Trigger value="general" className={tabStyle}>
									Geral ({totalHistory - count})
								</Tabs.Trigger>
								<Tabs.Trigger value="archived" className={tabStyle}>
									Arquivados ({count})
								</Tabs.Trigger>
							</Tabs.List>
							<div className="grid grid-cols-2 items-end gap-3 sm:grid-cols-[2fr_1fr_1fr]">
								<label className="relative col-span-2 sm:col-span-1">
									<SearchIcon
										aria-hidden="true"
										className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-night-muted"
									/>
									<input
										type="search"
										aria-label="Buscar por nome no histórico"
										placeholder="Buscar nome"
										className={cn(
											fieldStyle,
											"pl-10 placeholder:text-night-muted"
										)}
										value={search}
										onChange={(e) => update({ search: e.target.value })}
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
												historyStatuses.find((s) => s === e.target.value) ??
													null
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
										{n === 1 ? "1 resultado" : n + " resultados"}
									</span>
									{search.trim() && <span>Busca em Geral e Arquivados</span>}
									<Button
										variant="ghost"
										onClick={() => {
											update({ search: "", kind: null, status: null });
										}}
									>
										Limpar filtros
									</Button>
								</div>
							)}
							<Tabs.Content value="general">{!archived && list}</Tabs.Content>
							<Tabs.Content value="archived">{archived && list}</Tabs.Content>
						</Tabs.Root>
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
