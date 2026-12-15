import { type ComponentProps, useState } from "react";
import { Pressable } from "react-native";
import { usePalette } from "./theme.tsx";

/** Native keyboard focus without shifting layout or replacing pressed feedback. */
export function FocusPressable({
	style,
	onFocus,
	onBlur,
	...props
}: ComponentProps<typeof Pressable>) {
	const [focused, setFocused] = useState(false);
	const palette = usePalette();
	const outline = {
		outlineWidth: 2,
		outlineOffset: 2,
		outlineColor: palette.accent.text,
	};
	return (
		<Pressable
			{...props}
			onFocus={(event) => {
				setFocused(true);
				onFocus?.(event);
			}}
			onBlur={(event) => {
				setFocused(false);
				onBlur?.(event);
			}}
			style={
				focused
					? typeof style === "function"
						? (state) => [style(state), outline]
						: [style, outline]
					: style
			}
		/>
	);
}
