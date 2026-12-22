import { CardHeader } from "../habits/card-header.tsx";
import type { CardActions } from "../habits/card-model.ts";
import { weeklyOrder, weeklyReorder, weeklyDayLabel } from "./weekly-model.ts";
import { useRef, useState, useEffect } from "react";
import { View, Text, ScrollView } from "react-native";
import type { WeeklyRoutine, WeeklyMutation } from "@habits/contracts";
import {
	addDays,
	startOfWeek,
	getDayEditState,
	weeklyHistory,
	weeklyValue,
	weeklyInput,
	weeklyAction,
	weeklyView,
	weeklyLifecycle,
	weeklyPartialStarts,
	routineStatus,
	todayIn,
	type WeeklyAction,
} from "@habits/core";
import { useUserTimeZone } from "@/data/today.ts";
import { useServices } from "@/data/services.ts";
import { useRecordWeekly } from "@/data/hooks.ts";
import { TextField } from "@/ui/text-field.tsx";
import { ConfirmDialog } from "@/ui/confirm-dialog.tsx";
import { BottomSheet } from "@/ui/bottom-sheet.tsx";
import { DatePicker } from "@/ui/date-picker.tsx";
import { Button } from "@/ui/button.tsx";
import { formatShortDate as fmt } from "@/lib/format.ts";
import { WeeklyEdit } from "./weekly-edit.tsx";
import type { Weeks } from "./use-weeklies.ts";

