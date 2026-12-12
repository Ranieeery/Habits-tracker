// How a mutation the server refused is shown in the failures list (pt-BR).
import type { ApiErrorBody, CalendarDate, Mutation } from "@habits/contracts";
import {
	BACKFILL_DAYS,
	isCalendarDate,
	isRescheduleProblem,
	rescheduleProblemText,
} from "@habits/core";
import { formatShortDate } from "@/lib/format.ts";
import type { OutboxEntry } from "../local/store.ts";
import { DEPENDENCY_FAILED_CODE } from "./engine.ts";

export type FailureResolution =
	| {
			kind: "apply_to_primary";
			primaryId: string;
			primaryName: string;
			date: CalendarDate;
			completed: boolean;
	  }
	| { kind: "discard_only" };

export interface FailureView {
	mutationId: string;
	/** What the change was: "Marcar “Ler” como feito em 09/10". */
	action: string;
	/** Why it was refused. */
	reason: string;
	/** Other failed entries that only failed because of this one. */
	dependents: string[];
	resolution?: FailureResolution;
}

const REASONS: Record<string, string> = {
	date_out_of_range: `Fora do período editável (até ${BACKFILL_DAYS} dias atrás).`,
	not_found: "O hábito não existe mais.",
	conflict: "Já existe outro registro com o mesmo identificador.",
	validation_error: "Os dados da alteração são inválidos.",
	[DEPENDENCY_FAILED_CODE]: "Depende de um hábito que não foi salvo.",
};

/**
 * Why the server refused a change. A date out of range names the earliest
 * date the server accepted (`from` for completions, `earliest` for new
 * habits), so the message stays right whatever window that API version
 * has (an older API may still accept fewer days than this app).
 */
export function failureReason(
	error: Pick<ApiErrorBody, "code" | "details"> | null | undefined
): string {
	const code = error?.code;
	// 2.16.0: a refused postponement says why in core's words.
	const reason = (error?.details as { reason?: unknown } | undefined)?.reason;
	if (typeof reason === "string" && isRescheduleProblem(reason)) {
		const latest = (error?.details as { latest?: unknown }).latest;
		return rescheduleProblemText(
			reason,
			undefined,
			typeof latest === "string" ? latest : undefined
		);
	}
	if (reason === "merged_source") {
		return "Esta tarefa foi unida a outra tarefa principal.";
	}
	if (reason === "merged_history") {
		return "Datas anteriores à união não podem ser alteradas enquanto ela estiver ativa.";
	}
	if (code === "date_out_of_range") {
		const earliest = earliestOf(error?.details);
		if (earliest) {
			return `Fora do período editável (a partir de ${formatShortDate(earliest)}).`;
		}
	}
	return (code && REASONS[code]) ?? "O servidor recusou a alteração.";
}

function earliestOf(details: unknown): string | null {
	if (typeof details !== "object" || details === null) return null;
	const { from, earliest } = details as { from?: unknown; earliest?: unknown };
	const value = from ?? earliest;
	return typeof value === "string" && isCalendarDate(value) ? value : null;
}

/** Names of every habit the failures may mention, failed creations included. */
export function habitNames(
	habits: readonly { id: string; name: string }[],
	entries: readonly OutboxEntry[]
): Map<string, string> {
	const names = new Map(habits.map((habit) => [habit.id, habit.name]));
	for (const { mutation } of entries) {
		if (
			(mutation.type === "habit.create" ||
				mutation.type === "lifecycle.create") &&
			!names.has(mutation.id)
		) {
			names.set(mutation.id, mutation.name);
		}
	}
	return names;
}

export function describeMutation(
	mutation: Mutation,
	names: ReadonlyMap<string, string>
): string {
	const nameOf = (id: string) => `“${names.get(id) ?? "hábito removido"}”`;
	switch (mutation.type) {
		case "lifecycle.create":
		case "habit.create":
			return `Criar o hábito “${mutation.name}”`;
		case "schedule.update":
		case "lifecycle.update":
		case "habit.update": {
			const { name, schedule, archived } = mutation.changes;
			const habit = nameOf(mutation.habit_id);
			if (mutation.type === "schedule.update")
				return `Alterar a repetição de ${habit}`;
			if (mutation.type === "lifecycle.update") {
				if (archived === true) return `Cancelar ${habit}`;
				if (archived === false) return `Reabrir ${habit}`;
				return `Alterar o período de ${habit}`;
			}
			if (name !== undefined) return `Renomear ${habit} para “${name}”`;
			if (archived === true) return `Arquivar ${habit}`;
			if (archived === false) return `Desarquivar ${habit}`;
			if (schedule !== undefined) return `Mudar os dias de ${habit}`;
			return `Editar ${habit}`;
		}
		case "habit.delete":
			return `Apagar ${nameOf(mutation.habit_id)}`;
		case "habit.restore":
			return `Restaurar ${nameOf(mutation.habit_id)}`;
		case "exception.set": {
			const { date, exception } = mutation.change;
			const label = !exception
				? "Desfazer exceção de"
				: exception.kind === "excused"
					? "Dispensar"
					: "Registrar falta de";
			return `${label} ${nameOf(mutation.habit_id)} em ${formatShortDate(date)}`;
		}
		case "completion.set":
			return `${mutation.completed ? "Marcar" : "Desmarcar"} ${nameOf(mutation.habit_id)} em ${formatShortDate(mutation.date)}`;
		case "reschedule.create":
			return `Adiar ${nameOf(mutation.habit_id)} de ${formatShortDate(mutation.from_date)} para ${formatShortDate(mutation.to_date)}`;
		case "reschedule.undo":
			return `Desfazer o adiamento de ${nameOf(mutation.habit_id)}`;
		default: {
			const unknown: never = mutation;
			return String(unknown);
		}
	}
}

function failureResolution(
	entry: OutboxEntry,
	names: ReadonlyMap<string, string>
): FailureResolution | undefined {
	const details = entry.lastError?.details as
		| {
				reason?: unknown;
				primary_id?: unknown;
				effective_date?: unknown;
		  }
		| undefined;
	if (details?.reason === "merged_history") {
		return { kind: "discard_only" };
	}
	if (details?.reason === "merged_source") {
		const { mutation } = entry;
		if (
			mutation.type === "completion.set" &&
			typeof details.primary_id === "string" &&
			typeof details.effective_date === "string" &&
			isCalendarDate(details.effective_date) &&
			mutation.date >= details.effective_date
		) {
			return {
				kind: "apply_to_primary",
				primaryId: details.primary_id,
				primaryName: names.get(details.primary_id) ?? "tarefa principal",
				date: mutation.date,
				completed: mutation.completed,
			};
		}
		return { kind: "discard_only" };
	}
	return undefined;
}

/** The failed entries, oldest first, each with what depends on it. */
export function describeFailures(
	entries: readonly OutboxEntry[],
	names: ReadonlyMap<string, string>
): FailureView[] {
	const failed = entries.filter((entry) => entry.state === "failed");
	return failed.map((entry) => {
		const resolution = failureResolution(entry, names);
		return {
			mutationId: entry.mutation.mutation_id,
			action: describeMutation(entry.mutation, names),
			reason: failureReason(entry.lastError),
			dependents: failed
				.filter((other) => {
					const details = other.lastError?.details as
						{ mutation_id?: string } | undefined;
					return (
						other.lastError?.code === DEPENDENCY_FAILED_CODE &&
						details?.mutation_id === entry.mutation.mutation_id
					);
				})
				.map((other) => other.mutation.mutation_id),
			...(resolution && { resolution }),
		};
	});
}
