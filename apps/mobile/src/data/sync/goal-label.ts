import type { QuantitativeGoal } from "@habits/contracts";
import type { GoalReview } from "./goal-review.ts";

export function goalValue(total: number, goal: QuantitativeGoal | null) {
	if (!goal) return "valor indisponível";
	if (goal.type === "duration") return total + " min";
	const fraction = String(total % 1000)
		.padStart(3, "0")
		.replace(/0+$/, "");
	return (
		Math.floor(total / 1000).toLocaleString("pt-BR") +
		(fraction ? "," + fraction : "") +
		" " +
		goal.unit
	);
}

export function goalAction(view: GoalReview) {
	const m = view.mutation;
	switch (m.type) {
		case "goal.set":
			return m.version.goal.type === "binary"
				? "Voltar à marcação simples"
				: "Definir meta de " + goalValue(m.version.goal.target, m.version.goal);
		case "progress.add":
			return "Adicionar " + goalValue(m.amount, view.goal);
		case "progress.correct":
			return "Corrigir total para " + goalValue(m.total, view.goal);
		case "progress.reverse":
			return "Estornar lançamento";
	}
}

export function goalStatus(view: GoalReview) {
	if (view.blocked)
		return "Aguarda a resolução de outra alteração desta rotina.";
	if (view.state === "pending") return "Aguardando envio";
	if (view.state === "applied")
		return "Enviada · aguardando atualização dos dados";
	switch (view.reason) {
		case "stale_total":
			return "O saldo mudou desde a sua correção.";
		case "not_found":
			return "Rotina indisponível nesta conta.";
		case "date_out_of_range":
			return "A data está fora do período de edição.";
		case "invalid_balance":
			return "Este ajuste deixaria o saldo fora dos limites.";
		case "already_reversed":
			return "Este lançamento já foi estornado.";
		case "invalid_goal":
		case "stale_goal":
			return "A meta mudou em outro aparelho.";
		default:
			return "A alteração não foi aceita. Confira a rotina antes de registrar novamente.";
	}
}
