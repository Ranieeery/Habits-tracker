import type { ReactElement } from "react";
import { EvolutionTrigger } from "../insights/evolution-trigger.tsx";
import type {
	WeeklyRoutine,
	WeeklyProgressEntry,
	WeeklyMutation,
} from "@habits/contracts";
import {
	weeklyHistory,
	weeklyReorder,
	weeklyView,
	weeklyInput,
	weeklyLifecycle,
	weeklyPartialStarts,
	weeklyAction,
	weeklyValue,
	addDays,
	startOfWeek,
	formatDayMonthYear,
	getDayEditState,
	todayIn,
	routineStatus,
	type WeeklyAction,
} from "@habits/core";
import { useMemo, useState, useRef, useEffect } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import {
	Dialog,
	DialogContent,
	DialogTitle,
	DialogTrigger,
} from "@/components/ui/dialog.tsx";
import { DiscardChangesDialog } from "@/components/discard-changes-dialog.tsx";
import { useDiscardGuard } from "../habits/use-discard-guard.ts";
import { useServices } from "@/lib/services.ts";
import { useUserTimeZone } from "@/lib/use-today.ts";
import { errorMessage } from "@/lib/errors.ts";
import { formatDayMonth, weekdayName } from "@/lib/format.ts";
import { WeeklyForm } from "./weekly-form.tsx";
import { useRecordWeekly, useWeeklyRange } from "./use-weekly.ts";

function useAllWeekly() {
	return useWeeklyRange("1900-01-07", "9999-12-25");
}

type ListProps = {
	routines: WeeklyRoutine[];
	entries: WeeklyProgressEntry[];
	today: string;
	date?: string;
	placements?: Readonly<Record<string, boolean>>;
	move?: (id: string, archived: boolean) => void;
};
export function WeeklyDay({ date, today }: { date: string; today: string }) {
	const { data, isError, refetch } = useAllWeekly();
	if (isError)
		return (
			<Button variant="ghost" onClick={() => void refetch()}>
				Recarregar metas semanais
			</Button>
		);
	if (!data?.supported) return null;
	const routines = data.routines.filter(
		(r) =>
			r.start_date <= date &&
			(!r.lifecycle.end_date || r.lifecycle.end_date >= date)
	);
	return (
		<WeeklyList
			routines={routines}
			entries={data.entries}
			date={date}
			today={today}
		/>
	);
}

