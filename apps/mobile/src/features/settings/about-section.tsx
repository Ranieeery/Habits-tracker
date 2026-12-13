import * as Application from "expo-application";
import { getNetworkStateAsync } from "expo-network";
import * as Updates from "expo-updates";
import { useRef, useState } from "react";
import { Text, View } from "react-native";
import { version } from "../../../package.json";
import { Button } from "@/ui/button.tsx";
import {
	type ManualUpdateState,
	prepareUpdate,
	updatePhase,
} from "./app-update.ts";

const messages = {
	idle: "O app verifica atualizações ao abrir.",
	checking: "Verificando atualizações…",
	available: "Há uma atualização disponível.",
	downloading: "Baixando atualização…",
	ready:
		"Atualização pronta. Reinicie agora ou abra o app novamente mais tarde.",
	current: "Você está na versão mais recente disponível para este build.",
	offline: "Sem conexão. Conecte-se à internet e tente novamente.",
	failed: "Não foi possível obter a atualização. Tente novamente mais tarde.",
	restarting: "Reiniciando…",
	restartFailed:
		"Não foi possível reiniciar. Feche e abra o aplicativo para atualizar.",
};

function UpdateControl() {
	const updates = Updates.useUpdates();
	const [manual, setManual] = useState<ManualUpdateState>("idle");
	const running = useRef(false);
	const phase = updatePhase(updates, manual);
	const ready = phase === "ready" || phase === "restartFailed";
	const busy =
		phase === "checking" || phase === "downloading" || phase === "restarting";

	async function onPress() {
		if (running.current || busy) return;
		running.current = true;
		if (ready) {
			setManual("restarting");
			try {
				await Updates.reloadAsync();
			} catch {
				setManual("restartFailed");
				running.current = false;
			}
			return;
		}
		setManual("checking");
		setManual(await prepareUpdate(Updates, getNetworkStateAsync));
		running.current = false;
	}

	return (
		<>
			<Text
				className="text-sm text-night-muted"
				accessibilityLiveRegion="polite"
			>
				{messages[phase]}
			</Text>
			<Button
				variant={ready ? "primary" : "secondary"}
				label={
					busy
						? messages[phase]
						: ready
							? "Reiniciar para atualizar"
							: phase === "available"
								? "Baixar atualização"
								: "Verificar atualizações"
				}
				onPress={() => void onPress()}
				pending={busy}
			/>
		</>
	);
}

function Detail({ label, value }: { label: string; value: string }) {
	return (
		<View
			accessible
			className="flex-row flex-wrap items-baseline justify-between gap-x-3 gap-y-1"
		>
			<Text className="text-night-muted">{label}</Text>
			<Text className="font-semibold tabular-nums text-night-foreground">
				{value}
			</Text>
		</View>
	);
}

export function AboutSection() {
	// package.json travels with the JS bundle. Application reads the signed APK.
	const build = Application.nativeBuildVersion;
	const native = Application.nativeApplicationVersion;
	const published = Updates.isEmbeddedLaunch ? null : Updates.createdAt;
	return (
		<View className="gap-3 border-t border-night-border pt-6">
			<Text
				accessibilityRole="header"
				className="text-lg font-bold text-night-foreground"
			>
				Sobre o aplicativo
			</Text>
			<Detail label="Versão em uso" value={version} />
			{native && (
				<Detail
					label="Build Android"
					value={build ? `${native} (${build})` : native}
				/>
			)}
			{published && Number.isFinite(published.getTime()) && (
				<Detail
					label="Atualização publicada"
					value={published.toLocaleDateString("pt-BR")}
				/>
			)}
			{Updates.isEnabled && !__DEV__ ? (
				<UpdateControl />
			) : (
				<Text className="text-sm text-night-muted">
					A verificação de atualizações está indisponível neste build.
				</Text>
			)}
		</View>
	);
}
