/**
 * SRT parsing/writing and the "rolling auto-caption" cleanup. YouTube's automatic captions come
 * as overlapping cues where each line scrolls up one step at a time (and tiny 10 ms "flash"
 * cues repeat the text). This rewrites them into clean film-style blocks: at most two lines,
 * no overlap, merged timings, no repeated text. Files that are already clean are left alone. Pure.
 */

export interface Cue {
	start: number; // ms
	end: number; // ms
	lines: string[];
}

const TIME = /(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})/;

export function parseSrtTime(s: string): number | null {
	const m = s.trim().match(TIME);
	if (!m) return null;
	return ((Number(m[1]) * 60 + Number(m[2])) * 60 + Number(m[3])) * 1000 + Number(m[4].padEnd(3, "0"));
}

export function formatSrtTime(ms: number): string {
	const t = Math.max(0, Math.round(ms));
	const h = Math.floor(t / 3_600_000);
	const m = Math.floor((t % 3_600_000) / 60_000);
	const s = Math.floor((t % 60_000) / 1000);
	const x = t % 1000;
	const p = (n: number, w = 2) => String(n).padStart(w, "0");
	return `${p(h)}:${p(m)}:${p(s)},${p(x, 3)}`;
}

/** Remove styling: <c>, <i>, <font …>, inline timestamps <00:00:01.000>, {\an8}. */
export function cleanText(s: string): string {
	return s
		.replace(/<\d{1,2}:\d{2}:\d{2}[.,]\d{1,3}>/g, "")
		.replace(/<\/?(?:c|i|b|u|v|font|ruby|rt|lang)(?:[.\s][^>]*)?>/gi, "")
		.replace(/\{\\[^}]*\}/g, "")
		.replace(/&nbsp;/g, " ")
		.replace(/&amp;/g, "&")
		.replace(/&lt;/g, "<")
		.replace(/&gt;/g, ">")
		.replace(/\s+/g, " ")
		.trim();
}

export function parseSrt(text: string): Cue[] {
	const cues: Cue[] = [];
	const blocks = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split(/\n{2,}/);
	for (const block of blocks) {
		const lines = block.split("\n");
		const ti = lines.findIndex((l) => l.includes("-->"));
		if (ti < 0) continue;
		const [a, b] = lines[ti].split("-->");
		const start = parseSrtTime(a);
		const end = parseSrtTime(b ?? "");
		if (start === null || end === null) continue;
		const body = lines
			.slice(ti + 1)
			.map(cleanText)
			.filter((l) => l.length > 0);
		cues.push({ start, end, lines: body });
	}
	return cues;
}

export function serializeSrt(cues: Cue[]): string {
	return cues.map((c, i) => `${i + 1}\n${formatSrtTime(c.start)} --> ${formatSrtTime(c.end)}\n${c.lines.join("\n")}\n`).join("\n");
}

/**
 * Does this look like rolling auto-captions? True when many cues start with the previous cue's
 * last line (scrolling), or many cues are near-zero "flash" duplicates.
 */
export function isRolling(cues: Cue[]): boolean {
	if (cues.length < 4) return false;
	let scroll = 0;
	let flash = 0;
	let overlap = 0;
	for (let i = 1; i < cues.length; i++) {
		const prev = cues[i - 1];
		const cur = cues[i];
		if (prev.lines.length && cur.lines.length && cur.lines[0] === prev.lines[prev.lines.length - 1] && cur.lines.length > 1) scroll++;
		if (cur.end - cur.start <= 50) flash++;
		if (cur.start < prev.end - 50) overlap++;
	}
	const n = cues.length - 1;
	return scroll / n > 0.3 || flash / n > 0.2 || overlap / n > 0.3;
}

interface LineSpan {
	text: string;
	start: number;
	end: number;
}

/** The distinct caption lines in order, each with when it first appeared and last showed. */
export function extractLines(cues: Cue[]): LineSpan[] {
	const out: LineSpan[] = [];
	let prevLines: string[] = [];
	for (const c of cues) {
		if (c.lines.length === 0) {
			prevLines = [];
			continue;
		}
		// Lines carried over from the previous cue (the scrolled-up part) are not new.
		let carried = 0;
		const maxCarry = Math.min(prevLines.length, c.lines.length);
		for (let k = maxCarry; k > 0; k--) {
			const tail = prevLines.slice(prevLines.length - k);
			const head = c.lines.slice(0, k);
			if (tail.every((l, i) => l === head[i])) {
				carried = k;
				break;
			}
		}
		// Carried lines stay visible: extend their end time.
		for (let k = 0; k < carried; k++) {
			const text = c.lines[k];
			for (let j = out.length - 1; j >= 0 && j >= out.length - 3; j--) {
				if (out[j].text === text) {
					out[j].end = Math.max(out[j].end, c.end);
					break;
				}
			}
		}
		for (const text of c.lines.slice(carried)) {
			const last = out[out.length - 1];
			if (last && last.text === text) {
				last.end = Math.max(last.end, c.end);
				continue;
			}
			out.push({ text, start: c.start, end: c.end });
		}
		prevLines = c.lines;
	}
	return out;
}

