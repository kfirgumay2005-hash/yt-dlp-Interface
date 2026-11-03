/**
 * "Fill in video titles": find bare YouTube links and links whose text is empty / "video" /
 * "YouTube video", and turn them into [Real title](url). Code blocks, inline code and embeds are
 * left alone. Pure.
 */

import { escapeLinkText } from "./templates.ts";
import { findLinks, isYouTubeVideo } from "./urls.ts";

export interface TitleTarget {
	/** Offsets in the document. */
	start: number;
	end: number;
	url: string;
}

const PLACEHOLDER_TEXT = /^(?:|video|youtube|youtube video|link|watch|here|this|click here|youtu\.be|youtube\.com)$/i;

/** Ranges of the document that must not be touched: fenced code, inline code, frontmatter. */
export function protectedRanges(doc: string): Array<[number, number]> {
	const out: Array<[number, number]> = [];
	const fm = doc.match(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/);
	if (fm) out.push([0, fm[0].length]);
	for (const m of doc.matchAll(/^(\s*)(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:\n\1\2[^\n]*(?:\n|$)|$)/gm)) out.push([m.index!, m.index! + m[0].length]);
	for (const m of doc.matchAll(/(`+)(?!`)[\s\S]*?(?<!`)\1(?!`)/g)) out.push([m.index!, m.index! + m[0].length]);
	return out;
}

export function findTitleTargets(doc: string): TitleTarget[] {
	const prot = protectedRanges(doc);
	const inProt = (s: number, e: number) => prot.some(([a, b]) => s < b && e > a);
	const out: TitleTarget[] = [];
	for (const l of findLinks(doc)) {
		if (l.kind === "embed" || inProt(l.start, l.end)) continue;
		if (!isYouTubeVideo(l.url)) continue;
		if (l.kind === "markdown" && !PLACEHOLDER_TEXT.test(l.text.trim())) continue;
		// Skip a raw URL that is the target of a wiki-style or HTML link (e.g. href="…").
		const before = doc.slice(Math.max(0, l.start - 6), l.start);
		if (l.kind === "raw" && /(?:href=["']|src=["']|\]\()$/.test(before)) continue;
		out.push({ start: l.start, end: l.end, url: l.url });
	}
	return out;
}

/** Apply titles (by URL); links without a title are left as they are. */
export function applyTitles(doc: string, targets: TitleTarget[], titles: Map<string, string>): { doc: string; changed: number } {
	let out = "";
	let pos = 0;
	let changed = 0;
	for (const t of [...targets].sort((a, b) => a.start - b.start)) {
		const title = titles.get(t.url)?.trim();
		if (!title) continue;
		out += doc.slice(pos, t.start) + `[${escapeLinkText(title)}](${t.url})`;
		pos = t.end;
		changed++;
	}
	out += doc.slice(pos);
	return { doc: out, changed };
}
