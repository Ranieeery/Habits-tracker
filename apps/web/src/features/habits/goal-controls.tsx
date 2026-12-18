import { GOAL_QUANTITY_SCALE } from "@habits/contracts";
import { useRef, useState, useEffect } from "react";
import { toast } from "sonner";
import type {
	GoalProgressMutation,
	GoalProgressEntry,
	Habit,
	QuantitativeGoal,
	GoalHistory,
} from "@habits/contracts";
import { ApiClientError } from "@habits/api-client";
import {
	goalProgress,
	goalVersionAt,
	goalValue,
	parseGoalDuration,
	parseGoalQuantity,
	getDayEditState,
	formatDayMonthYear,
	isHabitPossibleOn,
	todayIn,
} from "@habits/core";
import { Button } from "@/components/ui/button.tsx";
import { Progress } from "@/components/ui/progress.tsx";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { useHabitGoals, useWriteGoal } from "@/lib/goals.ts";
import { useServices } from "@/lib/services.ts";
import { useUserTimeZone } from "@/lib/use-today.ts";
import { useScheduleOptions } from "@/lib/use-schedule-options.ts";
import { errorMessage } from "@/lib/errors.ts";

type Operation = GoalProgressMutation;
type Entry = GoalProgressEntry;
type Write = (m: Operation) => Promise<void>;

function goalError(err: unknown) {
	const details = err instanceof ApiClientError ? err.details : null;
	return details && typeof details === "object" && "reason" in details
		? details.reason
		: null;
}

function reverse(entry: Operation, id: string, now: number): Operation {
	return {
		type: "progress.reverse",
		habit_id: entry.habit_id,
		origin_date: entry.origin_date,
		date: entry.date,
		goal_version_id: entry.goal_version_id,
		mutation_id: id,
		created_at: now,
		entry_id: entry.mutation_id,
	};
}

function History({
	entries,
	history,
	today,
	write,
	pending,
}: {
	entries: Entry[];
	history: GoalHistory;
	today: string;
	write: Write;
	pending: boolean;
}) {
	const { newId, now } = useServices();
	const zone = useUserTimeZone();
	const [unlocked, setUnlocked] = useState<string | null>(null);
	const reversed = new Set(
		entries.flatMap((e) =>
			e.mutation.type === "progress.reverse" ? [e.mutation.entry_id] : []
		)
	);
	const groups = new Map<string, Entry[]>();
	for (const e of entries) {
		const list = groups.get(e.mutation.origin_date) ?? [];
		list.push(e);
		groups.set(e.mutation.origin_date, list);
	}
	return (
		<section className="space-y-3 border-t border-night-border pt-4">
			<h3 className="font-semibold">Histórico de valores</h3>
			{!entries.length && (
				<p className="text-sm text-night-muted">Nenhum lançamento ainda.</p>
			)}
			{[...groups.keys()]
				.sort()
				.reverse()
				.map((origin) => {
					const goal = goalVersionAt(history, origin)?.goal;
					if (!goal || goal.type === "binary") return null;
					const rows = groups.get(origin)!;
					const result = goalProgress(goal, rows);
					if (!result) return null;
					return (
						<details
							key={origin}
							className="rounded-lg bg-night-surface-raised px-3 text-sm"
						>
							<summary className="min-h-touch cursor-pointer py-3 font-medium">
								{formatDayMonthYear(origin)} · {goalValue(result.total, goal)}{" "}
								de {goalValue(goal.target, goal)}
							</summary>
							<ul>
								{rows
									.slice()
									.reverse()
									.map(({ mutation: m, delta }) => {
										const state = getDayEditState(m.date, today);
										const undone = reversed.has(m.mutation_id);
										const canReverse =
											!undone &&
											m.type !== "progress.reverse" &&
											(state === "today" || state === "past_editable");
										const when = new Intl.DateTimeFormat("pt-BR", {
											dateStyle: "short",
											timeStyle: "short",
											timeZone: zone,
										}).format(m.created_at);
										return (
											<li
												key={m.mutation_id}
												className="flex flex-wrap items-center justify-between gap-2 border-t border-night-border py-2"
											>
												<div>
													<p>
														{m.type === "progress.reverse"
															? "Estorno"
															: m.type === "progress.correct"
																? "Correção"
																: "Registro"}{" "}
														· {delta < 0 ? "−" : "+"}
														{goalValue(Math.abs(delta), goal)}
														{undone ? " · Estornado" : ""}
													</p>
													<p className="text-xs text-night-muted">
														Para {formatDayMonthYear(m.date)} · lançado em{" "}
														{when}
													</p>
												</div>
												{canReverse &&
													(state === "past_editable" && unlocked !== m.date ? (
														<Button
															size="sm"
															variant="outline"
															onClick={() => setUnlocked(m.date)}
														>
															Editar este dia
														</Button>
													) : (
														<Button
															size="sm"
															variant="careful"
															disabled={pending}
															onClick={() =>
																void write(reverse(m, newId(), now()))
															}
														>
															Estornar
														</Button>
													))}
											</li>
										);
									})}
							</ul>
						</details>
					);
				})}
		</section>
	);
}

