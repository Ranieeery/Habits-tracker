import type { DescriptionBlock, DescriptionList, Inline } from "@habits/core";
import { memo } from "react";
import { cn } from "@/lib/utils.ts";

function Inlines({ nodes }: { nodes: readonly Inline[] }) {
	return nodes.map((node, index) => {
		switch (node.type) {
			case "text":
				return node.text;
			case "code":
				return (
					<code
						key={index}
						className="rounded-sm bg-night-surface-raised font-mono text-sm text-night-foreground"
					>
						{node.text}
					</code>
				);
			case "bold":
				return (
					<strong key={index} className="font-semibold text-night-foreground">
						<Inlines nodes={node.children} />
					</strong>
				);
			case "italic":
				return (
					<em key={index}>
						<Inlines nodes={node.children} />
					</em>
				);
			case "link":
				// Only http(s) reaches here (core `parseDescription`).
				return (
					<a
						key={index}
						href={node.href}
						target="_blank"
						rel="noopener noreferrer"
						className="rounded-sm text-night-accent-text underline decoration-night-accent-text/50 underline-offset-2 hover:decoration-night-accent-text"
					>
						{node.label}
					</a>
				);
			default: {
				const unknown: never = node;
				return String(unknown);
			}
		}
	});
}

/**
 * Typography of a description, in one place (2.14.1, DESIGN.md "Descrição de
 * hábito"): `preview` is the quick look (secondary text, compact), `reading`
 * the habit's page (main text, roomier lines).
 */
const VARIANT = {
	preview: "gap-3 text-sm leading-6 text-night-muted",
	reading: "gap-4 text-[15px] leading-7 text-night-foreground",
} as const;

/**
 * A habit description (2.12.0) from core's blocks: paragraphs keep their
 * lines, lists are lists, links open in a new tab. Never HTML from the text.
 * Long words and URLs wrap anywhere instead of widening the container.
 */
export const DescriptionText = memo(function DescriptionText({
	blocks,
	variant = "reading",
	faded = false,
	className,
}: {
	blocks: readonly DescriptionBlock[];
	variant?: keyof typeof VARIANT;
	/** The text goes on past what is shown: its end fades out (a mask). */
	faded?: boolean;
	className?: string;
}) {
	return (
		<div
			data-faded={faded || undefined}
			className={cn(
				"flex flex-col wrap-anywhere",
				VARIANT[variant],
				// About the last two lines, whatever the text's height.
				faded && "mask-b-from-[calc(100%-3rem)]",
				className
			)}
		>
			{blocks.map((block, index) => (
				<Block key={index} block={block} />
			))}
		</div>
	);
});

function List({ list }: { list: DescriptionList }) {
	const Tag = list.start === undefined ? "ul" : "ol";
	return (
		<Tag
			start={list.start}
			className={cn(
				"flex flex-col gap-1.5 pl-5 marker:text-night-accent-text",
				list.start === undefined ? "list-disc" : "list-decimal"
			)}
		>
			{list.items.map((item, i) => (
				<li key={i} className="pl-0.5">
					<Inlines nodes={item.nodes} />
					{item.children.map((child, j) => (
						<List key={j} list={child} />
					))}
				</li>
			))}
		</Tag>
	);
}

function Block({ block }: { block: DescriptionBlock }) {
	if (block.type === "list") return <List list={block} />;
	const lines = block.lines.map((line, at) => (
		<span key={at}>
			{at > 0 && <br />}
			<Inlines nodes={line} />
		</span>
	));
	if (block.type === "heading") {
		const Tag = (["h2", "h3", "h4", "h5", "h6", "h6"] as const)[
			block.level - 1
		]!;
		return (
			<Tag
				className={cn(
					"font-display font-bold text-night-foreground",
					block.level === 1
						? "text-xl"
						: block.level === 2
							? "text-lg"
							: "text-base"
				)}
			>
				{lines}
			</Tag>
		);
	}
	if (block.type === "quote")
		return (
			<blockquote className="border-l-2 border-night-accent pl-3">
				{lines}
			</blockquote>
		);
	if (block.type === "code")
		return (
			<pre className="rounded-lg bg-night-surface-raised p-3 font-mono text-sm whitespace-pre-wrap text-night-foreground">
				<code>{lines}</code>
			</pre>
		);
	return <p>{lines}</p>;
}