export interface Question {
	title: string;
	body: string;
	label: string;
	accept: () => void;
	useToday?: () => void;
}
export interface WeeklyProps {
	routine: WeeklyRoutine;
	weeks: Weeks;
	today: string;
}
export function WeeklyCard({
	routine: r,
	weeks,
	today,
	date,
	management = false,
	actions,
	onDismissDetail,
}: {
	date: string;
	management?: boolean;
	actions?: CardActions;
	onDismissDetail?: () => void;
} & WeeklyProps) {
	const { newId, now } = useServices();
	const zone = useUserTimeZone();
	const record = useRecordWeekly();
	const busy = useRef(false);
	const lastQuick = useRef<number | null>(null);
	const [openedDay, setOpenedDay] = useState(today);
	const [open, setOpen] = useState(!!onDismissDetail);
	const [editing, setEditing] = useState(false);
	const [dirty, setDirty] = useState(false);
	const [selected, select] = useState(date);
	const [unlock, setUnlock] = useState("");
	const [amount, setAmount] = useState("");
	const [hours, setHours] = useState("");
	const [pause, setPause] = useState("");
	const [notice, setNotice] = useState("");
	const [question, ask] = useState<Question | null>(null);
	const [undo, setUndo] = useState<{ date: string; id: string } | null>(null);
	useEffect(() => {
		if (undo) {
			const timer = setTimeout(() => setUndo(null), 6000);
			return () => clearTimeout(timer);
		}
	}, [undo]);
	const activeDate = open ? selected : date;
	const status = routineStatus(r, today);
	const view = weeklyView(r, weeks.entries, activeDate, today);
	if (!view) return null;
	const {
		summary: s,
		version: { goal },
	} = view;
	const value = (n: number) => weeklyValue(n, goal);
	const day = s.days.find((d) => d.date === activeDate)!;
	const total = value(s.total) + " de " + value(goal.target);
	const pending = weeks.pending.filter((row) => row.mutation.habit_id === r.id);
	const blocked = weeks.blocked.includes(r.id);
	const disabled = blocked || !weeks.supported || record.isPending;
	const editable =
		day.active &&
		!s.excused &&
		getDayEditState(activeDate, today) !== "past_locked" &&
		activeDate <= today &&
		(activeDate === today || unlock === activeDate);
	const navigate = (target: string) => {
		setOpenedDay(todayIn(zone, now()));
		select(target);
		setUnlock("");
		setAmount("");
		setHours("");
		setNotice("");
		setPause("");
	};
	const begin = () => {
		navigate(date);
		setOpen(true);
	};
	const close = () => {
		if (question) {
			ask(null);
			return;
		}
		if (busy.current) return;
		if (editing) {
			const dismiss = () => {
				setEditing(false);
				setDirty(false);
				setNotice("");
			};
			if (dirty)
				ask({
					title: "Descartar alterações?",
					body: "As alterações não salvas serão perdidas.",
					label: "Descartar",
					accept: dismiss,
				});
			else dismiss();
		} else if (onDismissDetail) onDismissDetail();
		else setOpen(false);
	};
	const save = async (ops: WeeklyMutation[], success: () => void) => {
		if (busy.current) return;
		busy.current = true;
		try {
			for (const mutation of ops)
				await record.mutateAsync({
					user: weeks.user,
					from: activeDate,
					to: activeDate,
					mutation,
				});
			setNotice("Alteração salva no aparelho.");
			success();
		} catch {
			setNotice(
				"Não foi possível salvar. Confira o saldo e a sincronização antes de tentar novamente."
			);
		} finally {
			busy.current = false;
		}
	};
	function act(action: WeeklyAction, target = activeDate, immediate = false) {
		const instant = now();
		if (action === "quick" && immediate) {
			if (
				lastQuick.current !== null &&
				instant >= lastQuick.current &&
				instant - lastQuick.current < 500
			)
				return;
			lastQuick.current = instant;
		}
		const current = todayIn(zone, instant);
		const preview = weeklyAction(
			r,
			weeks.entries,
			target,
			current,
			action,
			newId(),
			now()
		);
		if (!preview) {
			setNotice(
				"Confira o valor, a data ou o saldo. O registro pode ter sido alterado."
			);
			return;
		}
		const { mutation, before, after, summary, warnings } = preview;
		const run = () => {
			const live = todayIn(zone, now());
			if (live !== current) {
				ask({
					title: "O dia mudou",
					body:
						"Manter o registro de " +
						fmt(target) +
						" na semana de " +
						fmt(startOfWeek(target)) +
						"?",
					label: "Manter data",
					accept: () => act(action, target),
					useToday: () => {
						navigate(live);
						setOpen(true);
					},
				});
				return;
			}
			void save([mutation], () => {
				setAmount("");
				setHours("");
				setUndo(
					mutation.type === "weekly.reverse" ||
						mutation.type === "weekly.excuse"
						? null
						: { id: mutation.mutation_id, date: target }
				);
			});
		};
		const changed =
			current !== today ||
			(open && openedDay !== current) ||
			(action !== "excuse" &&
				target < today &&
				unlock !== target &&
				!immediate);
		if (immediate && !changed && !warnings.length) {
			run();
			return;
		}
		ask({
			title: changed
				? "Confirmar a data anterior?"
				: action === "excuse"
					? s.excused
						? "Desfazer dispensa?"
						: "Dispensar semana?"
					: "Confirmar registro?",
			body: [
				fmt(summary.start) + " a " + fmt(summary.end),
				action === "excuse"
					? "Saldo mantido"
					: fmt(target) + " · " + value(before) + " → " + value(after),
				"Semana · " + value(s.total) + " → " + value(summary.total),
				...warnings,
			]
				.filter(Boolean)
				.join("\n"),
			label: "Confirmar",
			accept: run,
			useToday: changed
				? () => {
						navigate(current);
						setOpen(true);
					}
				: undefined,
		});
	}
	const quick =
		goal.type === "days"
			? (day.total ? "Desmarcar" : "Marcar") +
				(activeDate === today ? " hoje" : " dia")
			: goal.type === "sessions"
				? "Adicionar sessão"
				: "+ " + value(view.step);
	const info = (
		<>
			<Text className="text-base font-semibold text-night-foreground">
				{total}
			</Text>
			<Text className="text-sm text-night-muted">
				{fmt(s.start)} a {fmt(s.end)} ·{" "}
				{status === "ended" && management && !open
					? "Encerrada"
					: status === "paused" && activeDate === today
						? "Pausada"
						: status === "scheduled"
							? "Agendada"
							: view.status}
			</Text>
			{s.remaining > 0 &&
			!s.excused &&
			s.phase === "open" &&
			s.kind !== "inactive" ? (
				<Text className="text-sm text-night-muted">
					Restante · {value(s.remaining)}
				</Text>
			) : null}
			{blocked || pending.length || !weeks.supported ? (
				<Text className="text-sm text-night-muted">
					{blocked
						? "Revise o conflito em Sincronização."
						: !weeks.supported
							? "Sincronize com a API atual para registrar."
							: pending.length + " em sincronização"}
				</Text>
			) : null}
		</>
	);
	const feedback = (
		<>
			{notice ? (
				<Text
					accessibilityLiveRegion="polite"
					className="text-base text-night-foreground"
				>
					{notice}
				</Text>
			) : null}
			{undo && undo.date === activeDate ? (
				<Button
					label="Desfazer"
					variant="outline"
					disabled={disabled}
					onPress={() => act({ reverse: undo.id }, undo.date, true)}
				/>
			) : null}
		</>
	);
	const popup = question ? (
		<ConfirmDialog
			visible
			inline={open}
			title={question.title}
			body={question.body}
			confirmLabel={question.label}
			cancelLabel={question.useToday ? "Ir para hoje" : "Cancelar"}
			onCancel={() => {
				ask(null);
				question.useToday?.();
			}}
			onConfirm={() => {
				ask(null);
				question.accept();
			}}
		/>
	) : null;
	const history = open ? weeklyHistory(r, weeks.entries, today) : null;
	const change = (command: string, label: string) => {
		const lifecycle = weeklyLifecycle(r, today, command);
		if (!lifecycle) {
			setNotice("Revise o período da rotina.");
			return;
		}
		const affected = weeklyPartialStarts(r, lifecycle, today, command);
		const balance = weeklyView(r, weeks.entries, today, today);
		ask({
			title: label + "?",
			body: [
				r.name,
				balance
					? "Saldo preservado nesta semana · " +
						weeklyValue(balance.summary.total, balance.version.goal)
					: "Os registros serão preservados.",
				affected.length
					? "Semanas parciais a partir de " + affected.map(fmt).join(" e ")
					: "",
				command === "end" ? "Hoje é o último dia da rotina." : "",
			]
				.filter(Boolean)
				.join("\n"),
			label,
			accept: () =>
				void save(
					[
						{
							habit_id: r.id,
							mutation_id: newId(),
							created_at: now(),
							type: "weekly.update",
							expected_revision: r.revision,
							changes: { lifecycle },
						},
					],
					() => setPause("")
				),
		});
	};
	const ordered = weeklyOrder(weeks.routines, today);
	const index = ordered.findIndex((item) => item.id === r.id);
	const move = (to: number) =>
		void save(weeklyReorder(ordered, r.id, to, newId, now()), () =>
			setNotice("Ordem atualizada.")
		);
	const input = weeklyInput(goal, amount, hours);
	return (
		<>
			{!onDismissDetail ? (
				<View className="gap-2 rounded-xl border border-night-border bg-night-surface p-3">
					{actions ? (
						<View className="-mx-3 -mt-2">
							<CardHeader
								name={r.name}
								label={
									r.name + (actions.archive?.archived ? ", Em Arquivados" : "")
								}
								hint="Abrir detalhe semanal"
								onPress={begin}
								actions={actions}
								edit={
									!disabled && (date <= today || status === "scheduled")
										? {
												label: "Editar rotina",
												run: () => {
													begin();
													setEditing(true);
												},
											}
										: undefined
								}
							>
								<Text className="text-sm font-semibold text-night-accent-text">
									{actions.archive?.archived
										? "Meta semanal · Em Arquivados"
										: "Meta semanal"}
								</Text>
							</CardHeader>
						</View>
					) : (
						<Button
							variant="ghost"
							label={r.name}
							accessibilityHint="Abrir detalhe semanal"
							onPress={begin}
						/>
					)}
					{!open ? info : null}
					{!open && goal.type === "days" ? (
						<View className="flex-row flex-wrap gap-1">
							{s.days.map((d, i) => (
								<View
									key={d.date}
									accessible
									accessibilityLabel={
										fmt(d.date) + " · " + weeklyDayLabel(r, d, today, goal)
									}
									className={
										d.date === today
											? "items-center rounded-md border border-night-accent-text px-1 py-1"
											: "items-center px-1 py-1"
									}
								>
									<Text className="text-sm text-night-muted">
										{["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"][i]}
									</Text>
									<Text className="text-base font-bold text-night-accent-text">
										{d.total
											? "✓"
											: !d.active
												? "∕"
												: d.date > today
													? "·"
													: "—"}
									</Text>
								</View>
							))}
						</View>
					) : null}
					{!open && date !== today && date < today ? (
						<Text className="text-sm text-night-muted">
							Neste dia · {value(day.total)}
						</Text>
					) : null}
					{!open && editable && !s.completedOn ? (
						<Button
							label={quick}
							disabled={disabled}
							onPress={() => act("quick", activeDate, true)}
						/>
					) : null}
					{!open ? (
						<>
							{feedback}
							{popup}
						</>
					) : null}
				</View>
			) : null}
			{open ? (
				<BottomSheet
					visible
					title={editing ? "Editar meta semanal" : r.name}
					onClose={close}
					overlay={popup}
				>
					<ScrollView
						keyboardShouldPersistTaps="handled"
						contentContainerStyle={{ gap: 12, paddingBottom: 12 }}
					>
						{editing ? (
							<WeeklyEdit
								routine={r}
								today={today}
								disabled={disabled}
								ask={ask}
								save={save}
								onDirty={setDirty}
								done={() => {
									setEditing(false);
									setDirty(false);
								}}
							/>
						) : (
							<>
								<View className="flex-row flex-wrap gap-1">
									<Button
										variant="ghost"
										label="Anterior"
										disabled={s.start <= r.start_date}
										onPress={() => navigate(addDays(selected, -7))}
									/>
									<Button
										variant="ghost"
										label="Atual"
										disabled={today < r.start_date}
										onPress={() => navigate(today)}
									/>
									<Button
										variant="ghost"
										label="Próxima"
										disabled={
											s.start > today ||
											(!!r.lifecycle.end_date && s.end >= r.lifecycle.end_date)
										}
										onPress={() => navigate(addDays(selected, 7))}
									/>
								</View>
								{info}
								{management &&
								ordered.length > 1 &&
								index >= 0 &&
								selected <= today ? (
									<View className="flex-row flex-wrap gap-2">
										<Button
											variant="secondary"
											label="Mover acima"
											disabled={disabled || index === 0}
											onPress={() => move(index - 1)}
										/>
										<Button
											variant="secondary"
											label="Mover abaixo"
											disabled={disabled || index === ordered.length - 1}
											onPress={() => move(index + 1)}
										/>
									</View>
								) : null}
								{history ? (
									<Text className="text-sm text-night-muted">
										{history.rate.possible
											? history.rate.completed +
												" de " +
												history.rate.possible +
												" semanas completas atingidas"
											: "Sem semanas avaliadas"}
										{history.lastMissed
											? " · Última abaixo da meta em " +
												fmt(history.lastMissed.start)
											: ""}
									</Text>
								) : null}
								{s.days.map((d) => (
									<Button
										variant={d.date === selected ? "outline" : "ghost"}
										key={d.date}
										label={
											fmt(d.date) + " · " + weeklyDayLabel(r, d, today, goal)
										}
										onPress={() => navigate(d.date)}
									/>
								))}
								<Text className="text-base font-semibold text-night-foreground">
									{fmt(selected)} · {value(day.total)}
								</Text>
								{day.active &&
								selected < today &&
								getDayEditState(selected, today) !== "past_locked" &&
								!editable &&
								!s.excused ? (
									<Button
										label="Editar este dia"
										variant="outline"
										onPress={() => setUnlock(selected)}
									/>
								) : null}
								{editable ? (
									<>
										<Button
											disabled={disabled}
											label={quick}
											onPress={() => act("quick")}
										/>
										{goal.type !== "days" ? (
											<>
												{goal.type === "duration" ? (
													<TextField
														label="Horas"
														value={hours}
														onChangeText={setHours}
														keyboardType="number-pad"
													/>
												) : null}
												<TextField
													label={
														goal.type === "duration"
															? "Minutos"
															: goal.type === "quantity"
																? goal.unit
																: "Sessões do dia"
													}
													value={amount}
													onChangeText={setAmount}
													keyboardType="decimal-pad"
												/>
												{goal.type !== "sessions" ? (
													<>
														<Button
															label="Adicionar"
															disabled={disabled || !input}
															onPress={() => input && act({ add: input })}
														/>
														{s.remaining ? (
															<Button
																label="Adicionar o que falta"
																disabled={disabled}
																variant="outline"
																onPress={() => act("remaining")}
															/>
														) : null}
													</>
												) : null}
												<Button
													label="Corrigir total do dia"
													variant="secondary"
													disabled={
														disabled || input === null || input === day.total
													}
													onPress={() =>
														input !== null && act({ correct: input })
													}
												/>
											</>
										) : null}
									</>
								) : null}
								{selected <= today &&
								(s.excused
									? getDayEditState(s.end, today) !== "past_locked"
									: s.phase === "open" &&
										s.canRegisterToday &&
										!s.completedOn) ? (
									<Button
										label={
											s.excused ? "Desfazer dispensa" : "Dispensar esta semana"
										}
										disabled={disabled}
										variant="secondary"
										onPress={() => act("excuse")}
									/>
								) : null}
								{view.entries.map(({ mutation: m, delta }) => (
									<View key={m.mutation_id} className="gap-1">
										<Text className="text-sm text-night-muted">
											{fmt("date" in m ? m.date : m.week_start)} ·{" "}
											{new Intl.DateTimeFormat("pt-BR", {
												timeZone: zone,
												hour: "2-digit",
												minute: "2-digit",
											}).format(m.created_at)}{" "}
											·{" "}
											{m.type === "weekly.excuse"
												? m.excused
													? "Dispensa"
													: "Dispensa desfeita"
												: (delta < 0 ? "−" : "+") + value(Math.abs(delta))}
											{pending.some(
												(p) => p.mutation.mutation_id === m.mutation_id
											)
												? " · Pendente"
												: ""}
										</Text>
										{editable &&
										"date" in m &&
										m.date === selected &&
										m.type !== "weekly.reverse" &&
										!view.entries.some(
											(e) =>
												e.mutation.type === "weekly.reverse" &&
												e.mutation.entry_id === m.mutation_id
										) ? (
											<Button
												label="Estornar lançamento"
												variant="ghost"
												disabled={disabled}
												onPress={() => act({ reverse: m.mutation_id })}
											/>
										) : null}
									</View>
								))}
								{r.description ? (
									<Text className="text-base text-night-foreground">
										{r.description}
									</Text>
								) : null}
								{selected <= today || (management && status === "scheduled") ? (
									<>
										<Button
											variant="outline"
											label="Editar rotina"
											disabled={disabled}
											onPress={() => setEditing(true)}
										/>
										{status === "active" ? (
											pause ? (
												<>
													<DatePicker
														label="Retomar em"
														value={pause}
														min={addDays(today, 1)}
														onChange={setPause}
													/>
													<Button
														label="Confirmar pausa"
														disabled={disabled}
														onPress={() => change(pause, "Pausar")}
													/>
												</>
											) : (
												<Button
													variant="ghost"
													label="Pausar"
													disabled={disabled}
													onPress={() => setPause(addDays(today, 1))}
												/>
											)
										) : null}
										{status === "paused" || status === "ended" ? (
											<Button
												variant="secondary"
												label="Retomar"
												disabled={disabled}
												onPress={() => change("resume", "Retomar")}
											/>
										) : null}
										{status === "active" || status === "paused" ? (
											<Button
												variant="careful"
												label="Encerrar rotina"
												disabled={disabled}
												onPress={() => change("end", "Encerrar rotina")}
											/>
										) : null}
									</>
								) : null}
							</>
						)}
					</ScrollView>
					{feedback}
				</BottomSheet>
			) : null}
		</>
	);
}
