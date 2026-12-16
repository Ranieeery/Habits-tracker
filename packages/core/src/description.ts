// Shared Markdown subset. HTML stays literal and only HTTP(S) URLs become links.
import { DESCRIPTION_MAX_LENGTH } from "@habits/contracts";

export type Inline =
	| { type: "code"; text: string }
	| { type: "text"; text: string }
	| { type: "bold"; children: Inline[] }
	| { type: "italic"; children: Inline[] }
	| { type: "link"; href: string; label: string };

export interface DescriptionList {
	type: "list";
	start?: number;
	items: { nodes: Inline[]; children: DescriptionList[] }[];
}

export type DescriptionBlock =
	| { type: "paragraph" | "quote" | "code"; lines: Inline[][] }
	| { type: "heading"; level: number; lines: Inline[][] }
	| DescriptionList;

const LIST_ITEM = /^(\s*)(?:[-*+]|(\d{1,9})[.)])\s+(.+)$/;
const FENCE = /^```[^\x60]*$/;
const HEADING = /^(#{1,6})\s+(.+)$/;
const INLINE =
	/\x60([^\x60\n]+)\x60|\[([^\]\n]+)\]\((https?:\/\/[^\s()]+)\)|(https?:\/\/[^\s<>()\x60]+)|\*\*(?=\S)([^\n]*?\S)\*\*|(?<![*\p{L}\p{N}])\*(?=[^\s*])([^*\n]*?[^\s*])\*(?![*\p{L}\p{N}])|(?<![_\p{L}\p{N}])_(?=[^\s_])([^_\n]*?[^\s_])_(?![_\p{L}\p{N}])/gu;
// Left out of a bare URL's end: "veja https://x.com." links "https://x.com".
const TRAILING_PUNCTUATION = /[.,;:!?'"]+$/;
const MAX_DEPTH = 3;

function pushText(out: Inline[], text: string): void {
	if (text === "") return;
	const last = out.at(-1);
	if (last?.type === "text") last.text += text;
	else out.push({ type: "text", text });
}

/** One line's inline nodes. */
export function parseInline(text: string, depth = 0): Inline[] {
	const out: Inline[] = [];
	if (depth >= MAX_DEPTH) {
		pushText(out, text);
		return out;
	}
	let at = 0;
	for (const match of text.matchAll(INLINE)) {
		const index = match.index;
		pushText(out, text.slice(at, index));
		const [whole, code, label, href, bare, bold, star, underline] = match;
		const italic = star ?? underline;
		if (code !== undefined) out.push({ type: "code", text: code });
		else if (label !== undefined && href !== undefined) {
			out.push({ type: "link", href, label });
		} else if (bare !== undefined) {
			const tail = TRAILING_PUNCTUATION.exec(bare)?.[0] ?? "";
			const url = bare.slice(0, bare.length - tail.length);
			out.push({ type: "link", href: url, label: url });
			pushText(out, tail);
		} else if (bold !== undefined) {
			out.push({ type: "bold", children: parseInline(bold, depth + 1) });
		} else if (italic !== undefined) {
			out.push({ type: "italic", children: parseInline(italic, depth + 1) });
		}
		at = index + whole.length;
	}
	pushText(out, text.slice(at));
	return out;
}

/** Parse block markers before inlines. Fenced text never becomes a link. */
export function parseDescription(text: string): DescriptionBlock[] {
	const blocks: DescriptionBlock[] = [];
	let lines: Inline[][] | undefined;
	let kind: "paragraph" | "quote" | undefined;
	const stack: { indent: number; list: DescriptionList }[] = [];
	const rows = text.replace(/\r\n?/g, "\n").split("\n");
	for (let index = 0; index < rows.length; index++) {
		const row = rows[index]!;
		const line = row.trim();
		const item = LIST_ITEM.exec(row);
		if (item && line) {
			lines = undefined;
			const indent = item[1]!.replace(/\t/g, "    ").length;
			while (stack.length && stack.at(-1)!.indent > indent) stack.pop();
			// Limit indentation so a long description still fits a narrow sheet.
			if (stack.length === MAX_DEPTH && indent > stack.at(-1)!.indent)
				stack.pop();
			let current = stack.at(-1);
			const ordered = item[2] !== undefined;
			if (
				current?.indent === indent &&
				ordered !== (current.list.start !== undefined)
			) {
				stack.pop();
				current = stack.at(-1);
			}
			if (current?.indent !== indent) {
				const list: DescriptionList = {
					type: "list",
					items: [],
					...(ordered ? { start: Number(item[2]) } : {}),
				};
				if (current) current.list.items.at(-1)!.children.push(list);
				else blocks.push(list);
				current = { indent, list };
				stack.push(current);
			}
			current.list.items.push({
				nodes: parseInline(item[3]!.trim()),
				children: [],
			});
			continue;
		}
		stack.length = 0;
		if (!line) {
			lines = undefined;
			continue;
		}
		if (FENCE.test(line)) {
			lines = undefined;
			const code: Inline[][] = [];
			while (++index < rows.length && rows[index]!.trim() !== "```")
				code.push([{ type: "code", text: rows[index]! }]);
			if (code.length) blocks.push({ type: "code", lines: code });
			else
				blocks.push({
					type: "paragraph",
					lines: [[{ type: "text", text: line }]],
				});
			continue;
		}
		const heading = HEADING.exec(line);
		if (heading) {
			lines = undefined;
			blocks.push({
				type: "heading",
				level: heading[1]!.length,
				lines: [parseInline(heading[2]!)],
			});
			continue;
		}
		const next = line.startsWith(">") ? "quote" : "paragraph";
		if (!lines || kind !== next) {
			kind = next;
			lines = [];
			blocks.push({ type: next, lines });
		}
		lines.push(parseInline(next === "quote" ? line.slice(1).trim() : line));
	}
	return blocks;
}
function inlineText(nodes: readonly Inline[]): string {
	return nodes
		.map((node) =>
			node.type === "text" || node.type === "code"
				? node.text
				: node.type === "link"
					? node.label
					: inlineText(node.children)
		)
		.join("");
}

