/**
 * Settings search: filters registered settings across all categories by name, description and
 * keywords. Case-insensitive, partial words, every query word must match somewhere. Pure.
 */

export interface SearchableSetting {
	id: string;
	category: string;
	name: string;
	desc: string;
	keywords: readonly string[];
}

export interface Range {
	start: number;
	end: number;
}

export interface SettingMatch<T extends SearchableSetting = SearchableSetting> {
	setting: T;
	nameRanges: Range[];
	descRanges: Range[];
	/** Keywords that matched (shown as a hint when nothing visible matched). */
	matchedKeywords: string[];
}

export interface CategoryGroup<T extends SearchableSetting = SearchableSetting> {
	category: string;
	matches: SettingMatch<T>[];
}

export function tokenize(query: string): string[] {
	return query
		.toLowerCase()
		.split(/\s+/)
		.map((t) => t.trim())
		.filter((t) => t.length > 0);
}

/** All occurrences of each token in `text`, merged into non-overlapping sorted ranges. */
export function findRanges(text: string, tokens: readonly string[]): Range[] {
	const lower = text.toLowerCase();
	const ranges: Range[] = [];
	for (const t of tokens) {
		let i = lower.indexOf(t);
		while (i !== -1) {
			ranges.push({ start: i, end: i + t.length });
			i = lower.indexOf(t, i + 1);
		}
	}
	return mergeRanges(ranges);
}

export function mergeRanges(ranges: Range[]): Range[] {
	const sorted = [...ranges].sort((a, b) => a.start - b.start || a.end - b.end);
	const out: Range[] = [];
	for (const r of sorted) {
		const last = out[out.length - 1];
		if (last && r.start <= last.end) last.end = Math.max(last.end, r.end);
		else out.push({ ...r });
	}
	return out;
}

/** Split text into plain and highlighted segments for rendering. */
export function highlightSegments(text: string, ranges: readonly Range[]): Array<{ text: string; hit: boolean }> {
	const out: Array<{ text: string; hit: boolean }> = [];
	let pos = 0;
	for (const r of ranges) {
		if (r.start > pos) out.push({ text: text.slice(pos, r.start), hit: false });
		out.push({ text: text.slice(r.start, r.end), hit: true });
		pos = r.end;
	}
	if (pos < text.length) out.push({ text: text.slice(pos), hit: false });
	return out;
}

/**
 * Search `settings` (in registration order). `categoryNames` maps category id to its display name,
 * which also counts as searchable text (typing "network" finds every network setting).
 * Results are grouped by category in `categoryOrder`.
 */
export function searchSettings<T extends SearchableSetting>(
	settings: readonly T[],
	query: string,
	categoryOrder: readonly string[],
	categoryNames: Readonly<Record<string, string>> = {},
): CategoryGroup<T>[] {
	const tokens = tokenize(query);
	if (tokens.length === 0) return [];
	const byCategory = new Map<string, SettingMatch<T>[]>();
	for (const s of settings) {
		const catName = (categoryNames[s.category] ?? "").toLowerCase();
		const hay = [s.name, s.desc, ...s.keywords].map((x) => x.toLowerCase());
		const allMatch = tokens.every((t) => catName.includes(t) || hay.some((h) => h.includes(t)));
		if (!allMatch) continue;
		const match: SettingMatch<T> = {
			setting: s,
			nameRanges: findRanges(s.name, tokens),
			descRanges: findRanges(s.desc, tokens),
			matchedKeywords: s.keywords.filter((k) => tokens.some((t) => k.toLowerCase().includes(t))),
		};
		const list = byCategory.get(s.category) ?? [];
		list.push(match);
		byCategory.set(s.category, list);
	}
	const groups: CategoryGroup<T>[] = [];
	for (const c of categoryOrder) {
		const matches = byCategory.get(c);
		if (matches && matches.length > 0) groups.push({ category: c, matches });
	}
	return groups;
}
