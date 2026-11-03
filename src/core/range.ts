/** Playlist item ranges like yt-dlp's --playlist-items: "1-5,8,10-", "-3" (last three not supported). Pure. */

/**
 * Parse "1-5,8,10-" into 1-based item numbers for a list of `count` items, in the order given,
 * without duplicates. Empty input means all items. Throws on invalid syntax.
 */
export function parseItemRange(spec: string, count: number): number[] {
	const s = spec.replace(/\s+/g, "");
	if (!s) return Array.from({ length: count }, (_, i) => i + 1);
	const out: number[] = [];
	const seen = new Set<number>();
	const add = (n: number) => {
		if (n >= 1 && n <= count && !seen.has(n)) {
			seen.add(n);
			out.push(n);
		}
	};
	for (const part of s.split(",")) {
		if (!part) continue;
		const m = part.match(/^(\d+)?(?:(-|:)(\d+)?)?$/);
		if (!m || (!m[1] && !m[3] && !m[2])) throw new Error(`“${part}” isn't a valid item or range (use e.g. 1-5,8).`);
		if (!m[2]) {
			add(Number(m[1]));
			continue;
		}
		const a = m[1] ? Number(m[1]) : 1;
		const b = m[3] ? Number(m[3]) : count;
		if (a <= b) for (let i = a; i <= b; i++) add(i);
		else for (let i = a; i >= b; i--) add(i);
	}
	return out;
}
