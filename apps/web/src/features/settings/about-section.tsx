import { RefreshCwIcon } from "lucide-react";
import { useContext } from "react";
import { Button } from "@/components/ui/button.tsx";
import { AppUpdates, type UpdateStatus } from "@/lib/app-updates.ts";
import { version } from "../../../package.json";

const builtAt = import.meta.env.BUILD_INSTANT;
const messages: Record<UpdateStatus, string> = {
	starting: "Preparando a verificação de atualizações…",
	unavailable: "Verificação indisponível neste navegador ou ambiente.",
	idle: "O Habits também verifica atualizações automaticamente.",
	checking: "Procurando uma versão mais recente…",
	current: "Você está na versão mais recente.",
	offline: "Sem conexão. Conecte-se à internet e tente novamente.",
	failed: "Não foi possível verificar a versão. Tente novamente.",
	ready: "Nova versão disponível. A página será recarregada ao atualizar.",
	applying: "Aplicando a nova versão…",
	applyFailed: "Não foi possível atualizar. Tente novamente.",
};

export function AboutSection() {
	const updates = useContext(AppUpdates);
	const status = updates?.status ?? "unavailable";
	const ready = status === "ready" || status === "applyFailed";
	const busy =
		status === "starting" || status === "checking" || status === "applying";

	return (
		<section
			aria-labelledby="about-title"
			className="flex flex-col gap-3 border-t border-night-border pt-6"
		>
			<h2 id="about-title" className="font-display text-xl font-bold">
				Sobre o aplicativo
			</h2>
			<dl className="flex flex-col gap-2 text-sm">
				<div className="flex flex-wrap justify-between gap-2">
					<dt className="text-night-muted">Versão</dt>
					<dd className="font-semibold tabular-nums">{version}</dd>
				</div>
				{builtAt && (
					<div className="flex flex-wrap justify-between gap-2">
						<dt className="text-night-muted">Versão gerada em</dt>
						<dd className="tabular-nums">
							<time dateTime={builtAt}>
								{new Intl.DateTimeFormat("pt-BR").format(new Date(builtAt))}
							</time>
						</dd>
					</div>
				)}
			</dl>
			<p role="status" className="text-sm text-night-muted">
				{messages[status]}
			</p>
			<Button
				variant={ready ? "default" : "secondary"}
				className="max-w-full self-start whitespace-normal"
				disabled={!updates || status === "unavailable" || busy}
				onClick={ready ? updates?.apply : updates?.check}
			>
				<RefreshCwIcon aria-hidden="true" />
				{ready
					? "Atualizar e recarregar"
					: status === "applying"
						? "Atualizando…"
						: status === "checking"
							? "Verificando…"
							: "Verificar atualizações"}
			</Button>
		</section>
	);
}
