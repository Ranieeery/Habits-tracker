import {
	EXPORT_PERIODS,
	EXPORT_TABLES,
	EXPORT_WARNING,
	exportCoverage,
	exportSelection,
	exportSize,
	formatDayMonthYear,
} from "@habits/core";
import { useState } from "react";
import { Text, View } from "react-native";
import { Button } from "@/ui/button.tsx";
import { Choice } from "@/ui/choice.tsx";
import { DatePicker } from "@/ui/date-picker.tsx";
import { FocusPressable } from "@/ui/focus-pressable.tsx";
import { FieldError } from "@/ui/text-field.tsx";
import { useAccountExport } from "./use-account-export.ts";

const formats = [
	{ value: "csv", label: "CSV para planilhas" },
	{ value: "json", label: "JSON com histórico completo" },
] as const;

function Options<T extends string>({
	label,
	options,
	value,
	select,
	disabled,
}: {
	label: string;
	options: readonly { value: T; label: string }[];
	value: T;
	select: (choice: T) => void;
	disabled: boolean;
}) {
	return (
		<View className="gap-2">
			<Text className="text-sm font-semibold text-night-foreground">
				{label}
			</Text>
			<View
				accessibilityRole="radiogroup"
				accessibilityLabel={label}
				className="flex-row flex-wrap gap-2"
			>
				{options.map((option) => (
					<Choice
						key={option.value}
						className="max-w-full py-2"
						label={option.value === value ? "✓ " + option.label : option.label}
						accessibilityLabel={option.label}
						role="radio"
						selected={option.value === value}
						disabled={disabled}
						onPress={() => select(option.value)}
					/>
				))}
			</View>
		</View>
	);
}

const dateLabels = { from: "Início", to: "Fim" } as const;

