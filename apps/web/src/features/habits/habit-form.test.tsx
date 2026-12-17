import { renderHabitForm } from "@/features/habits/render-habit-form.test-support.tsx";
import { fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { TIME_ZONE, TODAY } from "@/test/harness.tsx";
import { HabitForm, type HabitFormInitial } from "./habit-form.tsx";

// TODAY = 2026-10-09, a Friday.
function setup(initial?: HabitFormInitial) {
	const onSubmit = vi.fn();
	const user = userEvent.setup();
	renderHabitForm(
		<HabitForm
			initial={initial}
			today={TODAY}
			timeZone={TIME_ZONE}
			submitLabel={initial ? "Salvar" : "Criar"}
			onSubmit={onSubmit}
		/>
	);
	return { onSubmit, user };
}

const nameField = () => screen.getByLabelText("Nome");
const submit = () =>
	screen.getByRole("button", {
		name: /^(Criar|Criar tarefa|Salvar|Confirmar alteração|Confirmar correção)$/,
	});
const kind = (label: string) => screen.getByRole("radio", { name: label });
const dateButton = (label: string) =>
	screen.getByRole("button", { name: new RegExp(`^${label}`) });

/** Opens the calendar of a date field, moves `months` ahead and picks a day. */
async function pickDate(
	user: ReturnType<typeof userEvent.setup>,
	label: string,
	day: string,
	months = 0
) {
	await user.click(dateButton(label));
	for (let i = 0; i < months; i++) {
		await user.click(screen.getByRole("button", { name: "Próximo mês" }));
	}
	await user.click(screen.getByRole("button", { name: day }));
}

it("reopens a collapsed invalid description and focuses the editor on Ctrl+Enter", async () => {
	const { user, onSubmit } = setup();
	await user.type(nameField(), "Meditar");
	const toggle = screen.getByRole("button", { name: "Descrição (opcional)" });
	await user.click(toggle);
	fireEvent.change(screen.getByLabelText("Descrição (opcional)"), {
		target: { value: "x".repeat(5001) },
	});
	await user.click(toggle);
	expect(toggle).toHaveAttribute("aria-expanded", "false");
	await user.keyboard("{Control>}{Enter}{/Control}");
	expect(screen.getByLabelText("Descrição (opcional)")).toHaveFocus();
	expect(onSubmit).not.toHaveBeenCalled();
});
describe("HabitForm: weekdays (default)", () => {
	it("offers the seven weekdays from Sunday to Saturday, all selected", async () => {
		const { user } = setup();
		expect(screen.queryByRole("button", { pressed: true })).toBeNull();
		await user.click(screen.getByRole("button", { name: /Frequência/ }));
		expect(kind("Dias da semana")).toBeChecked();
		const days = screen.getAllByRole("button", { pressed: true });
		expect(days.map((day) => day.getAttribute("aria-label"))).toEqual([
			"domingo",
			"segunda-feira",
			"terça-feira",
			"quarta-feira",
			"quinta-feira",
			"sexta-feira",
			"sábado",
		]);
		expect(days.map((day) => day.textContent)).toEqual([
			"D",
			"S",
			"T",
			"Q",
			"Q",
			"S",
			"S",
		]);
	});

	it("submits the name, the chosen days sorted and the start", async () => {
		const { onSubmit, user } = setup();
		await user.click(screen.getByRole("button", { name: /Frequência/ }));
		await user.type(nameField(), "  Meditar ");
		for (const day of [
			"terça-feira",
			"quinta-feira",
			"sexta-feira",
			"sábado",
		]) {
			await user.click(screen.getByRole("button", { name: day }));
		}
		await user.click(submit());

		expect(onSubmit).toHaveBeenCalledWith({
			name: "Meditar",
			description: "",
			schedule: { type: "weekdays", days: [0, 1, 3] },
			start_date: TODAY,
		});
	});

	it("requires a name and at least one day", async () => {
		const { onSubmit, user } = setup();
		await user.click(screen.getByRole("button", { name: /Frequência/ }));
		for (const day of screen.getAllByRole("button", { pressed: true })) {
			await user.click(day);
		}
		await user.click(submit());

		expect(onSubmit).not.toHaveBeenCalled();
		expect(screen.getByText("Dê um nome ao hábito.")).toBeInTheDocument();
		expect(
			screen.getByText("Escolha pelo menos um dia da semana.")
		).toBeInTheDocument();
		expect(nameField()).toHaveAttribute("aria-invalid", "true");
		expect(nameField()).toHaveFocus();
	});

	it("prefills name and days when editing", () => {
		setup({
			name: "Correr",
			schedule: { type: "weekdays", days: [2, 4] },
			start_date: TODAY,
		});
		expect(nameField()).toHaveValue("Correr");
		const pressed = screen.getAllByRole("button", { pressed: true });
		expect(pressed.map((day) => day.getAttribute("aria-label"))).toEqual([
			"terça-feira",
			"quinta-feira",
		]);
	});
});

describe("HabitForm: other repetitions", () => {
	it("every N days, with a summary and the next date before saving", async () => {
		const { onSubmit, user } = setup();
		await user.click(screen.getByRole("button", { name: /Frequência/ }));
		await user.type(nameField(), "Trocar filtro");
		await user.click(kind("A cada N dias"));
		const every = screen.getByLabelText("A cada quantos dias?");
		await user.clear(every);
		await user.type(every, "8");
		await pickDate(user, "Começa em", "22/10/2026");
		// pt-BR order (day first), never the browser's locale.
		expect(dateButton("Começa em")).toHaveTextContent("22/10/2026");

		expect(
			screen.getByText("Repete a cada 8 dias, a partir de 22/10")
		).toBeInTheDocument();
		expect(screen.getByText("Próxima: qui, 22/10")).toBeInTheDocument();

		await user.click(submit());
		expect(onSubmit).toHaveBeenCalledWith({
			name: "Trocar filtro",
			description: "",
			schedule: { type: "interval", every: 8, anchor_date: "2026-10-22" },
			start_date: "2026-10-22",
		});
	});

	it("days of the month", async () => {
		const { onSubmit, user } = setup();
		await user.click(screen.getByRole("button", { name: /Frequência/ }));
		await user.type(nameField(), "Pagar condomínio");
		await user.click(kind("Dias do mês"));
		// Today (9th) is preselected; pick the 20th instead.
		await user.click(screen.getByRole("button", { name: "Dia 9" }));
		await user.click(screen.getByRole("button", { name: "Dia 20" }));
		expect(screen.getByText("Repete todo dia 20")).toBeInTheDocument();

		await user.click(submit());
		expect(onSubmit).toHaveBeenCalledWith({
			name: "Pagar condomínio",
			description: "",
			schedule: { type: "monthly_days", days: [20] },
			start_date: TODAY,
		});
	});

	it("a single date: past days cannot be picked", async () => {
		const { onSubmit, user } = setup();
		await user.click(screen.getByRole("button", { name: /Frequência/ }));
		await user.type(nameField(), "Consulta no dermatologista");
		kind("Rotina").focus();
		await user.keyboard("{ArrowRight}");
		expect(kind("Tarefa")).toBeChecked();
		expect(kind("Em uma data")).toBeChecked();
		expect(
			screen.queryByRole("button", { name: /^Começa em/ })
		).not.toBeInTheDocument();
		expect(dateButton("Em qual data?")).toHaveTextContent("09/10/2026");

		await user.click(dateButton("Em qual data?"));
		expect(screen.getByRole("button", { name: "01/10/2026" })).toBeDisabled();
		expect(screen.getByRole("button", { name: "Mês anterior" })).toBeDisabled();
		await user.click(screen.getByRole("button", { name: "Próximo mês" }));
		expect(screen.getByText("novembro de 2026")).toBeInTheDocument();
		await user.click(screen.getByRole("button", { name: "20/11/2026" }));
		expect(dateButton("Em qual data?")).toHaveTextContent("20/11/2026");
		expect(
			screen.queryByRole("button", { name: "Hoje" })
		).not.toBeInTheDocument();
		await user.click(dateButton("Em qual data?"));
		await user.click(screen.getByRole("button", { name: "Hoje" }));
		expect(
			screen.queryByRole("button", { name: "Hoje" })
		).not.toBeInTheDocument();
		expect(dateButton("Em qual data?")).toHaveTextContent("09/10/2026");
		expect(onSubmit).not.toHaveBeenCalled();
		await pickDate(user, "Em qual data", "20/11/2026", 1);

		await user.click(submit());
		expect(onSubmit).toHaveBeenCalledWith({
			name: "Consulta no dermatologista",
			description: "",
			schedule: { type: "once", date: "2026-11-20" },
			start_date: "2026-11-20",
		});
	});

	it("every year, explaining February 29", async () => {
		const { onSubmit, user } = setup();
		await user.click(screen.getByRole("button", { name: /Frequência/ }));
		await user.type(nameField(), "Aniversário");
		await user.click(kind("Todo ano"));
		await user.selectOptions(screen.getByLabelText("Dia"), "29");
		await user.selectOptions(screen.getByLabelText("Mês"), "fevereiro");
		expect(
			screen.getByText("Em anos não bissextos, vale 28/02.")
		).toBeInTheDocument();

		await user.click(submit());
		expect(onSubmit).toHaveBeenCalledWith({
			name: "Aniversário",
			description: "",
			schedule: { type: "yearly", month: 2, day: 29 },
			start_date: TODAY,
		});
	});
});

describe("HabitForm: editing", () => {
	it("asks before changing the repetition of a habit that already started", async () => {
		const { onSubmit, user } = setup({
			name: "Correr",
			schedule: { type: "weekdays", days: [2, 4] },
			start_date: "2026-09-01",
		});
		await user.click(screen.getByRole("button", { name: "sábado" }));
		await user.click(submit());

		expect(onSubmit).not.toHaveBeenCalled();
		expect(screen.getByRole("alert")).toHaveTextContent(
			"A nova repetição valerá a partir de hoje."
		);
		await user.click(
			screen.getByRole("button", { name: "Confirmar alteração" })
		);
		expect(onSubmit).toHaveBeenCalledWith(
			expect.objectContaining({
				schedule: { type: "weekdays", days: [2, 4, 6] },
				schedule_edit: {
					effective_from: TODAY,
					expected_history: [],
					expected_schedule: { type: "weekdays", days: [2, 4] },
				},
			})
		);
	});

	it("previews a correction before applying the schedule to the whole history", async () => {
		const { onSubmit, user } = setup({
			name: "Correr",
			schedule: { type: "weekdays", days: [2, 4] },
			start_date: "2026-09-01",
		});
		await user.click(screen.getByRole("button", { name: "sábado" }));
		expect(kind("A partir de hoje")).toBeChecked();
		await user.click(kind("Corrigir desde o início"));
		expect(screen.getByText(/Desde 01\/09\/2026/)).toHaveTextContent("05/09");
		await user.click(submit());
		expect(onSubmit).not.toHaveBeenCalled();
		await user.click(screen.getByRole("button", { name: "Cancelar" }));
		expect(onSubmit).not.toHaveBeenCalled();
		await user.click(submit());
		await user.click(
			screen.getByRole("button", { name: "Confirmar correção" })
		);
		expect(onSubmit).toHaveBeenCalledWith(
			expect.objectContaining({
				schedule_edit: expect.objectContaining({
					effective_from: "2026-09-01",
				}),
			})
		);
	});
	it("clears the retroactive choice if the repetition changes again", async () => {
		const { user } = setup({
			name: "Correr",
			schedule: { type: "weekdays", days: [2, 4] },
			start_date: "2026-09-01",
		});
		await user.click(screen.getByRole("button", { name: "sábado" }));
		await user.click(kind("Corrigir desde o início"));
		await user.click(submit());
		await user.click(screen.getByRole("button", { name: "domingo" }));
		expect(kind("A partir de hoje")).toBeChecked();
		expect(screen.queryByRole("alert")).toBeNull();
	});
	it("confirms a same-day change without offering a historical correction", async () => {
		const { user, onSubmit } = setup({
			name: "Correr",
			schedule: { type: "weekdays", days: [2, 4] },
			start_date: TODAY,
		});
		await user.click(screen.getByRole("button", { name: "sábado" }));
		await user.click(submit());
		expect(
			screen.queryByRole("radio", { name: "Corrigir desde o início" })
		).toBeNull();
		expect(onSubmit).not.toHaveBeenCalled();
		await user.click(
			screen.getByRole("button", { name: "Confirmar alteração" })
		);
		expect(onSubmit.mock.calls[0]?.[0].schedule_edit.effective_from).toBe(
			TODAY
		);
	});
	it("does not ask when only the name changes", async () => {
		const { onSubmit, user } = setup({
			name: "Correr",
			schedule: { type: "weekdays", days: [2, 4] },
			start_date: "2026-09-01",
		});
		await user.type(nameField(), " 5 km");
		await user.click(submit());
		expect(onSubmit.mock.calls[0]?.[0]).not.toHaveProperty("schedule");
		expect(onSubmit.mock.calls[0]?.[0]).not.toHaveProperty("schedule_edit");
		expect(onSubmit).toHaveBeenCalledWith(
			expect.objectContaining({ name: "Correr 5 km" })
		);
	});

	it("only renames a habit whose repetition this version does not know", async () => {
		const { onSubmit, user } = setup({
			name: "Lua cheia",
			schedule: { type: "lunar" },
			start_date: "2026-09-01",
		});
		expect(
			screen.getByText(/Repetição não suportada nesta versão/)
		).toBeInTheDocument();
		expect(screen.queryByRole("radio")).not.toBeInTheDocument();
		await user.click(submit());
		expect(onSubmit).toHaveBeenCalledWith({
			name: "Lua cheia",
			description: "",
			start_date: "2026-09-01",
		});
	});
});

it.each([false, true])(
	"Ctrl+Enter submits the validated form (edit=%s)",
	async (editing) => {
		const { user, onSubmit } = setup(
			editing
				? {
						name: "Ler",
						schedule: { type: "weekdays", days: [2, 4] },
						start_date: TODAY,
					}
				: undefined
		);
		await user.clear(nameField());
		await user.keyboard("{Control>}{Enter}{/Control}");
		expect(onSubmit).not.toHaveBeenCalled();
		await user.type(nameField(), "Estudar");
		await user.keyboard("{Control>}{Enter}{/Control}");
		expect(onSubmit).toHaveBeenCalledTimes(1);
	}
);

it("preserves modes and validates the first goal field before submitting a routine", async () => {
	const { user, onSubmit } = setup();
	await user.type(nameField(), "Correr");
	const mode = await screen.findByLabelText("Acompanhamento");
	await user.selectOptions(mode, "quantity");
	await user.click(submit());
	expect(screen.getByLabelText("Meta")).toHaveFocus();
	expect(onSubmit).not.toHaveBeenCalled();
	await user.type(screen.getByLabelText("Meta"), "0,5");
	await user.click(screen.getByRole("button", { name: "km" }));
	expect(screen.getByLabelText("Incremento por toque")).toHaveValue("0,5");
	await user.selectOptions(mode, "duration");
	await user.type(screen.getByLabelText("Horas"), "1");
	await user.type(screen.getByLabelText("Minutos"), "30");
	expect(screen.getByText(/90 min por ocorrência/)).toBeVisible();
	await user.selectOptions(mode, "quantity");
	expect(screen.getByLabelText("Unidade")).toHaveValue("km");
	expect(screen.getByLabelText("Meta")).toHaveValue("0,5");
	await user.click(submit());
	expect(onSubmit).toHaveBeenCalledWith(
		expect.objectContaining({ saveGoal: expect.any(Function) })
	);
});
