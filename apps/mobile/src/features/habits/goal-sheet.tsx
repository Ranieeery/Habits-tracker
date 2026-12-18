import {
	getDayEditState,
	goalValue,
	goalProgress,
	goalVersionAt,
	todayIn,
} from "@habits/core";
import { useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { useGoalProgress } from "@/data/hooks.ts";
import { useGoalClock } from "@/data/sync/goal-hooks.ts";
import { useUserTimeZone, useToday } from "@/data/today.ts";
import { Button } from "@/ui/button.tsx";
import { TextField, FieldError } from "@/ui/text-field.tsx";
import { BottomSheet } from "@/ui/bottom-sheet.tsx";
import { ConfirmDialog } from "@/ui/confirm-dialog.tsx";
import {
	displayDate,
	goalInput,
	goalPreview,
	signedValue,
} from "./goal-model.ts";
import type { Action, GoalTarget } from "./goal-controls.tsx";

export function GoalSheet({
	selection,
	busy,
	close,
	error,
	submit,
}: {
	selection: GoalTarget & { opened: string };
	busy: boolean;
	close: () => void;
	error: string;
	submit: (target: GoalTarget, action: Action) => void;
}) {
	const {
		habit,
		date,
		opened,
		summary: { goal, origin, user, version, progress: initial },
	} = selection;
	const query = useGoalProgress(habit.id);
	const data = query.data;
	const zone = useUserTimeZone(),
		now = useGoalClock(),
		today = useToday();
	const stamp = new Intl.DateTimeFormat("pt-BR", {
		timeZone: zone,
		dateStyle: "short",
		timeStyle: "short",
	});
	const [correct, setCorrect] = useState(false);
	const [hours, setHours] = useState("");
	const [input, setInput] = useState("");
	const [unlocked, setUnlocked] = useState<string | null>(null);
	const [confirm, setConfirm] = useState<{
		body: string;
		action: Action;
	} | null>(null);
	const [limit, setLimit] = useState(20);
	const entries =
		data?.entries.filter((e) => e.mutation.origin_date === origin) ?? [];
	const progress = goalProgress(goal, entries);
	const balance = goalProgress(
		goal,
		entries.filter((e) => e.mutation.date <= date)
	);
	const valid =
		data &&
		data.user === user &&
		goalVersionAt(data.history, origin)?.id === version;
	const pending = data?.pending ?? [];
	const failed = pending.some((e) => e.state === "failed");
	const enabled = valid && data.supported && !failed && !busy;
	const amount = goalInput(goal, hours, input);
	const preview = goalPreview(goal, entries, date, amount, correct);
	const remaining = balance?.remaining ?? 0;
	const missing = goalPreview(goal, entries, date, remaining, false);
	const reversed = new Set(
		entries.flatMap(({ mutation: m }) =>
			m.type === "progress.reverse" ? [m.entry_id] : []
		)
	);
	function ask(action: Action, warning?: string | null) {
		const day = action.type === "progress.reverse" ? action.date : date;
		const changed = opened !== todayIn(zone, now());
		const conflict =
			action.type === "progress.correct" &&
			initial.revision !== progress?.revision;
		const body = [
			changed
				? "O dia mudou. O registro será feito em " + displayDate(day) + "."
				: null,
			conflict && action.type === "progress.correct"
				? "O saldo foi atualizado para " +
					goalValue(action.expected_total, goal) +
					". Corrigir para " +
					goalValue(action.total, goal) +
					"?"
				: null,
			warning,
		]
			.filter(Boolean)
			.join(" ");
		if (body) setConfirm({ body, action });
		else submit(selection, action);
	}
	function dismiss() {
		if (confirm) setConfirm(null);
		else if (!busy) close();
	}
	return (
		<BottomSheet
			visible
			title={habit.name}
			onClose={dismiss}
			overlay={
				confirm ? (
					<ConfirmDialog
						inline
						visible
						title="Confirmar alteração?"
						body={confirm.body}
						cancelLabel="Voltar"
						confirmLabel="Confirmar"
						onCancel={() => setConfirm(null)}
						onConfirm={() => {
							setConfirm(null);
							submit(selection, confirm.action);
						}}
					/>
				) : null
			}
		>
			<ScrollView
				keyboardShouldPersistTaps="handled"
				contentContainerClassName="gap-4 pb-6"
			>
				{!data ? (
					<Text className="text-base text-night-muted">
						{query.isError
							? "Não foi possível carregar os valores."
							: "Carregando…"}
					</Text>
				) : !valid || !progress || !balance ? (
					<Text className="text-base text-night-warning">
						A meta mudou. Feche e abra novamente.
					</Text>
				) : (
					<>
						<View className="gap-1">
							<Text className="text-base font-semibold text-night-foreground">
								Ocorrência de {displayDate(origin)}
							</Text>
							<Text className="text-base text-night-foreground">
								{goalValue(progress.total, goal)} de{" "}
								{goalValue(goal.target, goal)} ·{" "}
								{progress.remaining
									? "Faltam " + goalValue(progress.remaining, goal)
									: "Concluída em " + displayDate(progress.completedOn!)}
							</Text>
							{!data.supported || failed ? (
								<Text className="text-base text-night-warning">
									{failed
										? "Alteração rejeitada. Confira em Sincronização."
										: "Sincronize com uma versão compatível antes de registrar."}
								</Text>
							) : null}
						</View>
						{selection.editable && data.supported && !failed ? (
							<View className="gap-3">
								<Text className="text-sm text-night-muted">
									Registro em {displayDate(date)} · Saldo até a data{" "}
									{goalValue(balance.total, goal)}
								</Text>
								<View className="flex-row flex-wrap gap-2">
									{[false, true].map((mode) => (
										<Button
											key={String(mode)}
											label={mode ? "Corrigir total" : "Adicionar"}
											variant={mode === correct ? "outline" : "ghost"}
											icon={mode === correct ? "check" : undefined}
											onPress={() => {
												setCorrect(mode);
												setHours("");
												setInput("");
											}}
										/>
									))}
								</View>
								{goal.type === "duration" ? (
									<TextField
										label="Horas (opcional)"
										value={hours}
										keyboardType="number-pad"
										onChangeText={setHours}
									/>
								) : null}
								<TextField
									label={
										(correct ? "Novo total" : "Adicionar") +
										" (" +
										(goal.type === "duration" ? "minutos" : goal.unit) +
										")"
									}
									keyboardType={
										goal.type === "duration" ? "number-pad" : "decimal-pad"
									}
									value={input}
									onChangeText={setInput}
									error={
										(hours || input) && !preview
											? amount === null
												? goal.type === "duration"
													? "Use minutos inteiros, de 0 a 59 ao informar horas."
													: "Use vírgula e até três casas decimais."
												: "Informe um valor que altere o saldo dentro dos limites."
											: undefined
									}
								/>
								{preview ? (
									<Text className="text-base text-night-foreground">
										Ajuste {signedValue(preview.delta, goal)} · Novo total em{" "}
										{displayDate(date)} · {goalValue(preview.dayTotal, goal)}
										{preview.after.total !== preview.dayTotal
											? " · Com registros posteriores " +
												goalValue(preview.after.total, goal)
											: ""}
									</Text>
								) : null}
								<Button
									label={correct ? "Salvar correção" : "Registrar"}
									pending={busy}
									disabled={!preview}
									onPress={() =>
										preview && ask(preview.action, preview.warning)
									}
								/>
								{!correct && missing && balance.remaining > 0 ? (
									<Button
										variant="secondary"
										label={
											"Adicionar o que falta · " + goalValue(remaining, goal)
										}
										disabled={busy}
										onPress={() => ask(missing.action, missing.warning)}
									/>
								) : null}
							</View>
						) : null}
						<FieldError>{error}</FieldError>
						<Text
							accessibilityRole="header"
							className="text-lg font-semibold text-night-foreground"
						>
							Histórico de valores
						</Text>
						{!entries.length ? (
							<Text className="text-sm text-night-muted">
								Nenhum lançamento nesta ocorrência.
							</Text>
						) : null}
						{entries
							.slice(-limit)
							.reverse()
							.map(({ mutation: m, delta }) => {
								const state = getDayEditState(m.date, today);
								const canUndo =
									m.type !== "progress.reverse" &&
									!reversed.has(m.mutation_id) &&
									data.supported &&
									!failed;
								const editable =
									state === "today" ||
									(state === "past_editable" &&
										(unlocked === m.date ||
											(selection.editable && date === m.date)));
								const queued = pending.find(
									(e) => e.mutation.mutation_id === m.mutation_id
								);
								return (
									<View
										key={m.mutation_id}
										className="gap-1 border-t border-night-border pt-3"
									>
										<Text className="text-base text-night-foreground">
											{m.type === "progress.add"
												? "Adição"
												: m.type === "progress.correct"
													? "Correção para " + goalValue(m.total, goal)
													: "Estorno"}{" "}
											· {signedValue(delta, goal)}
											{reversed.has(m.mutation_id) ? " · Estornado" : ""}
										</Text>
										<Text className="text-sm text-night-muted">
											Em {displayDate(m.date)} · Registrado em{" "}
											{stamp.format(m.created_at)}
										</Text>
										{queued ? (
											<Text className="text-sm text-night-muted">
												Aguardando sincronização
											</Text>
										) : null}
										{canUndo && editable ? (
											<Button
												variant="ghost"
												label="Estornar"
												accessibilityHint={
													signedValue(delta, goal) +
													" · " +
													stamp.format(m.created_at)
												}
												disabled={!enabled}
												onPress={() =>
													ask(
														{
															type: "progress.reverse",
															entry_id: m.mutation_id,
															date: m.date,
														},
														"Estornar " +
															signedValue(delta, goal) +
															" de " +
															displayDate(m.date) +
															"? O saldo e a conclusão serão recalculados."
													)
												}
											/>
										) : canUndo && state === "past_editable" ? (
											<Button
												label="Editar este dia"
												variant="ghost"
												onPress={() => setUnlocked(m.date)}
											/>
										) : null}
									</View>
								);
							})}
						{entries.length > limit ? (
							<Button
								variant="secondary"
								label="Ver mais lançamentos"
								onPress={() => setLimit(limit + 20)}
							/>
						) : null}
					</>
				)}
			</ScrollView>
		</BottomSheet>
	);
}
