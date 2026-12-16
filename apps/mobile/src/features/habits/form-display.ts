import { plainDescription, type DraftErrors } from "@habits/core";
export type InvalidTarget = {
	field: "name" | "description" | "schedule" | "start" | "end";
	message: string;
};

// Local and server validation follow the order of the visible form.
export function firstIssue(
	name: string | undefined,
	errors: DraftErrors,
	end?: string,
	description?: string
): InvalidTarget | undefined {
	const schedule =
		errors.weekdays ??
		errors.every ??
		errors.monthDays ??
		errors.date ??
		errors.day ??
		errors.due;
	if (name) return { field: "name", message: name };
	if (schedule) return { field: "schedule", message: schedule };
	if (errors.start) return { field: "start", message: errors.start };
	if (end) return { field: "end", message: end };
	if (description) return { field: "description", message: description };
}
export type FormMode = "routine" | "task" | "search";

export function formLabels(
	mode: FormMode,
	editing: boolean,
	firstHabit: boolean
) {
	const task = mode !== "routine";
	if (editing)
		return {
			title: task ? "Editar tarefa" : "Editar hábito",
			action: "Salvar",
		};
	if (task) return { title: "Nova tarefa", action: "Criar tarefa" };
	return firstHabit
		? { title: "Primeiro hábito", action: "Criar primeiro hábito" }
		: { title: "Novo hábito", action: "Criar hábito" };
}

export function descriptionSummary(text: string) {
	const clean = plainDescription(text).trim().replace(/\s+/g, " ");
	const chars = Array.from(clean);
	if (chars.length > 100) return chars.slice(0, 100).join("") + "…";
	return clean || "Adicionar descrição";
}