export interface CleanupOptions {
	/** Max lines per block. */
	maxLines?: number;
	/** Shortest block in ms (very short blocks are hard to read). */
	minDuration?: number;
	/** Longest a block stays when nothing follows it. */
	maxDuration?: number;
}

/** Group lines into non-overlapping blocks of up to two lines. */
export function buildBlocks(lines: LineSpan[], opts: CleanupOptions = {}): Cue[] {
	const maxLines = opts.maxLines ?? 2;
	const minDur = opts.minDuration ?? 700;
	const maxDur = opts.maxDuration ?? 7000;
	const blocks: Cue[] = [];
	for (let i = 0; i < lines.length; i += maxLines) {
		const group = lines.slice(i, i + maxLines);
		blocks.push({ start: group[0].start, end: Math.max(...group.map((g) => g.end)), lines: group.map((g) => g.text) });
	}
	for (let i = 0; i < blocks.length; i++) {
		const b = blocks[i];
		const next = blocks[i + 1];
		if (next) b.end = Math.min(Math.max(b.end, b.start + minDur), next.start);
		b.end = Math.min(b.end, b.start + maxDur);
		if (b.end <= b.start) b.end = b.start + Math.min(minDur, next ? Math.max(1, next.start - b.start) : minDur);
	}
	return blocks.filter((b) => b.lines.length > 0 && b.end > b.start);
}

/** Merge consecutive blocks with identical text. */
function dedupe(cues: Cue[]): Cue[] {
	const out: Cue[] = [];
	for (const c of cues) {
		const last = out[out.length - 1];
		if (last && last.lines.join("\n") === c.lines.join("\n") && c.start <= last.end + 100) {
			last.end = Math.max(last.end, c.end);
			continue;
		}
		out.push({ ...c, lines: [...c.lines] });
	}
	return out;
}

/**
 * Clean an SRT document. Returns the cleaned SRT, or null when the file is already clean
 * (not rolling) and should be left untouched.
 */
export function cleanupRollingSrt(text: string, opts: CleanupOptions = {}): string | null {
	const cues = parseSrt(text);
	if (!isRolling(cues)) return null;
	const lines = extractLines(cues.filter((c) => c.lines.length > 0));
	if (lines.length === 0) return null;
	return serializeSrt(dedupe(buildBlocks(lines, opts)));
}

/** Keep only the cues inside a cut (seconds) and move them so the cut starts at 0. */
export function cutSrt(text: string, start: number, end: number | null): string {
	const from = start * 1000;
	const to = end === null ? Infinity : end * 1000;
	return serializeSrt(
		parseSrt(text)
			.filter((c) => c.end > from && c.start < to)
			.map((c) => ({ ...c, start: Math.max(c.start, from) - from, end: Math.min(c.end, to) - from })),
	);
}

/** "Video title.en.srt" -> "en"; "Video title.he-IL.srt" -> "he-IL". */
export function srtLanguage(fileName: string): string | null {
	const m = fileName.match(/\.([a-z]{2,3}(?:[-_][A-Za-z0-9]{2,8})*)\.srt$/i);
	return m ? m[1] : null;
}

const ISO_639_2: Record<string, string> = {
	en: "eng", he: "heb", iw: "heb", ar: "ara", ru: "rus", es: "spa", fr: "fra", de: "deu", it: "ita", pt: "por",
	nl: "nld", ja: "jpn", ko: "kor", zh: "zho", hi: "hin", tr: "tur", pl: "pol", uk: "ukr", sv: "swe", no: "nor",
	da: "dan", fi: "fin", el: "ell", cs: "ces", hu: "hun", ro: "ron", th: "tha", vi: "vie", id: "ind", fa: "fas",
	yi: "yid", am: "amh",
};

/** Language code for ffmpeg stream metadata (ISO 639-2). */
export function iso6392(lang: string): string {
	const base = lang.toLowerCase().split(/[-_]/)[0];
	if (base.length === 3) return base;
	return ISO_639_2[base] ?? base;
}
