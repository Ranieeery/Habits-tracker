import type { ThemePreference } from "@habits/design-tokens";
import { Text, View } from "react-native";
import { Choice } from "@/ui/choice.tsx";
import { useThemePreference } from "@/ui/theme.tsx";
import { useToast } from "@/ui/toast.tsx";

const labels = {
	dark: "Escuro",
	light: "Claro",
	system: "Sistema",
} satisfies Record<ThemePreference, string>;

export function ThemeSection() {
	const { preference, select } = useThemePreference();
	const toast = useToast();
	return (
		<View className="gap-3 border-t border-night-border pt-6">
			<Text
				accessibilityRole="header"
				className="text-lg font-bold text-night-foreground"
			>
				Tema
			</Text>
			<Text className="text-sm text-night-muted">
				A opção Sistema acompanha o tema deste aparelho.
			</Text>
			<View
				accessibilityRole="radiogroup"
				accessibilityLabel="Tema"
				className="flex-row flex-wrap gap-2"
			>
				{(["dark", "light", "system"] as const).map((value) => (
					<Choice
						key={value}
						label={
							value === preference ? "\u2713 " + labels[value] : labels[value]
						}
						accessibilityLabel={labels[value]}
						selected={value === preference}
						role="radio"
						onPress={() => {
							if (!select(value))
								toast(
									"error",
									"Não foi possível salvar o tema neste aparelho."
								);
						}}
					/>
				))}
			</View>
		</View>
	);
}
