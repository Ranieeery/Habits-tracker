import { describe, expect, it } from "vitest";
import { descriptionSummary, firstIssue, formLabels } from "./form-display.ts";

describe("habit form display", () => {
	it("keeps the first habit shortcut while identifying tasks and reuse", () => {
		expect(formLabels("routine", false, true).action).toBe(
			"Criar primeiro hábito"
		);
		expect(formLabels("routine", false, false).action).toBe("Criar hábito");
		expect(formLabels("task", false, true)).toEqual({
			title: "Nova tarefa",
			action: "Criar tarefa",
		});
		expect(formLabels("search", false, false)).toEqual(
			formLabels("task", false, false)
		);
		expect(formLabels("task", true, false)).toEqual({
			title: "Editar tarefa",
			action: "Salvar",
		});
		expect(formLabels("routine", true, false).action).toBe("Salvar");
	});
	it("summarizes optional details without modifying the draft", () => {
		expect(descriptionSummary("   ")).toBe("Adicionar descrição");
		expect(descriptionSummary("  Comprar\n leite \n e pão ")).toBe(
			"Comprar leite e pão"
		);
		expect(descriptionSummary("🍇".repeat(101))).toBe("🍇".repeat(100) + "…");
	});
	it("reveals the earliest invalid field even when later sections are collapsed", () => {
		const errors = { weekdays: "dias", start: "início" };
		expect(firstIssue("nome", errors, "fim", "texto")?.field).toBe("name");
		expect(firstIssue(undefined, errors, "fim", "texto")).toEqual({
			field: "schedule",
			message: "dias",
		});
		expect(
			firstIssue(undefined, { start: "início" }, "fim", "texto")?.field
		).toBe("start");
		expect(firstIssue(undefined, {}, "fim", "texto")?.field).toBe("end");
		expect(firstIssue(undefined, {}, undefined, "texto")?.field).toBe(
			"description"
		);
		expect(firstIssue(undefined, {})).toBeUndefined();
	});
	it.each(["every", "monthDays", "date", "due", "day"])(
		"reveals schedule for %s",
		(field) => {
			expect(firstIssue(undefined, { [field]: "inválido" })).toEqual({
				field: "schedule",
				message: "inválido",
			});
		}
	);
});

it("shows a readable summary for Markdown descriptions", () => {
	expect(descriptionSummary("# Treino\n1. _Alongar_\n  - `3 min`")).toBe(
		"Treino 1. Alongar • 3 min"
	);
});
