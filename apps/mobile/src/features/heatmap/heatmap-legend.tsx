import { usePalette } from "@/ui/theme.tsx";
import { Text, View } from "react-native";
import type { heatmapState, HeatmapLevel } from "@habits/core";

type State = ReturnType<typeof heatmapState> | "today";
export function HeatmapSwatch({
	state,
	level = 0,
}: {
	state: State;
	level?: HeatmapLevel;
}) {
	const palette = usePalette();
	return (
		<View
			style={{
				width: 14,
				height: 14,
				borderRadius: state === "perfect" ? 7 : 3,
				backgroundColor: state === "future" ? palette.bg : palette.heat[level],
				alignItems: "center",
				justifyContent: "center",
				borderWidth:
					state === "today"
						? 2
						: state === "zero" || state === "future"
							? 1
							: 0,
				borderColor: state === "today" ? palette.foreground : palette.subtle,
				borderStyle: state === "future" ? "dashed" : "solid",
			}}
		>
			{state === "paused" && (
				<View
					style={{
						width: 11,
						height: 1.5,
						backgroundColor: palette.muted,
						transform: [{ rotate: "-45deg" }],
					}}
				/>
			)}
		</View>
	);
}

export function HeatmapLegend() {
	const items = [
		["Sem previsão", <HeatmapSwatch key="empty" state="empty" />],
		["Zero", <HeatmapSwatch key="zero" state="zero" />],
		[
			"Parcial",
			<View key="some" className="flex-row gap-0.5">
				{([1, 3, 5] as const).map((n) => (
					<HeatmapSwatch key={n} state="partial" level={n} />
				))}
			</View>,
		],
		["100%", <HeatmapSwatch key="perfect" state="perfect" level={5} />],
		["Pausa", <HeatmapSwatch key="pause" state="paused" />],
		["Hoje", <HeatmapSwatch key="today" state="today" />],
		["Futuro", <HeatmapSwatch key="future" state="future" />],
	] as const;
	return (
		<View
			accessible
			accessibilityLabel="Legenda. Vazio sem previsão, contorno fino para zero conclusões, tons de roxo para progresso parcial, círculo para 100%, diagonal para pausa, contorno forte para hoje e tracejado para dias futuros da prévia."
			className="flex-row flex-wrap gap-x-4 gap-y-2"
		>
			{items.map(([label, icon]) => (
				<View key={label} className="flex-row items-center gap-1.5">
					{icon}
					<Text className="text-xs text-night-muted">{label}</Text>
				</View>
			))}
		</View>
	);
}