export function WeeklyList(props: ListProps) {
	const { routines, date, today, entries } = props;
	if (!routines.length) return null;
	const summaries = routines
		.map((r) => weeklyView(r, entries, date ?? today, today)?.summary)
		.filter((s) => s && !s.excused && s.kind !== "inactive");
	const partial = summaries.filter((s) => s?.kind === "partial").length;
	return (
		<section className="mt-4 grid min-w-0 gap-3">
			<h3 className="font-display text-lg font-semibold">
				{date ? "Metas da semana" : "Metas semanais"}
			</h3>
			{date && date <= today && summaries.length > 0 && (
				<p className="text-sm text-night-muted">
					{summaries.filter((s) => s?.completedOn).length} de {summaries.length}{" "}
					{summaries.length === 1 ? "meta atingida" : "metas atingidas"}
					{partial
						? " · " + partial + (partial === 1 ? " parcial" : " parciais")
						: ""}
				</p>
			)}
			{routines.map((r) => (
				<WeeklyCard key={r.id} {...props} routine={r} />
			))}
		</section>
	);
}
type Prompt = {
	text: string;
	mutation: WeeklyMutation;
	today: string;
	retry?: boolean;
	rollover?: boolean;
};
export function WeeklyCard({
	trigger,
	routine: r,
	routines,
	entries,
	today,
	date,
	placements,
	move,
}: ListProps & { routine: WeeklyRoutine; trigger?: ReactElement }) {
	const { now, newId } = useServices();
	const tz = useUserTimeZone();
	const write = useRecordWeekly();
	const busy = useRef(false);
	const [undo, setUndo] = useState<{ run: () => void } | null>(null);
	useEffect(() => {
		if (!undo) return;
		const timer = window.setTimeout(() => setUndo(null), 6000);
		return () => window.clearTimeout(timer);
	}, [undo]);
	const status = routineStatus(r, today);
	const index = routines.indexOf(r);
	async function reorder(position: number) {
		if (busy.current) return;
		busy.current = true;
		try {
			for (const m of weeklyReorder(routines, r.id, position, newId, now()))
				await write.mutateAsync(m);
			toast("Ordem atualizada");
		} catch (e) {
			toast.error(errorMessage(e));
		} finally {
			busy.current = false;
		}
	}
	const ended = status === "ended";
	const archived = !!placements?.[r.id];
	const anchor =
		date ??
		(ended
			? r.lifecycle.end_date!
			: status === "scheduled"
				? r.start_date
				: today);
	const [open, setOpen] = useState(false);
	const [selected, select] = useState(anchor);
	const [unlocked, unlock] = useState(false);
	const [editing, edit] = useState(false);
	const guard = useDiscardGuard(() => edit(false));
	const [input, setInput] = useState("");
	const [hours, setHours] = useState("");
	const [resume, setResume] = useState("");
	const [prompt, ask] = useState<Prompt | null>(null);
	const [error, setError] = useState("");
	const target = open ? selected : anchor;
	const view = weeklyView(r, entries, target, today);
	const history = useMemo(
		() => (open ? weeklyHistory(r, entries, today) : null),
		[open, r, entries, today]
	);
	const card = weeklyView(r, entries, anchor, today);
	if (!card || !view) return null;
	const {
		summary: s,
		version: { goal },
	} = view;
	const fmt = (n: number) => weeklyValue(n, goal);
	const formatCard = (n: number) => weeklyValue(n, card.version.goal);
	const value = weeklyInput(goal, input, hours);
	const day = s.days.find((d) => d.date === target)!;
	const editable =
		target === today ||
		(target < today &&
			unlocked &&
			getDayEditState(target, today) !== "past_locked");
	const canWrite = editable && day.active && !s.excused;
	const quickLabel =
		goal.type === "days"
			? day.total
				? "Desmarcar"
				: "Marcar"
			: goal.type === "sessions"
				? "+1 sessão"
				: "+" + fmt(view.step);
	function go(next: string) {
		select(next);
		unlock(false);
		setInput("");
		setHours("");
		setError("");
	}
	async function send(p: Prompt) {
		if (busy.current) return;
		const current = todayIn(tz, now());
		if (p.today !== current && !p.retry) {
			ask({
				...p,
				today: current,
				rollover: true,
				text:
					"A data mudou para " +
					formatDayMonthYear(current) +
					". Semana atual iniciada em " +
					formatDayMonthYear(startOfWeek(current)) +
					". Manter a data original? " +
					p.text,
			});
			return;
		}
		busy.current = true;
		ask(null);
		setError("");
		const m = p.mutation;
		try {
			await write.mutateAsync(m);
			setInput("");
			setHours("");
			if ("date" in m && m.type !== "weekly.reverse") {
				const reverse = () =>
					void send({
						today: todayIn(tz, now()),
						text: "Estornar registro",
						mutation: {
							type: "weekly.reverse",
							date: m.date,
							habit_id: m.habit_id,
							week_start: m.week_start,
							goal_version_id: m.goal_version_id,
							entry_id: m.mutation_id,
							created_at: now(),
							mutation_id: newId(),
						},
					});
				if (open) setUndo({ run: reverse });
				else
					toast("Registro semanal salvo", {
						duration: 6000,
						action: { label: "Desfazer", onClick: reverse },
					});
			} else toast("Meta semanal atualizada");
		} catch (e) {
			const msg = errorMessage(e);
			setError(msg);
			ask({ ...p, text: msg + " " + p.text, retry: true });
		} finally {
			busy.current = false;
		}
	}
	function act(action: WeeklyAction) {
		const proposal = weeklyAction(
			r,
			entries,
			target,
			today,
			action,
			newId(),
			now()
		);
		if (!proposal) {
			setError(
				"A alteração não é válida para este saldo. Confira a data e os valores."
			);
			return;
		}
		const p = {
			mutation: proposal.mutation,
			today,
			text:
				formatDayMonthYear(target) +
				". " +
				(action === "excuse"
					? s.excused
						? "Desfazer dispensa? "
						: "Dispensar esta semana? "
					: "Dia " +
						fmt(proposal.before) +
						" → " +
						fmt(proposal.after) +
						". ") +
				"Semana de " +
				formatDayMonth(s.start) +
				" a " +
				formatDayMonth(s.end) +
				" · " +
				fmt(s.total) +
				" → " +
				fmt(proposal.summary.total) +
				". " +
				proposal.warnings.join(" "),
		};
		if (action !== "quick" || proposal.warnings.length || target !== today)
			ask(p);
		else void send(p);
	}
	function lifecycle(command: string) {
		const life = weeklyLifecycle(r, today, command);
		if (!life) {
			setError("Confira a data de retomada e o término da rotina.");
			return;
		}
		const partial = weeklyPartialStarts(r, life, today, command);
		const balance = weeklyView(r, entries, today, today);
		ask({
			today,
			text:
				(command === "end"
					? "Encerrar ao fim de hoje e manter os registros?"
					: command === "resume"
						? "Retomar a rotina hoje?"
						: "Pausar até a retomada em " + formatDayMonthYear(command) + "?") +
				(balance
					? " Saldo preservado nesta semana · " +
						weeklyValue(balance.summary.total, balance.version.goal) +
						"."
					: "") +
				(partial.length
					? " Semanas parciais iniciadas em " +
						partial.map(formatDayMonthYear).join(" e ") +
						", fora da taxa."
					: ""),
			mutation: {
				type: "weekly.update",
				habit_id: r.id,
				mutation_id: newId(),
				created_at: now(),
				expected_revision: r.revision,
				changes: { lifecycle: life },
			},
		});
	}
	const strip = (v: typeof card, interactive: boolean) => (
		<div
			className={
				interactive
					? "grid grid-cols-4 gap-1 p-1 min-[440px]:grid-cols-7"
					: "grid grid-cols-7 gap-1"
			}
		>
			{v.summary.days.map((d, i) => {
				const title =
					weekdayName(i) +
					", " +
					formatDayMonthYear(d.date) +
					(d.date === today ? ", hoje" : "") +
					", " +
					(d.total
						? weeklyValue(d.total, v.version.goal)
						: d.date > today
							? "futuro"
							: d.active
								? "sem registro"
								: "inativo ou pausado");
				const content = (
					<>
						<span className="text-xs">
							{weekdayName(i).slice(0, 3)}
							{interactive ? " " + Number(d.date.slice(-2)) : ""}
						</span>
						<span>
							{d.total
								? "✓"
								: d.date > today
									? "·"
									: !d.active
										? "╱"
										: d.date === today
											? "○"
											: "–"}
						</span>
					</>
				);
				const style =
					"grid min-h-touch place-items-center rounded-md text-sm " +
					(d.date === target
						? "bg-night-accent/15 text-night-accent-text underline"
						: "text-night-muted");
				return interactive ? (
					<button
						type="button"
						className={style}
						key={d.date}
						title={title}
						aria-label={title}
						aria-pressed={d.date === target}
						onClick={() => go(d.date)}
					>
						{content}
					</button>
				) : (
					<span
						key={d.date}
						className={style}
						title={title}
						role="img"
						aria-label={title}
					>
						{content}
					</span>
				);
			})}
		</div>
	);
	return (
		<article
			className={
				trigger
					? undefined
					: "grid min-w-0 gap-2 rounded-xl border border-night-border bg-night-surface p-3"
			}
		>
			<Dialog
				open={open}
				onOpenChange={(v) => {
					setOpen(v);
					if (v) go(anchor);
				}}
			>
				<DialogTrigger asChild>
					{trigger ?? (
						<button
							type="button"
							className="min-h-touch text-left font-semibold break-words hover:underline"
						>
							{r.name}
						</button>
					)}
				</DialogTrigger>
				{!trigger && (
					<>
						{!date && <EvolutionTrigger id={r.id} name={r.name} />}
						<p className="text-sm text-night-muted">
							{formatDayMonth(card.summary.start)} a{" "}
							{formatDayMonth(card.summary.end)} ·{" "}
							{ended
								? "Encerrada"
								: status === "paused"
									? "Pausada"
									: card.status}
							{archived && ended ? " · Arquivada" : ""}
						</p>
						<p className="font-semibold tabular-nums">
							{formatCard(card.summary.total)} de{" "}
							{formatCard(card.version.goal.target)}
						</p>
						{strip(card, false)}
						{date && (
							<p className="text-sm text-night-muted">
								{formatDayMonth(date)} ·{" "}
								{formatCard(
									card.summary.days.find((d) => d.date === date)!.total
								)}
							</p>
						)}
						{anchor === today &&
							card.summary.canRegisterToday &&
							card.summary.remaining > 0 && (
								<div className="flex flex-wrap items-center justify-between gap-1">
									<span className="text-sm">
										Falta cumprir {formatCard(card.summary.remaining)}
									</span>
									<Button
										disabled={write.isPending}
										onClick={() => act("quick")}
									>
										{quickLabel}
										{goal.type === "days" ? " hoje" : ""}
									</Button>
								</div>
							)}
						{!date && ended && (
							<Button
								variant="ghost"
								disabled={!move}
								onClick={() => move?.(r.id, !archived)}
							>
								{archived ? "Devolver ao Geral" : "Mover para Arquivados"}
							</Button>
						)}
						{!date && !ended && routines.length > 1 && (
							<div className="flex gap-1">
								<Button
									variant="ghost"
									aria-label={"Subir " + r.name}
									disabled={index === 0 || write.isPending}
									onClick={() => void reorder(index - 1)}
								>
									Subir
								</Button>
								<Button
									variant="ghost"
									aria-label={"Descer " + r.name}
									disabled={index === routines.length - 1 || write.isPending}
									onClick={() => void reorder(index + 1)}
								>
									Descer
								</Button>
							</div>
						)}
					</>
				)}
				<DialogContent className="grid grid-cols-1 gap-3 overflow-y-auto">
					<DialogTitle className="pr-8 break-words">{r.name}</DialogTitle>
					{r.description && (
						<p className="text-sm break-words text-night-muted">
							{r.description}
						</p>
					)}
					<div className="flex flex-wrap justify-between [&>button]:px-1.5">
						<Button
							variant="ghost"
							disabled={s.start <= startOfWeek(r.start_date)}
							onClick={() => go(addDays(target, -7))}
						>
							Anterior
						</Button>
						<Button
							variant="ghost"
							disabled={startOfWeek(today) < startOfWeek(r.start_date)}
							onClick={() => go(today)}
						>
							Atual
						</Button>
						<Button
							variant="ghost"
							disabled={
								s.start >= startOfWeek(addDays(today, 7)) ||
								(!!r.lifecycle.end_date && s.end >= r.lifecycle.end_date)
							}
							onClick={() => go(addDays(target, 7))}
						>
							Próxima
						</Button>
					</div>
					<p>
						{formatDayMonthYear(s.start)} a {formatDayMonthYear(s.end)}
					</p>
					<p className="font-semibold">
						{fmt(s.total)} de {fmt(goal.target)} · {view.status}
					</p>
					{undo && (
						<div
							role="status"
							className="flex items-center justify-between gap-2 rounded-md bg-night-surface-raised px-3 text-sm"
						>
							Registro semanal salvo
							<Button
								variant="link"
								onClick={() => {
									undo.run();
									setUndo(null);
								}}
							>
								Desfazer
							</Button>
						</div>
					)}
					{strip(view, true)}
					<details
						open={trigger ? true : undefined}
						className="text-sm text-night-muted"
					>
						<summary className="min-h-touch cursor-pointer py-3">
							Subtotais dos sete dias
						</summary>
						<dl>
							{s.days.map((d, i) => (
								<div
									key={d.date}
									className="flex flex-wrap justify-between gap-2 py-1"
								>
									<dt>
										{weekdayName(i)} · {formatDayMonth(d.date)}
									</dt>
									<dd>{d.date > today ? "Futuro" : fmt(d.total)}</dd>
								</div>
							))}
						</dl>
					</details>
					<p>
						{formatDayMonthYear(target)} · {fmt(day.total)}
						{!day.active ? " · Inativo ou pausado" : ""}
					</p>
					{!s.excused &&
						day.active &&
						target < today &&
						!unlocked &&
						getDayEditState(target, today) !== "past_locked" && (
							<Button variant="outline" onClick={() => unlock(true)}>
								Editar este dia
							</Button>
						)}
					{canWrite && (
						<div className="grid gap-2">
							<Button disabled={write.isPending} onClick={() => act("quick")}>
								{quickLabel}
							</Button>
							{goal.type !== "days" && (
								<>
									<div className="flex gap-2">
										{goal.type === "duration" && (
											<label className="grid flex-1 gap-1">
												Horas
												<Input
													inputMode="numeric"
													value={hours}
													onChange={(e) => setHours(e.target.value)}
												/>
											</label>
										)}
										<label className="grid flex-1 gap-1">
											{goal.type === "duration"
												? "Minutos"
												: goal.type === "quantity"
													? goal.unit
													: "Sessões"}
											<Input
												inputMode="decimal"
												value={input}
												onChange={(e) => setInput(e.target.value)}
											/>
										</label>
									</div>
									<div className="flex flex-wrap gap-2">
										{goal.type !== "sessions" && (
											<>
												<Button
													variant="outline"
													disabled={!value || write.isPending}
													onClick={() => value && act({ add: value })}
												>
													Adicionar
												</Button>
												{s.remaining > 0 && (
													<Button
														variant="outline"
														disabled={write.isPending}
														onClick={() => act("remaining")}
													>
														Adicionar o que falta
													</Button>
												)}
											</>
										)}
										<Button
											variant="outline"
											disabled={value === null || write.isPending}
											onClick={() => value !== null && act({ correct: value })}
										>
											Corrigir total do dia
										</Button>
									</div>
								</>
							)}
						</div>
					)}
					{((s.excused &&
						target <= today &&
						getDayEditState(s.end, today) !== "past_locked") ||
						(s.canRegisterToday && target === today && !s.completedOn)) && (
						<Button
							variant="ghost"
							disabled={write.isPending}
							onClick={() => act("excuse")}
						>
							{s.excused ? "Desfazer dispensa" : "Dispensar semana"}
						</Button>
					)}
					<h4 className="font-semibold">Histórico da semana</h4>
					{view.entries.map(({ mutation: m, delta }) => (
						<div
							key={m.mutation_id}
							className="flex flex-wrap items-center justify-between gap-1 text-sm"
						>
							<span>
								{"date" in m ? formatDayMonth(m.date) : "Semana"} ·{" "}
								{new Date(m.created_at).toLocaleTimeString("pt-BR", {
									timeZone: tz,
									hour: "2-digit",
									minute: "2-digit",
								})}{" "}
								·{" "}
								{m.type === "weekly.excuse"
									? m.excused
										? "Dispensada"
										: "Retomada"
									: (delta > 0 ? "+" : "−") + fmt(Math.abs(delta))}
							</span>
							{canWrite &&
								"date" in m &&
								m.date === target &&
								m.type !== "weekly.reverse" &&
								!view.entries.some(
									(e) =>
										e.mutation.type === "weekly.reverse" &&
										e.mutation.entry_id === m.mutation_id
								) && (
									<Button
										variant="ghost"
										disabled={write.isPending}
										onClick={() => act({ reverse: m.mutation_id })}
									>
										Estornar
									</Button>
								)}
						</div>
					))}
					{history && (
						<>
							<p className="text-sm text-night-muted">
								{history.rate.possible
									? history.rate.completed +
										" de " +
										history.rate.possible +
										" semanas completas atingidas"
									: "Sem semanas avaliadas"}
							</p>
							{history.lastMissed && (
								<Button
									variant="link"
									className="whitespace-normal"
									onClick={() => go(history.lastMissed!.start)}
								>
									Última abaixo da meta ·{" "}
									{formatDayMonth(history.lastMissed.start)}
								</Button>
							)}
						</>
					)}
					{(target <= today || (!date && status === "scheduled")) && (
						<div className="flex flex-wrap items-end gap-2 border-t border-night-border pt-3">
							<Button variant="outline" onClick={() => edit(true)}>
								Editar rotina
							</Button>
							{ended || status === "paused" ? (
								<Button variant="outline" onClick={() => lifecycle("resume")}>
									Retomar
								</Button>
							) : (
								status === "active" && (
									<>
										<label className="grid gap-1 text-sm">
											Retomar em
											<Input
												type="date"
												min={addDays(today, 1)}
												value={resume}
												onChange={(e) => setResume(e.target.value)}
											/>
										</label>
										<Button
											variant="outline"
											disabled={!resume}
											onClick={() => lifecycle(resume)}
										>
											Pausar
										</Button>
										<Button variant="careful" onClick={() => lifecycle("end")}>
											Encerrar rotina
										</Button>
									</>
								)
							)}
						</div>
					)}
					{error && <p role="alert">{error}</p>}
				</DialogContent>
			</Dialog>
			{!open && error && <p role="alert">{error}</p>}
			<Dialog open={editing} onOpenChange={guard.onOpenChange}>
				<DialogContent className="flex flex-col gap-0 overflow-hidden p-0">
					<WeeklyForm
						routine={r}
						today={today}
						onDirtyChange={guard.onDirtyChange}
						onSaved={() => edit(false)}
					/>
					<DiscardChangesDialog {...guard.confirm} />
				</DialogContent>
			</Dialog>
			<Dialog
				open={!!prompt}
				onOpenChange={(v) => {
					if (!v) ask(null);
				}}
			>
				<DialogContent>
					<DialogTitle>
						{prompt?.retry ? "Alteração não confirmada" : "Confirmar alteração"}
					</DialogTitle>
					{prompt && (
						<>
							<p>{prompt.text}</p>
							<div className="flex flex-wrap gap-2">
								<Button variant="ghost" onClick={() => ask(null)}>
									Cancelar
								</Button>
								{prompt.rollover && (
									<Button
										variant="outline"
										onClick={() => {
											setOpen(true);
											go(prompt.today);
											ask(null);
										}}
									>
										Ir para hoje
									</Button>
								)}
								<Button
									disabled={write.isPending}
									onClick={() => void send(prompt)}
								>
									{prompt.retry ? "Tentar novamente" : "Confirmar"}
								</Button>
							</div>
						</>
					)}
				</DialogContent>
			</Dialog>
		</article>
	);
}
