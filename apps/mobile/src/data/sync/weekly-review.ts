import type { WeeklyGoal, WeeklyProgressMutation } from "@habits/contracts";
import {
	applyWeeklyProgress,
	goalValue,
	todayIn,
	weeklyProgress,
} from "@habits/core";
import type { LocalStore } from "../local/store.ts";
import type { WeeklyOutboxEntry } from "../local/weekly-outbox.ts";

export interface WeeklyReview extends WeeklyOutboxEntry {
	user: string;
	cursor: string | null;
	habitName: string;
	goal: WeeklyGoal | null;
	blocked: boolean;
	reason: string;
	confirmed: number | null;
	correction: Extract<
		WeeklyProgressMutation,
		{ expected_revision: number }
	> | null;
	warning: string;
}

export async function weeklyReviews(store: LocalStore, now: number) {
	const user = await store.getMeta("user_id");
	if (!user) return [];
	const rows = await store.readWeeklyOutbox(user);
	if (!rows.length) return [];
	const cursor = (await store.getWeeklyCursor(user))?.cursor ?? null;
	const settings = await store.getSettings();
	const supported = (await store.getMeta("weekly_version")) === "1";
	const blocked = new Set<string>();
	const cache = new Map<
		string,
		Awaited<ReturnType<LocalStore["readWeeklyRange"]>>
	>();
	const views: WeeklyReview[] = [];
	for (const row of rows) {
		const m = row.mutation;
		const details = row.error?.details;
		const reason =
			details && typeof details === "object" && "reason" in details
				? String(details.reason)
				: (row.error?.code ?? "");
		const view: WeeklyReview = {
			...row,
			user,
			cursor,
			reason,
			blocked: blocked.has(m.habit_id),
			habitName:
				row.originalName ??
				(m.type === "weekly.create" ? m.name : "Rotina indisponível"),
			goal: row.originalGoal,
			confirmed: null,
			correction: null,
			warning: "",
		};
		views.push(view);
		if (row.state !== "failed") continue;
		blocked.add(m.habit_id);
		if (!settings || !cursor || !("week_start" in m)) continue;
		const key = m.habit_id + "/" + m.week_start;
		if (!cache.has(key))
			cache.set(
				key,
				await store.readWeeklyRange(
					user,
					m.week_start,
					m.week_start,
					m.habit_id
				)
			);
		const data = cache.get(key);
		const habit = data?.routines[0];
		if (!habit || !data) continue;
		view.habitName = habit.name;
		const context = {
			habit,
			history: habit.history,
			today: todayIn(settings.timezone, now),
		};
		const progress = weeklyProgress(context, m.week_start, data.entries);
		if (!progress || progress.version.id !== m.goal_version_id) continue;
		view.goal = progress.version.goal;
		view.confirmed =
			m.type === "weekly.excuse"
				? progress.summary.total
				: (progress.summary.days.find((day) => day.date === m.date)?.total ??
					null);
		if (!supported || view.blocked || view.confirmed === null) continue;
		const candidate =
			m.type === "weekly.correct" && reason === "stale_total"
				? {
						...m,
						expected_total: view.confirmed,
						expected_revision: progress.revision,
					}
				: (m.type === "weekly.mark" && reason === "stale_day") ||
					  (m.type === "weekly.excuse" && reason === "stale_week")
					? { ...m, expected_revision: progress.revision }
					: null;
		if (!candidate) continue;
		const preview = applyWeeklyProgress(context, data.entries, candidate);
		if (preview.status === "accepted") {
			view.correction = candidate;
			view.warning = preview.review
				.map(
					(prompt) =>
						({
							zero_day: "O saldo do dia será zerado.",
							reopen: "A meta semanal voltará a ficar pendente.",
							closed_result:
								"O resultado de uma semana encerrada será alterado.",
							extra_session: "",
							excuse:
								"Os registros serão mantidos e a semana ficará fora da taxa.",
						})[prompt]
				)
				.join(" ");
		}
	}
	return (await store.getMeta("user_id")) === user ? views : [];
}

export async function resolveWeeklyReview(
	store: LocalStore,
	view: WeeklyReview,
	confirm: boolean,
	newId: () => string,
	now: number
) {
	const id = view.mutation.mutation_id;
	if (!confirm) return store.resolveWeekly(view.user, id);
	if (!view.correction || !view.cursor)
		throw new Error("Invalid weekly correction");
	const fresh = (await weeklyReviews(store, now)).find(
		(item) => item.mutation.mutation_id === id
	);
	if (
		!fresh?.correction ||
		fresh.user !== view.user ||
		fresh.cursor !== view.cursor ||
		fresh.warning !== view.warning ||
		fresh.confirmed !== view.confirmed
	)
		throw new Error("Weekly review changed");
	await store.resolveWeekly(
		view.user,
		id,
		{ ...fresh.correction, created_at: now, mutation_id: newId() },
		view.cursor
	);
}

export function weeklyValue(value: number, goal: WeeklyGoal | null) {
	if (goal?.type === "days") return value + (value === 1 ? " dia" : " dias");
	if (goal?.type === "sessions")
		return value + (value === 1 ? " sessão" : " sessões");
	return goalValue(value, goal);
}

export function weeklyAction(view: WeeklyReview) {
	const m = view.mutation;
	switch (m.type) {
		case "weekly.create":
			return "Criar rotina semanal";
		case "weekly.update":
			return "Editar rotina semanal";
		case "weekly.set":
			return (
				"Definir meta de " + weeklyValue(m.version.goal.target, m.version.goal)
			);
		case "weekly.add":
			return "Adicionar " + weeklyValue(m.amount, view.goal);
		case "weekly.mark":
			return m.marked ? "Marcar dia" : "Desmarcar dia";
		case "weekly.correct":
			return "Corrigir saldo do dia para " + weeklyValue(m.total, view.goal);
		case "weekly.reverse":
			return "Estornar lançamento";
		case "weekly.excuse":
			return m.excused ? "Dispensar semana" : "Desfazer dispensa da semana";
	}
}

export function weeklyStatus(view: WeeklyReview) {
	if (view.blocked)
		return "Aguarda a resolução de outra alteração desta rotina.";
	if (view.state === "pending") return "Aguardando envio";
	if (view.state === "applied")
		return "Enviada · aguardando atualização dos dados";
	switch (view.reason) {
		case "stale_total":
			return "O saldo mudou desde a sua correção.";
		case "stale_week":
			return "A semana mudou em outro aparelho.";
		case "stale_day":
			return "A marcação do dia mudou em outro aparelho.";
		case "excused":
			return "A semana foi dispensada.";
		case "date_out_of_range":
			return "A data está fora do período de edição.";
		case "already_reversed":
			return "Este lançamento já foi estornado.";
		case "already_met":
			return "A meta já foi atingida.";
		case "unavailable":
		case "not_found":
			return "A rotina está indisponível nessa data.";
		case "stale_routine":
		case "invalid_goal":
		case "stale_goal":
			return "A rotina ou a meta mudou em outro aparelho.";
		default:
			return "A alteração não foi aceita. Revise a rotina antes de registrar novamente.";
	}
}