function ExportForm() {
	const {
		form,
		change,
		today,
		stage,
		records,
		ready,
		error,
		generate,
		cancel,
		save,
		review,
	} = useAccountExport();
	const [calendar, setCalendar] = useState<keyof typeof dateLabels | null>(
		null
	);
	const busy =
		stage === "syncing" ||
		stage === "reading" ||
		stage === "generating" ||
		stage === "saving";
	const valid = exportSelection(form, today);
	const csv = form.format === "csv";
	if (stage === "unsupported") {
		return (
			<FieldError>
				{error ??
					"Instale a versão mais recente do aplicativo para exportar os dados."}
			</FieldError>
		);
	}
	const status = {
		syncing: "Sincronizando alterações…",
		reading: "Lendo dados da conta…",
		generating: "Gerando arquivo…",
		saving: "Salvando arquivo…",
		ready: "Arquivo pronto",
		saved: "Arquivo salvo",
		idle: "",
		conflict: "",
		error: "",
	}[stage];

	return (
		<View className="gap-4">
			<Text className="text-sm text-night-muted">
				A exportação usa os dados sincronizados da conta e requer internet.
				Sincronize os outros aparelhos para incluir alterações feitas offline.
			</Text>
			<Options
				label="Formato"
				options={formats}
				value={form.format}
				disabled={busy}
				select={(format) => {
					setCalendar(null);
					change({ format });
				}}
			/>
			{csv ? (
				<>
					<Options
						label="Tabela"
						options={EXPORT_TABLES}
						value={form.table}
						disabled={busy}
						select={(table) => change({ table })}
					/>
					{form.table === "weekly" ? (
						<Text className="text-sm text-night-muted">
							Só entram as semanas cujo sábado esteja no período escolhido.
						</Text>
					) : null}
					<Options
						label="Período"
						options={EXPORT_PERIODS}
						value={form.period}
						disabled={busy}
						select={(period) => {
							setCalendar(null);
							change({ period });
						}}
					/>
					{form.period === "custom" ? (
						<View className="gap-2">
							<View className="flex-row flex-wrap gap-2">
								{(["from", "to"] as const).map((field) => (
									<FocusPressable
										key={field}
										accessibilityRole="button"
										accessibilityState={{
											expanded: calendar === field && !busy,
											disabled: busy,
										}}
										disabled={busy}
										className="min-h-touch grow justify-center rounded-md border border-night-border-control bg-night-surface px-3 py-2"
										onPress={() =>
											setCalendar(field === calendar ? null : field)
										}
									>
										<Text className="text-sm text-night-muted">
											{dateLabels[field]}
										</Text>
										<Text className="font-semibold text-night-foreground">
											{form[field]
												? formatDayMonthYear(form[field])
												: "Escolher data"}
										</Text>
									</FocusPressable>
								))}
							</View>
							{calendar && !busy ? (
								<DatePicker
									key={calendar}
									label={dateLabels[calendar]}
									value={form[calendar] || today}
									min="1970-01-01"
									max={today}
									today={today}
									onChange={(value) => {
										change({ [calendar]: value });
										setCalendar(null);
									}}
								/>
							) : null}
						</View>
					) : null}
					{valid ? (
						<Text
							accessibilityLiveRegion="polite"
							className="text-sm text-night-muted"
						>
							{exportCoverage(form, today)}
						</Text>
					) : (
						<FieldError>
							Escolha o início e o fim em ordem, até hoje.
						</FieldError>
					)}
				</>
			) : (
				<Text className="text-sm text-night-muted">
					Inclui todo o histórico, inclusive descrições e justificativas de
					faltas.
				</Text>
			)}
			<Text className="text-sm font-semibold text-night-foreground">
				{EXPORT_WARNING}
			</Text>
			{status ? (
				<Text
					accessibilityLiveRegion="polite"
					className="font-semibold text-night-foreground"
				>
					{status}
				</Text>
			) : null}
			{stage === "reading" || stage === "generating" ? (
				<Text className="text-sm text-night-muted">
					{records === 1
						? "1 registro processado"
						: records + " registros processados"}
				</Text>
			) : null}
			{ready ? (
				<View className="gap-1 rounded-xl border border-night-border bg-night-surface p-3">
					<Text className="font-semibold text-night-foreground">
						{ready.name}
					</Text>
					<Text className="text-sm text-night-muted">
						{form.format.toUpperCase()} · {exportSize(ready.bytes)} ·{" "}
						{ready.records === 1 ? "1 registro" : ready.records + " registros"}
					</Text>
					{!ready.records ? (
						<Text className="text-sm text-night-muted">
							{csv
								? "Nenhum registro no período. Você pode salvar apenas o cabeçalho."
								: "A conta não tem registros. Você pode salvar o arquivo com listas vazias."}
						</Text>
					) : null}
				</View>
			) : null}
			<FieldError>{error ?? undefined}</FieldError>
			{busy ? (
				<Button label="Cancelar" variant="outline" onPress={cancel} />
			) : ready ? (
				<>
					<Button label="Salvar arquivo" icon="download" onPress={save} />
					<Button label="Descartar arquivo" variant="ghost" onPress={cancel} />
				</>
			) : (
				<>
					{stage === "conflict" ? (
						<Button
							variant="secondary"
							label="Revisar conflitos"
							onPress={review}
						/>
					) : null}
					<Button
						label={
							stage === "error" || stage === "conflict"
								? "Sincronizar e tentar novamente"
								: "Gerar arquivo"
						}
						disabled={!valid}
						onPress={() => {
							setCalendar(null);
							generate();
						}}
					/>
				</>
			)}
		</View>
	);
}

export function ExportSection() {
	const [open, setOpen] = useState(false);
	return (
		<View className="gap-3 border-t border-night-border pt-6">
			<Text
				accessibilityRole="header"
				className="text-lg font-bold text-night-foreground"
			>
				Dados
			</Text>
			<FocusPressable
				accessibilityRole="button"
				accessibilityLabel="Exportar"
				accessibilityState={{ expanded: open }}
				className="min-h-touch flex-row items-center justify-between gap-2 rounded-md border border-night-border-control bg-night-surface px-4 py-3"
				onPress={() => setOpen((value) => !value)}
			>
				<Text className="text-base font-semibold text-night-foreground">
					Exportar
				</Text>
				<Text
					importantForAccessibility="no"
					className="text-xl font-semibold text-night-accent-text"
				>
					{open ? "−" : "+"}
				</Text>
			</FocusPressable>
			{open ? <ExportForm /> : null}
		</View>
	);
}
