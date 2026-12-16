import type { DescriptionBlock, DescriptionList, Inline } from "@habits/core";
import { Linking, Text, View } from "react-native";

/**
 * Typography of a description, in one place (2.14.1, DESIGN.md "Descrição de
 * hábito"): `preview` is the quick look (secondary text, compact), `reading`
 * the habit's screen (main text, roomier lines). Sizes follow the system's
 * font scale.
 */
const VARIANT = {
	preview: { gap: "gap-3", text: "text-[15px] leading-6 text-night-muted" },
	reading: { gap: "gap-4", text: "text-base leading-7 text-night-foreground" },
} as const;

/** One line's nodes as nested `Text` (so it wraps as one paragraph). */
function Inlines({ nodes }: { nodes: readonly Inline[] }) {
	return nodes.map((node, index) => {
		switch (node.type) {
			case "text":
				return node.text;
			case "code":
				return (
					<Text
						key={index}
						style={{ fontFamily: "monospace" }}
						className="bg-night-surface-raised text-night-foreground"
					>
						{node.text}
					</Text>
				);
			case "bold":
				return (
					<Text key={index} className="font-bold text-night-foreground">
						<Inlines nodes={node.children} />
					</Text>
				);
			case "italic":
				return (
					<Text key={index} className="italic">
						<Inlines nodes={node.children} />
					</Text>
				);
			case "link":
				// Only http(s) reaches here (core `parseDescription`).
				return (
					<Text
						key={index}
						accessibilityRole="link"
						onPress={() => void Linking.openURL(node.href)}
						className="text-night-accent-text underline"
					>
						{node.label}
					</Text>
				);
			default: {
				const unknown: never = node;
				return String(unknown);
			}
		}
	});
}

/**
 * A habit description (2.12.0) from core's blocks: paragraphs keep their
 * lines, lists get a bullet, links open outside the app. Long words break
 * by character on their own (Android), so nothing widens the sheet.
 */
export function DescriptionText({
	blocks,
	variant = "reading",
}: {
	blocks: readonly DescriptionBlock[];
	variant?: keyof typeof VARIANT;
}) {
	const { gap, text } = VARIANT[variant];
	return (
		<View className={gap}>
			{blocks.map((block, index) => (
				<Block key={index} block={block} text={text} />
			))}
		</View>
	);
}

function List({ list, text }: { list: DescriptionList; text: string }) {
	return (
		<View className="gap-1.5">
			{list.items.map((item, i) => (
				<View key={i} className="flex-row gap-2 pl-1">
					<Text
						importantForAccessibility={list.start === undefined ? "no" : "auto"}
						className={`${text} text-night-accent-text`}
					>
						{list.start === undefined ? "•" : String(list.start + i) + "."}
					</Text>
					<View className="flex-1 gap-1.5">
						<Text className={text}>
							<Inlines nodes={item.nodes} />
						</Text>
						{item.children.map((child, j) => (
							<List key={j} list={child} text={text} />
						))}
					</View>
				</View>
			))}
		</View>
	);
}

function Block({ block, text }: { block: DescriptionBlock; text: string }) {
	if (block.type === "list") return <List list={block} text={text} />;
	const lines = block.lines.map((line, at) => (
		<Text key={at}>
			{at > 0 ? "\n" : null}
			<Inlines nodes={line} />
		</Text>
	));
	if (block.type === "heading") {
		const size =
			block.level === 1
				? "text-xl"
				: block.level === 2
					? "text-lg"
					: "text-base";
		return (
			<Text
				accessibilityRole="header"
				className={`font-bold text-night-foreground ${size}`}
			>
				{lines}
			</Text>
		);
	}
	if (block.type === "quote")
		return (
			<View className="border-l-2 border-night-accent pl-3">
				<Text className={text}>{lines}</Text>
			</View>
		);
	if (block.type === "code")
		return (
			<View className="rounded-lg bg-night-surface-raised p-3">
				<Text
					selectable
					className="text-sm leading-6 text-night-foreground"
					style={{ fontFamily: "monospace" }}
				>
					{lines}
				</Text>
			</View>
		);
	return <Text className={text}>{lines}</Text>;
}
