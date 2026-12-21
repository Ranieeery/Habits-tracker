import {
	type ExportData,
	type ExportSelection,
	type ExportCsvSelection,
} from "@habits/contracts";
import { addDays, isCalendarDate } from "./dates.ts";
import { exportFile } from "./export-file.ts";

export const EXPORT_TABLES = [
	{ value: "daily", label: "Ocorrências diárias" },
	{ value: "weekly", label: "Metas semanais" },
	{ value: "entries", label: "Lançamentos" },
] as const;
export const EXPORT_PERIODS = [
	{ value: "30", label: "Últimos 30 dias" },
	{ value: "90", label: "Últimos 90 dias" },
	{ value: "all", label: "Todo o histórico" },
	{ value: "custom", label: "Personalizado" },
] as const;
export const EXPORT_WARNING =
	"Este arquivo pode conter informações pessoais. Salve em um local seguro.";
export type ExportForm = {
	format: ExportSelection["format"];
	table: ExportCsvSelection["table"];
	period: (typeof EXPORT_PERIODS)[number]["value"];
	from: string;
	to: string;
};

export function initialExportForm(today: string): ExportForm {
	return {
		format: "csv",
		table: "daily",
		period: "30",
		from: addDays(today, -29),
		to: today,
	};
}

export function exportSelection(
	form: ExportForm,
	today: string
): ExportSelection | null {
	const { format, table, period } = form;
	if (format === "json") return { format };
	if (period === "all") return { format, table };
	const { from, to } =
		period === "custom"
			? form
			: { from: addDays(today, 1 - Number(period)), to: today };
	if (!isCalendarDate(from) || !isCalendarDate(to) || from > to || to > today)
		return null;
	return { format, table, from, to };
}

const displayDate = (date: string) => date.split("-").reverse().join("/");
export function exportCoverage(form: ExportForm, today: string) {
	const selection = exportSelection(form, today);
	if (!selection) {
		if (!isCalendarDate(form.from) || !isCalendarDate(form.to))
			return "Informe duas datas válidas.";
		if (form.from > form.to)
			return "A data inicial deve ser anterior ou igual à final.";
		return "A data final não pode passar de hoje.";
	}
	if (selection.format === "json")
		return "Todo o histórico da conta, incluindo agendamentos futuros.";
	const interval = selection.from
		? "De " + displayDate(selection.from) + " a " + displayDate(selection.to!)
		: "Todo o histórico até " + displayDate(today);
	return (
		interval +
		(selection.table === "weekly"
			? ". Inclui as semanas cujo sábado está no período."
			: ".") +
		" O CSV troca quebras de linha por espaços e pode incluir um apóstrofo para evitar fórmulas. O JSON preserva os textos originais."
	);
}

export function exportErrorMessage(error: unknown) {
	const field = (key: string) =>
		error && typeof error === "object" ? Reflect.get(error, key) : undefined;
	const status = field("status");
	const code = field("code");
	if (status === 401 || field("kind") === "unauthorized")
		return "Sua sessão expirou. Entre novamente.";
	if (status === 409 || code === "conflict")
		return "Os dados mudaram. Gere o arquivo novamente.";
	if (status === 404 || status === 405 || code === "unsupported")
		return "Exportação indisponível nesta versão da API.";
	if (status === 429)
		return "Muitas tentativas. Aguarde um pouco e tente novamente.";
	if (error instanceof TypeError || field("kind") === "offline")
		return "Sem conexão com o servidor. Verifique sua internet e tente novamente.";
	return "Não foi possível gerar o arquivo. Tente novamente.";
}

export function exportSize(bytes: number) {
	const scale = bytes >= 1048576 ? 1048576 : bytes >= 1024 ? 1024 : 1;
	if (scale === 1) return bytes + " B";
	return (
		(bytes / scale).toFixed(1).replace(".", ",") +
		(scale === 1024 ? " KiB" : " MiB")
	);
}

export interface PreparedExport {
	name: string;
	mime: "application/json" | "text/csv";
	bytes: number;
	records: number;
	chunks: string[];
}
const names = {
	daily: "ocorrencias",
	weekly: "metas-semanais",
	entries: "lancamentos",
};

// Count UTF-8 bytes on Hermes and browsers without allocating another copy.
// for...of yields full Unicode code points, including emoji.
function utf8Size(value: string) {
	let bytes = 0;
	for (const ch of value) {
		const code = ch.codePointAt(0)!;
		bytes += code < 128 ? 1 : code < 2048 ? 2 : code < 65536 ? 3 : 4;
	}
	return bytes;
}

/** Cooperative generation. The UI owns scheduling, cancellation and the destination. */
export async function prepareExportFile(
	data: ExportData,
	options: {
		signal: { readonly aborted: boolean };
		onProgress: (records: number) => void;
		yieldControl: () => Promise<void>;
	}
): Promise<PreparedExport> {
	const { selection, today } = data;
	const chunks: string[] = [];
	let buffer = "",
		bytes = 0,
		records = 0,
		steps = 0;
	function check() {
		if (options.signal.aborted) throw new Error("Export cancelled");
	}
	check();
	options.onProgress(0);
	await options.yieldControl();
	check();
	for (const part of exportFile(data, () => records++)) {
		check();
		bytes += utf8Size(part);
		buffer += part;
		if (buffer.length >= 32768) {
			chunks.push(buffer);
			buffer = "";
		}
		if (++steps % 128 === 0) {
			options.onProgress(records);
			await options.yieldControl();
			check();
		}
	}
	if (buffer) chunks.push(buffer);
	options.onProgress(records);
	check();
	const csv = selection.format === "csv";
	return {
		name:
			"habits-" +
			(csv ? names[selection.table] + "-" : "") +
			today +
			(csv ? ".csv" : ".json"),
		mime: csv ? "text/csv" : "application/json",
		records,
		bytes,
		chunks,
	};
}
