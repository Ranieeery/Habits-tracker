import {
	HabitName,
	HabitDescription,
	type WeeklyRoutine,
	type WeeklyGoal,
	type WeeklyMutation,
} from "@habits/contracts";
import { useState, useEffect, useRef } from "react";
import {
	weeklyDraft,
	keyAfterLast,
	parseWeeklyDraft,
	weeklyEditGoal,
	weeklyMutations,
	weeklyValue,
	weeklyPeriod,
	startOfWeek,
	addDays,
	formatDayMonthYear,
	weeklyGoalEditDate,
	setRoutineEnd,
} from "@habits/core";
import { toast } from "sonner";
import { DialogTitle } from "@/components/ui/dialog.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { useServices } from "@/lib/services.ts";
import { errorMessage } from "@/lib/errors.ts";
import { useRecordWeekly, useWeeklyRange } from "./use-weekly.ts";

const modes = {
	days: "Dias diferentes",
	sessions: "Sessões",
	quantity: "Quantidade",
	duration: "Duração",
} as const;
type Mode = WeeklyGoal["type"];
type Draft = ReturnType<typeof weeklyDraft>;
export function WeeklyForm({
	routine: initial,
	today,
	initialName = "",
	initialDescription = "",
	onBack,
	onSaved,
	onDirtyChange,
}: {
	routine?: WeeklyRoutine;
	today: string;
	initialName?: string;
	initialDescription?: string;
	onBack?: (name: string, description: string) => void;
	onSaved: () => void;
	onDirtyChange?: (dirty: boolean) => void;
}) {
	const [routine] = useState(initial);
	const { now, newId } = useServices();
	const [id] = useState(() => routine?.id ?? newId());
	const [name, setName] = useState(routine?.name ?? initialName);
	const [description, setDescription] = useState(
		routine?.description ?? initialDescription
	);
	const [end, setEnd] = useState(routine?.lifecycle.end_date ?? "");
	const [start, setStart] = useState(routine?.start_date ?? today);
	const original = routine && weeklyEditGoal(routine);
	const [mode, setMode] = useState<Mode>(original?.type ?? "days");
	const [drafts, setDrafts] = useState<Partial<Record<Mode, Draft>>>(() =>
		original ? { [original.type]: weeklyDraft(original) } : {}
	);
	const draft = drafts[mode] ?? {
		...weeklyDraft(),
		type: mode,
		target: mode === "days" || mode === "sessions" ? "3" : "",
		step: mode === "duration" ? "15" : mode === "quantity" ? "1" : "",
	};
	const goal = parseWeeklyDraft(draft);
	const [problem, setProblem] = useState("");
	const [remaining, setRemaining] = useState<WeeklyMutation[]>([]);
	const [busy, setBusy] = useState(false);
	const form = useRef<HTMLFormElement>(null);
	const write = useRecordWeekly();
	const support = useWeeklyRange("1900-01-07", "9999-12-25");
	const next = addDays(startOfWeek(today), 7);
	const dirty =
		!!onBack ||
		name !== routine?.name ||
		description !== routine.description ||
		end !== (routine.lifecycle.end_date ?? "") ||
		mode !== original?.type ||
		JSON.stringify(draft) !== JSON.stringify(weeklyDraft(original));
	useEffect(() => onDirtyChange?.(dirty), [onDirtyChange, dirty]);
	function fail(message: string, field?: string) {
		setProblem(message);
		if (field)
			form.current
				?.querySelector<HTMLElement>('[name="' + field + '"]')
				?.focus();
	}
	function numeric(
		key: "target" | "step" | "hours" | "stepHours",
		label: string
	) {
		return (
			<label className="grid min-w-0 flex-1 gap-1 text-sm">
				{label}
				<Input
					name={key}
					inputMode={mode === "quantity" ? "decimal" : "numeric"}
					value={draft[key]}
					onChange={(e) =>
						setDrafts({
							...drafts,
							[mode]: { ...draft, [key]: e.target.value },
						})
					}
				/>
			</label>
		);
	}
	let lifecycle: ReturnType<typeof setRoutineEnd> | null;
	try {
		lifecycle = setRoutineEnd(
			routine ?? { start_date: start },
			end || null,
			today
		);
	} catch {
		lifecycle = null;
	}
	const period =
		lifecycle && weeklyPeriod({ start_date: start, lifecycle }, start);
	const effective =
		routine && lifecycle
			? weeklyGoalEditDate({ ...routine, lifecycle }, routine.history, today)
			: null;
	const changed =
		original &&
		goal &&
		(original.type !== goal.type ||
			original.target !== goal.target ||
			(original.type === "quantity" &&
				goal.type === "quantity" &&
				original.unit !== goal.unit));
	async function submit() {
		if (busy) return;
		if (!HabitName.safeParse(name).success)
			return fail("Confira o nome da rotina.", "name");
		if (!HabitDescription.safeParse(description).success)
			return fail("Confira a descrição.", "description");
		if (!goal)
			return fail(
				"Confira a meta, a unidade e o incremento. Use valores positivos e incremento até a meta.",
				mode === "quantity" && !draft.unit.trim() ? "unit" : "target"
			);
		if (!lifecycle || (end && end < start))
			return fail("O término deve ser igual ou posterior ao início.", "end");
		if (changed && !effective)
			return fail(
				"A rotina termina antes da nova meta. Ajuste o término.",
				"end"
			);
		const operations = remaining.length
			? remaining
			: weeklyMutations(
					{
						habit_id: id,
						sort_key: routine
							? undefined
							: keyAfterLast(support.data?.routines ?? []),
						name: name.trim(),
						description: description.trim(),
						start_date: start,
						lifecycle,
						goal,
					},
					routine ?? null,
					today,
					newId,
					now()
				);
		if (!operations)
			return fail(
				"Confira a vigência da rotina e os valores da meta.",
				"target"
			);
		const queue = [...operations];
		setBusy(true);
		setProblem("");
		try {
			while (queue.length) {
				await write.mutateAsync(queue[0]!);
				queue.shift();
			}
			toast(routine ? "Rotina atualizada" : "Meta semanal criada");
			onSaved();
		} catch (e) {
			setRemaining(queue);
			fail(errorMessage(e));
		} finally {
			setBusy(false);
		}
	}
	return (
		<form
			ref={form}
			className="flex min-h-0 flex-col"
			onSubmit={(e) => {
				e.preventDefault();
				void submit();
			}}
			onKeyDown={(e) => {
				if (e.ctrlKey && e.key === "Enter") {
					e.preventDefault();
					void submit();
				}
			}}
		>
			<DialogTitle className="px-5 pt-5 font-display text-2xl">
				{routine ? "Editar meta semanal" : "Meta semanal flexível"}
			</DialogTitle>
			<fieldset
				disabled={busy || !!remaining.length}
				className="flex min-h-0 flex-col gap-4 overflow-y-auto p-5"
			>
				{routine && (
					<p className="text-sm text-night-muted">
						Para mudar para dias fixos, crie outra rotina. Para preservar os
						registros anteriores, use Encerrar rotina no detalhe desta meta.
					</p>
				)}
				{onBack && (
					<Button
						variant="ghost"
						type="button"
						onClick={() => onBack(name, description)}
					>
						Voltar à frequência fixa
					</Button>
				)}
				<label className="grid gap-1">
					Nome
					<Input
						autoFocus
						name="name"
						value={name}
						onChange={(e) => setName(e.target.value)}
					/>
				</label>
				<fieldset className="grid grid-cols-2 gap-2">
					<legend className="mb-2 font-semibold">O que contar?</legend>
					{(Object.keys(modes) as Mode[]).map((m) => (
						<Button
							key={m}
							className="whitespace-normal"
							type="button"
							variant={m === mode ? "default" : "outline"}
							aria-pressed={m === mode}
							onClick={() => setMode(m)}
						>
							{modes[m]}
						</Button>
					))}
				</fieldset>
				<div className="flex gap-2">
					{mode === "duration" && numeric("hours", "Horas")}
					{numeric(
						"target",
						mode === "duration"
							? "Minutos"
							: mode === "days"
								? "Dias por semana (1 a 7)"
								: mode === "sessions"
									? "Sessões por semana"
									: "Meta semanal"
					)}
					{mode === "quantity" && (
						<label className="grid min-w-0 flex-1 gap-1 text-sm">
							Unidade
							<Input
								name="unit"
								value={draft.unit}
								onChange={(e) =>
									setDrafts({
										...drafts,
										[mode]: { ...draft, unit: e.target.value },
									})
								}
							/>
						</label>
					)}
				</div>
				{(mode === "duration" || mode === "quantity") && (
					<div className="flex gap-2">
						{mode === "duration" && numeric("stepHours", "Incremento em horas")}
						{numeric(
							"step",
							mode === "duration"
								? "Incremento em minutos"
								: "Incremento rápido"
						)}
					</div>
				)}
				{!routine && (
					<div className="flex flex-wrap gap-2">
						{[today, next].map((d) => (
							<Button
								type="button"
								key={d}
								className="max-w-full whitespace-normal"
								aria-pressed={start === d}
								variant={start === d ? "default" : "outline"}
								onClick={() => setStart(d)}
							>
								{d === today ? "Começar hoje" : "Começar no próximo domingo"}
							</Button>
						))}
					</div>
				)}
				<label className="grid gap-1">
					Término opcional
					<Input
						type="date"
						min={start}
						name="end"
						value={end}
						onChange={(e) => setEnd(e.target.value)}
					/>
				</label>
				<label className="grid gap-1">
					Descrição
					<textarea
						name="description"
						className="min-h-touch rounded-md border border-night-border-control bg-night-bg p-2"
						value={description}
						onChange={(e) => setDescription(e.target.value)}
					/>
				</label>
			</fieldset>
			<div className="grid gap-2 border-t border-night-border p-4 text-sm">
				{goal && period && (
					<div className="text-night-muted">
						<strong className="text-night-foreground">
							{changed && weeklyValue(original.target, original) + " → "}
							{weeklyValue(goal.target, goal)} por semana
						</strong>
						{!routine ? (
							<>
								<p>
									{formatDayMonthYear(start)} a{" "}
									{formatDayMonthYear(
										end && end < period.end ? end : period.end
									)}
									{period.kind === "partial"
										? " · Semana parcial, fora da taxa"
										: ""}
								</p>
								{period.kind === "partial" &&
									(!end || end >= addDays(period.end, 7)) && (
										<p>
											Primeira semana completa em{" "}
											{formatDayMonthYear(addDays(period.end, 1))}
										</p>
									)}
							</>
						) : changed && effective ? (
							<p>Válida a partir de {formatDayMonthYear(effective)}</p>
						) : null}
						{mode === "sessions" && (
							<p>Você pode registrar várias sessões no mesmo dia.</p>
						)}
						{mode === "days" && (
							<p>Cada dia conta uma vez. Você escolhe os dias.</p>
						)}
					</div>
				)}
				{(problem || support.isError || support.data?.supported === false) && (
					<p role="alert" className="text-night-danger">
						{problem || "A API semanal está indisponível."}
					</p>
				)}
				{(support.isError || support.data?.supported === false) && (
					<Button variant="outline" onClick={() => void support.refetch()}>
						Verificar disponibilidade
					</Button>
				)}
				<Button
					type="submit"
					disabled={busy || support.isError || !support.data?.supported}
				>
					{busy
						? "Salvando…"
						: remaining.length
							? "Tentar novamente"
							: routine
								? "Salvar"
								: "Criar rotina"}
				</Button>
			</div>
		</form>
	);
}