/** Cuts a line to `budget` characters of visible text, ending with "…". */
function cutInline(nodes: readonly Inline[], budget: number): Inline[] {
	const out = cutNodes(nodes, budget);
	pushText(out, "…");
	return out;
}

/** Links are kept whole or left out, never cut. */
function cutNodes(nodes: readonly Inline[], budget: number): Inline[] {
	const out: Inline[] = [];
	let left = budget;
	for (const node of nodes) {
		if (left <= 0) break;
		const length = inlineText([node]).length;
		if (length <= left) {
			if (node.type === "text") pushText(out, node.text);
			else out.push(node);
			left -= length;
			continue;
		}
		if (node.type === "text") {
			pushText(out, node.text.slice(0, left).trimEnd());
		} else if (node.type === "code") {
			out.push({ ...node, text: node.text.slice(0, left) });
		} else if (node.type !== "link") {
			out.push({ ...node, children: cutNodes(node.children, left) });
		}
		left = 0;
	}
	return out;
}

export interface DescriptionPreview {
	blocks: DescriptionBlock[];
	/** Something was left out: the app offers the full description. */
	truncated: boolean;
}

/**
 * The first `maxLines` lines (a paragraph line or a list item each), and at
 * most `maxChars` characters of visible text, for the quick look.
 */
export function descriptionPreview(
	text: string,
	{
		maxLines = 4,
		maxChars = 280,
	}: { maxLines?: number; maxChars?: number } = {}
): DescriptionPreview {
	const blocks: DescriptionBlock[] = [];
	let lines = 0;
	let chars = 0;
	let truncated = false;
	const take = (line: Inline[]): Inline[] | null => {
		if (lines >= maxLines || chars >= maxChars) {
			truncated = true;
			return null;
		}
		lines++;
		const length = inlineText(line).length;
		if (chars + length > maxChars) {
			truncated = true;
			const cut = cutInline(line, maxChars - chars);
			chars = maxChars;
			return cut;
		}
		chars += length;
		return line;
	};
	const clipList = (list: DescriptionList): DescriptionList => {
		const items: DescriptionList["items"] = [];
		for (const item of list.items) {
			const nodes = take(item.nodes);
			if (!nodes) break;
			const children: DescriptionList[] = [];
			for (const child of item.children) {
				if (truncated) break;
				const clipped = clipList(child);
				if (clipped.items.length) children.push(clipped);
			}
			items.push({ nodes, children });
			if (truncated) break;
		}
		return { ...list, items };
	};
	for (const block of parseDescription(text)) {
		if (block.type === "list") {
			const list = clipList(block);
			if (list.items.length) blocks.push(list);
		} else {
			const kept: Inline[][] = [];
			for (const line of block.lines) {
				const taken = take(line);
				if (!taken) break;
				kept.push(taken);
			}
			if (kept.length) blocks.push({ ...block, lines: kept });
		}
		if (truncated) break;
	}
	return { blocks, truncated };
}

function plainList(list: DescriptionList, indent = ""): string {
	return list.items
		.flatMap((item, i) => [
			indent +
				(list.start === undefined ? "•" : String(list.start + i) + ".") +
				" " +
				inlineText(item.nodes),
			...item.children.map((child) => plainList(child, indent + "  ")),
		])
		.join("\n");
}

export function plainDescription(text: string): string {
	return parseDescription(text)
		.map((block) =>
			block.type === "list"
				? plainList(block)
				: block.lines.map(inlineText).join("\n")
		)
		.join("\n");
}

export const DESCRIPTION_HINT =
	"Aceita **negrito**, _itálico_, links, # título, > citação, `código` e listas com - ou 1. Use espaços para criar sublistas.";
export function hasDescription(habit: { description?: string }): boolean {
	return (habit.description ?? "").trim() !== "";
}

/** The form's error for a description, or null when it can be saved. */
export function descriptionError(text: string): string | null {
	return text.trim().length > DESCRIPTION_MAX_LENGTH
		? "A descrição pode ter até 5.000 caracteres."
		: null;
}

/** Show the counter from this many characters on. */
export const DESCRIPTION_COUNTER_FROM = 4500;

/**
 * The first line of the description, without marks, for the line under the
 * habit's name on a day's row (cut by the app; list items keep "• ").
 */
export function descriptionFirstLine(text: string): string {
	return plainDescription(text).split("\n", 1)[0] ?? "";
}
