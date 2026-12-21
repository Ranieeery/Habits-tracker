import { useId, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
	EXPORT_WARNING,
	EXPORT_TABLES,
	EXPORT_PERIODS,
	exportCoverage,
	exportSize,
	type ExportForm,
} from "@habits/core";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select } from "@/components/ui/select.tsx";
import { sessionQuery } from "@/lib/queries.ts";
import { useServices } from "@/lib/services.ts";
import { useAccountExport } from "./use-account-export.ts";

export function ExportSection() {
	const session = useQuery(sessionQuery(useServices().auth));
	const [open, setOpen] = useState(false);
	const id = useId();
	return (
		<section
			aria-labelledby={id}
			className="flex flex-col gap-3 border-t border-night-border pt-6"
		>
			<div className="flex flex-wrap items-center justify-between gap-3">
				<h2 id={id} className="font-display text-xl font-bold">
					Dados
				</h2>
				<Button
					variant="outline"
					aria-expanded={open}
					onClick={() => setOpen(!open)}
				>
					{open ? "Fechar exportação" : "Exportar"}
				</Button>
			</div>
			{open && session.data && (
				<ExportOptions key={session.data.id} userId={session.data.id} />
			)}
		</section>
	);
}

function ExportOptions({ userId }: { userId: string }) {
	const {
		form,
		today,
		selection,
		ready,
		progress,
		error,
		started,
		run,
		change,
		cancel,
	} = useAccountExport(userId);
	const id = useId();
	const csv = form.format === "csv";
	const busy = !!progress;
	return (
		<>
			<p className="text-sm text-night-muted">
				A exportação usa os dados sincronizados da conta. Conecte-se à internet
				e sincronize as alterações dos outros dispositivos antes de gerar o
				arquivo.
			</p>
			<fieldset disabled={busy} className="flex min-w-0 flex-col gap-2">
				<Label htmlFor={id}>Formato</Label>
				<Select
					id={id}
					value={form.format}
					onChange={(event) =>
						change({ format: event.target.value as ExportForm["format"] })
					}
				>
					<option value="csv">CSV para planilhas</option>
					<option value="json">JSON com histórico completo</option>
				</Select>
				{csv ? (
					<>
						<p className="text-sm text-night-muted">
							Sem descrições, notas ou justificativas. Textos protegidos contra
							fórmulas podem diferir dos originais disponíveis no JSON.
						</p>
						<Label htmlFor={id + "table"}>Tabela</Label>
						<Select
							id={id + "table"}
							value={form.table}
							onChange={(event) =>
								change({ table: event.target.value as ExportForm["table"] })
							}
						>
							{EXPORT_TABLES.map(({ value, label }) => (
								<option key={value} value={value}>
									{label}
								</option>
							))}
						</Select>
						<Label htmlFor={id + "period"}>Período</Label>
						<Select
							id={id + "period"}
							value={form.period}
							onChange={(event) =>
								change({ period: event.target.value as ExportForm["period"] })
							}
						>
							{EXPORT_PERIODS.map(({ value, label }) => (
								<option key={value} value={value}>
									{label}
								</option>
							))}
						</Select>
						{form.period === "custom" && (
							<div className="grid gap-3 sm:grid-cols-2">
								{(["from", "to"] as const).map((field) => (
									<div key={field} className="flex min-w-0 flex-col gap-2">
										<Label htmlFor={id + field}>
											{field === "from" ? "Data inicial" : "Data final"}
										</Label>
										<Input
											type="date"
											id={id + field}
											max={today}
											value={form[field]}
											aria-invalid={!selection}
											aria-describedby={id + "range"}
											onChange={(event) =>
												change({ [field]: event.target.value })
											}
										/>
									</div>
								))}
							</div>
						)}
					</>
				) : (
					<p className="text-sm text-night-muted">
						Inclui descrições, notas e justificativas originais.
					</p>
				)}
				<p
					id={id + "range"}
					aria-live="polite"
					className={
						selection ? "text-sm text-night-muted" : "text-sm text-night-danger"
					}
				>
					{exportCoverage(form, today)}
				</p>
			</fieldset>
			<p className="text-sm font-medium">{EXPORT_WARNING}</p>
			<div role="status" className="text-sm tabular-nums empty:hidden">
				{progress ||
					(started
						? "Download iniciado"
						: ready && (
								<>
									{form.format.toUpperCase()} · {exportSize(ready.bytes)} ·{" "}
									{ready.records}{" "}
									{ready.records === 1 ? "registro" : "registros"}
									{!ready.records && (
										<p>
											{csv
												? "Nenhum registro na seleção. O CSV contém apenas os cabeçalhos."
												: "Sem registros. O JSON contém coleções vazias."}
										</p>
									)}
								</>
							))}
			</div>
			{error && (
				<p role="alert" className="text-sm text-night-danger">
					{error}
				</p>
			)}
			<div className="flex flex-wrap gap-2">
				<Button
					className="max-w-full whitespace-normal"
					disabled={!selection}
					variant={busy ? "outline" : "default"}
					onClick={busy ? cancel : () => void run()}
				>
					{busy
						? "Cancelar"
						: ready
							? "Baixar arquivo"
							: error
								? "Sincronizar e tentar novamente"
								: started
									? "Gerar novamente"
									: "Gerar arquivo"}
				</Button>
				{ready && !busy && (
					<Button variant="ghost" onClick={cancel}>
						Descartar arquivo
					</Button>
				)}
			</div>
		</>
	);
}
