import { usePalette } from "@/ui/theme.tsx";
import { StyleSheet, View } from "react-native";
import { DisplayText } from "./display-text.tsx";

/**
 * The mark (same as the web): four heatmap squares climbing in intensity and
 * the name in the display face. Plain Views, no SVG module.
 */
export function Wordmark() {
	const palette = usePalette();
	const SQUARES = [
		palette.heat[4],
		palette.heat[5],
		palette.heat[2],
		palette.heat[3],
	];
	return (
		<View
			accessible
			accessibilityRole="header"
			accessibilityLabel="Habits"
			className="flex-row items-center gap-2"
		>
			<View style={styles.mark}>
				{SQUARES.map((color, index) => (
					<View
						key={index}
						style={[styles.square, { backgroundColor: color }]}
					/>
				))}
			</View>
			<DisplayText
				maxFontSizeMultiplier={1.3}
				className="text-xl tracking-tight text-night-foreground"
			>
				Habits
			</DisplayText>
		</View>
	);
}

const styles = StyleSheet.create({
	mark: {
		width: 22,
		height: 22,
		flexDirection: "row",
		flexWrap: "wrap",
		gap: 2,
	},
	square: { width: 10, height: 10, borderRadius: 3 },
});