function inputValue(goal: QuantitativeGoal, amount: number) {
	if (goal.type === "duration") return String(amount);
	const fraction = String(amount % GOAL_QUANTITY_SCALE)
		.padStart(3, "0")
		.replace(/0+$/, "");
	return (
		String(Math.floor(amount / GOAL_QUANTITY_SCALE)) +
		(fraction ? "," + fraction : "")
	);
}
function Editor({
	goal,
	base,
	quick,
	total,
	revision,
	recoveredOn,
	write,
	pending,
	close,
}: {
	goal: QuantitativeGoal;
	quick: boolean;
	base: Pick<
		Operation,
		"habit_id" | "date" | "origin_date" | "goal_version_id"
	>;
	total: number;
	revision: number;
	recoveredOn?: string | null;
	write: Write;
	pending: boolean;
	close: () => void;
}) {
	const { newId, now } = useServices();
	const zone = useUserTimeZone();
	const [correct, setCorrect] = useState(false);
	const [value, setValue] = useState(quick ? inputValue(goal, goal.step) : "");
	const [hours, setHours] = useState("");
	const [confirmed, setConfirmed] = useState<string | null>(null);
	const [opened] = useState(() => ({
		revision,
		total,
		day: todayIn(zone, now()),
	}));
	const [rollover, setRollover] = useState(false);
	const amount =
		goal.type === "duration"
			? parseGoalDuration(hours, value)
			: parseGoalQuantity(value);
	const next = amount === null ? null : correct ? amount : total + amount;
	const valid = next !== null && Number.isSafeInteger(next) && next !== total;
	const changed =
		correct && (revision !== opened.revision || total !== opened.total);
	const risky =
		correct &&
		(next === 0 ||
			(total >= goal.target && next !== null && next < goal.target));
	const key = [revision, total, next].join("-");
	const earlier =
		recoveredOn &&
		recoveredOn > base.date &&
		next !== null &&
		next >= goal.target;
	const confirm =
		(earlier || risky || changed || rollover) && confirmed !== key;
	const unit = goal.type === "duration" ? "minutos" : goal.unit;
	return (
		<form
			className="space-y-3"
			onSubmit={(e) => {
				e.preventDefault();
				if (!valid || amount === null || pending) return;
				if (todayIn(zone, now()) !== opened.day && !rollover) {
					setRollover(true);
					setConfirmed(null);
					return;
				}
				if (confirm) {
					setConfirmed(key);
					return;
				}
				const fields = { ...base, mutation_id: newId(), created_at: now() };
				void write(
					correct
						? {
								...fields,
								type: "progress.correct",
								expected_revision: revision,
								expected_total: total,
								total: amount,
							}
						: { ...fields, type: "progress.add", amount }
				);
			}}
		>
			<div className="flex flex-wrap gap-1">
				{[false, true].map((mode) => (
					<Button
						type="button"
						key={String(mode)}
						variant={correct === mode ? "default" : "outline"}
						aria-pressed={correct === mode}
						onClick={() => {
							setCorrect(mode);
							setConfirmed(null);
						}}
					>
						{mode ? "Corrigir total" : "Adicionar"}
					</Button>
				))}
			</div>
			<div className="flex gap-2">
				{goal.type === "duration" && (
					<label className="min-w-0 flex-1 text-sm">
						Horas
						<Input
							inputMode="numeric"
							value={hours}
							onChange={(e) => setHours(e.target.value)}
						/>
					</label>
				)}
				<label className="min-w-0 flex-1 text-sm">
					{correct ? "Total" : "Valor"} em {unit}
					<Input
						inputMode={goal.type === "duration" ? "numeric" : "decimal"}
						value={value}
						onChange={(e) => setValue(e.target.value)}
					/>
				</label>
			</div>
			{total < goal.target && !correct && (
				<Button
					variant="ghost"
					size="sm"
					className="whitespace-normal wrap-anywhere"
					type="button"
					onClick={() => {
						setHours("");
						setValue(inputValue(goal, goal.target - total));
					}}
				>
					Adicionar o que falta · {goalValue(goal.target - total, goal)}
				</Button>
			)}
			<p role="status" className="text-sm">
				{valid
					? "Novo total de " +
						goalValue(next, goal) +
						" de " +
						goalValue(goal.target, goal) +
						(correct
							? " · ajuste de " +
								(next < total ? "−" : "+") +
								goalValue(Math.abs(next - total), goal)
							: "")
					: value || hours
						? "Informe um valor válido que altere o saldo."
						: "Saldo de " + goalValue(total, goal)}
			</p>
			{rollover && (
				<p role="alert">
					O dia mudou. Este registro será atribuído a{" "}
					{formatDayMonthYear(base.date)}.
				</p>
			)}
			{changed && (
				<p role="alert">
					O saldo mudou para {goalValue(total, goal)}. Confira o novo total
					antes de substituir.
				</p>
			)}
			{earlier && (
				<p className="text-night-warning">
					A conclusão de {formatDayMonthYear(recoveredOn)} passará para{" "}
					{formatDayMonthYear(base.date)}. Os registros posteriores ficarão como
					excedente.
				</p>
			)}
			{risky && (
				<p className="text-night-warning">
					{next === 0
						? "O saldo ficará zerado."
						: "A ocorrência voltará a ficar pendente."}
				</p>
			)}
			<div className="flex flex-wrap justify-end gap-2">
				<Button type="button" variant="ghost" onClick={close}>
					Cancelar
				</Button>
				<Button type="submit" disabled={!valid || pending}>
					{confirm
						? "Revisar alteração"
						: confirmed === key
							? "Confirmar alteração"
							: correct
								? "Salvar correção"
								: "Registrar"}
				</Button>
			</div>
		</form>
	);
}

