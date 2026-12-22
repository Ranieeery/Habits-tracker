import { expect, it, vi } from "vitest";
import { cardMenu, cardStatus } from "./card-model.ts";

it("keeps evolution separate from management actions for active and weekly cards", () => {
	const evolution = vi.fn(),
		map = vi.fn(),
		run = vi.fn();
	const menu = cardMenu({ evolution, map }, { label: "Gerenciar hábito", run });
	expect(menu.map((row) => row.label)).toEqual([
		"Gerenciar hábito",
		"Ver no mapa",
	]);
	menu[1]!.run();
	expect(map).toHaveBeenCalledOnce();
	expect(run).not.toHaveBeenCalled();
	expect(evolution).not.toHaveBeenCalled();
	expect(cardMenu({ map }, { label: "Editar rotina", run })[0]?.run).toBe(run);
});
it.each([true, false])(
	"exposes one archive direction with linked items (archived=%s)",
	(archived) => {
		const move = vi.fn(),
			open = vi.fn();
		const archive = { archived, move, pending: false, disabled: false };
		const menu = cardMenu({ archive, occurrences: { count: 3, open } });
		expect(menu.map((item) => item.label)).toEqual([
			"Ocorrências vinculadas (3)",
			archived ? "Voltar ao Geral" : "Mover para Arquivados",
		]);
		menu[0]!.run();
		expect(open).toHaveBeenCalledOnce();
		expect(move).not.toHaveBeenCalled();
		menu[1]!.run();
		expect(move).toHaveBeenCalledOnce();
		expect(
			cardMenu({ archive: { ...archive, disabled: true } })[0]?.disabled
		).toBe(true);
	}
);
it("separates a previous completion from cancellation and avoids duplicate period text", () => {
	const completedOn = "2026-10-13";
	expect(cardStatus({ status: "cancelled", completedOn }, false)).toBe(
		"Cancelada · Conclusão anterior em 13 de outubro de 2026"
	);
	expect(cardStatus({ status: "completed", completedOn }, false)).toBe(
		"Concluída em 13 de outubro de 2026"
	);
	expect(cardStatus({ status: "paused" }, true)).toBe("");
	expect(cardStatus({ status: "ended" }, true)).toBe("");
});
