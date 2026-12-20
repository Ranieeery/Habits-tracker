import { formatFullDate } from "../../lib/format.ts";

/** The visual dash and chevron alone do not explain an empty or future day. */
export function reviewDayLabel(date: string, today: string, score: string) {
	const result =
		date > today
			? "Dia futuro"
			: date === today
				? "Hoje, fora do balanço"
				: score === "—"
					? "Sem previsão"
					: score.replace("/", " de ");
	return formatFullDate(date) + ". " + result;
}