export function GoalControls({
	habit,
	today,
	date = today,
	origin = date,
	editable = false,
	day = false,
	badge,
	detail = false,
	firstHabit,
	description,
}: {
	habit: Habit;
	today: string;
	date?: string;
	origin?: string;
	editable?: boolean;
	day?: boolean;
	badge?: string;
	detail?: boolean;
	firstHabit?: boolean;
	description?: string | null;
}) {
	const { entries, history, supported } = useHabitGoals(habit.id);
	const { newId, now } = useServices();
	const { options, ready } = useScheduleOptions();
	const mutation = useWriteGoal();
	const [target, setTarget] = useState<{
		date: string;
		origin: string;
		quick: boolean;
	} | null>(null);
	const open = target !== null;
	const setOpen = (value: boolean) =>
		setTarget(value ? { date, origin, quick: false } : null);
	const targetDate = target?.date ?? date;
	const targetOrigin = target?.origin ?? origin;
	const [failed, setFailed] = useState<{
		m: Operation;
		message: string;
	} | null>(null);
	const trigger = useRef<HTMLButtonElement>(null);
	const saving = useRef(false);
	useEffect(() => {
		if (firstHabit) trigger.current?.focus();
	}, [firstHabit]);
	const due =
		options.reschedules.byHabit.get(habit.id)?.byEffective.get(targetOrigin)
			?.original ?? targetOrigin;
	const version = goalVersionAt(history, due);
	const goal = version && version.goal.type !== "binary" ? version.goal : null;
	if (!goal && !history.some((v) => v.goal.type !== "binary")) return null;
	const allowed =
		supported &&
		ready &&
		(day || targetOrigin !== targetDate
			? editable
			: isHabitPossibleOn(habit, targetDate, options));
	const rows = entries.filter((e) => e.mutation.origin_date === due);
	const progress =
		goal &&
		goalProgress(
			goal,
			rows.filter((e) => e.mutation.date <= targetDate)
		);
	const recoveredOn = goal && goalProgress(goal, rows)?.completedOn;
	const base = {
		habit_id: habit.id,
		goal_version_id: version?.id ?? "",
		origin_date: due,
		date: targetDate,
	};
	const write: Write = async (m) => {
		if (saving.current) return;
		saving.current = true;
		setFailed(null);
		try {
			await mutation.mutateAsync(m);
			if (m.type === "progress.reverse") {
				toast.success("Lançamento estornado");
				return;
			}
			setOpen(false);
			if (document.activeElement === document.body) trigger.current?.focus();
			toast.success("Progresso registrado · " + habit.name, {
				id: "goal-undo",
				duration: 6000,
				action: {
					label: "Desfazer",
					onClick: () => {
						void write(reverse(m, newId(), now()));
					},
				},
			});
		} catch (error) {
			const reason = goalError(error);
			const message =
				reason === "retry"
					? "A rotina mudou durante o registro. Tente novamente para enviar o mesmo lançamento."
					: reason === "stale_total"
						? "Outro aparelho alterou o saldo. Confira os valores e confirme novamente."
						: reason === "invalid_balance"
							? "O saldo ficaria negativo ou acima do limite. Revise as correções desta ocorrência antes de tentar novamente."
							: reason === "already_reversed"
								? "Este lançamento já foi estornado."
								: errorMessage(error);
			setFailed({ m, message });
			if (!open || m.type === "progress.reverse") toast.error(message);
		} finally {
			saving.current = false;
		}
	};
	const retry =
		failed &&
		(!(mutation.error instanceof ApiClientError) ||
			mutation.error.status >= 500 ||
			(mutation.error.status === 409 && goalError(mutation.error) === "retry"));
	const pending = mutation.isPending || !!retry;
	const failure = failed && (
		<div className="w-full text-sm text-night-danger" role="alert">
			{failed.message}
			{retry ? (
				<Button size="sm" variant="ghost" onClick={() => void write(failed.m)}>
					Tentar novamente
				</Button>
			) : null}
		</div>
	);
	const log = (
		<History
			history={history}
			entries={entries}
			today={today}
			pending={pending}
			write={write}
		/>
	);
	return (
		<div className={day ? "min-w-0 flex-1" : "w-full min-w-0"}>
			<Dialog
				open={open}
				onOpenChange={(v) => {
					if (!mutation.isPending) setOpen(v);
				}}
			>
				<div className="flex items-center gap-1">
					<DialogTrigger asChild>
						<button
							ref={trigger}
							type="button"
							className="flex min-h-touch min-w-0 flex-1 flex-col gap-1 rounded-lg px-2 py-2 text-left hover:bg-night-surface-raised"
							aria-label={day ? undefined : "Ver progresso de " + habit.name}
						>
							{day && (
								<span className="font-medium wrap-anywhere">{habit.name}</span>
							)}
							{description && (
								<span className="line-clamp-1 text-sm text-night-muted">
									{description}
								</span>
							)}
							{badge && (
								<span className="text-xs text-night-warning">{badge}</span>
							)}
							{progress && goal ? (
								<>
									<span className="text-sm font-semibold text-night-accent-text">
										{goalValue(progress.total, goal)} de{" "}
										{goalValue(goal.target, goal)}
									</span>
									<Progress
										className="h-1.5"
										value={Math.min(100, progress.ratio * 100)}
										aria-label={"Progresso de " + habit.name}
									/>
									<span className="text-xs text-night-muted">
										{progress.completedOn
											? "Meta atingida"
											: allowed
												? "Faltam " + goalValue(progress.remaining, goal)
												: "Consultar histórico"}
									</span>
								</>
							) : (
								<span className="text-sm text-night-accent-text">
									Histórico de valores
								</span>
							)}
						</button>
					</DialogTrigger>
					{goal && progress && allowed && !progress.completedOn && (
						<Button
							className="max-w-[42%] whitespace-normal wrap-anywhere"
							variant="outline"
							size="sm"
							disabled={pending}
							aria-label={
								"Adicionar " + goalValue(goal.step, goal) + " a " + habit.name
							}
							onClick={() => {
								if (
									recoveredOn &&
									recoveredOn > date &&
									goal.step >= progress.remaining
								) {
									setTarget({ date, origin, quick: true });
									return;
								}
								void write({
									...base,
									type: "progress.add",
									mutation_id: newId(),
									created_at: now(),
									amount: goal.step,
								});
							}}
						>
							+{goalValue(goal.step, goal)}
						</Button>
					)}
				</div>
				{!open && failure}
				<DialogContent className="max-h-[85dvh] overflow-y-auto">
					<DialogHeader>
						<DialogTitle>{habit.name}</DialogTitle>
						<DialogDescription>
							{formatDayMonthYear(targetDate)}
							{goal && progress
								? " · " +
									goalValue(progress.total, goal) +
									" de " +
									goalValue(goal.target, goal)
								: ""}
							{due !== targetDate
								? " · referente a " + formatDayMonthYear(due)
								: ""}
						</DialogDescription>
					</DialogHeader>
					{goal && progress && allowed && (
						<Editor
							quick={!!target?.quick}
							goal={goal}
							base={base}
							total={progress.total}
							revision={rows.length}
							recoveredOn={recoveredOn}
							write={write}
							pending={pending}
							close={() => setOpen(false)}
						/>
					)}
					{failure}
					{log}
				</DialogContent>
			</Dialog>
			{detail && log}
		</div>
	);
}
