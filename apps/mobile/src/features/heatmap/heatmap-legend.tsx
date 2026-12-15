import { usePalette } from "@/ui/theme.tsx";
import { HEATMAP_LEVEL_COUNT, type HeatmapLevel } from "@habits/core";
import { StyleSheet, Text, View } from "react-native";
import { levelFill } from "./heatmap-layout.ts";

const LEVELS = Array.from(
	{ length: HEATMAP_LEVEL_COUNT },
	(_, level) => level as HeatmapLevel
);

export function HeatmapLegend() {
	const palette = usePalette();
	return (
		<View
			accessible
			accessibilityLabel="Legenda: as cores vão de nenhum hábito concluído, à esquerda, a todos concluídos, à direita. Quadrado tracejado: dia futuro"
			className="flex-row items-center gap-1.5 self-end"
		>
			<Text className="mr-1 text-xs text-night-subtle">Menos</Text>
			{LEVELS.map((level) => (
				<View
					key={level}
					style={[
						styles.swatch,
						{ backgroundColor: levelFill(palette.heat, level) },
						level === 0 && {
							borderWidth: 1,
							borderColor: palette.border.strong,
						},
					]}
				/>
			))}
			<Text className="ml-1 text-xs text-night-subtle">Mais</Text>
			{/* 2.14.0: the preview days, by shape and word (never color alone). */}
			<View
				style={[
					styles.swatch,
					styles.preview,
					{ borderColor: palette.subtle },
					styles.previewGap,
				]}
			/>
			<Text className="text-xs text-night-subtle">Futuro</Text>
		</View>
	);
}

const styles = StyleSheet.create({
	swatch: { width: 12, height: 12, borderRadius: 3 },
	preview: {
		borderWidth: 1,
		borderStyle: "dashed",
	},
	previewGap: { marginLeft: 8 },
});
