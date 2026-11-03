/** Format-selector helpers (yt-dlp -f / -S). Pure. */

const VIDEO_SELECTORS = /^(bv\*?|bestvideo\*?|b\*?|best\*?|bv\*?\.\d+|w\*?|worst\*?|wv\*?)$/;

/**
 * Add `[height<=H]` to every video-capable selector of a format string, replacing an existing
 * height limit. "bv*+ba/b" -> "bv*[height<=720]+ba/b[height<=720]". Empty format gets the default.
 */
export function applyMaxHeightToFormat(format: string, height: number): string {
	const f = format.trim() || "bv*+ba/b";
	if (!height) return f;
	return f
		.split("/")
		.map((alt) =>
			alt
				.split("+")
				.map((part) => {
					const m = part.match(/^([^[\]]+)((?:\[[^\]]*\])*)$/);
					if (!m) return part;
					const [, sel, filters] = m;
					if (!VIDEO_SELECTORS.test(sel) && !/^\d+$/.test(sel)) return part;
					if (/^\d+$/.test(sel)) return part; // explicit format id: leave alone
					const kept = filters.replace(/\[height\s*(?:<=|<|=)\s*\d+\]/g, "");
					return `${sel}${kept}[height<=${height}]`;
				})
				.join("+"),
		)
		.join("/");
}

/** Put a height cap into a -S sort string: "vcodec:h264,res,acodec:m4a" -> "vcodec:h264,res:720,acodec:m4a". */
export function applyMaxHeightToSort(sort: string, height: number): string {
	if (!height) return sort;
	const parts = sort
		.split(",")
		.map((s) => s.trim())
		.filter(Boolean);
	const i = parts.findIndex((s) => /^[+]?res(?::\d+)?$/.test(s));
	if (i >= 0) parts[i] = `res:${height}`;
	else parts.unshift(`res:${height}`);
	return parts.join(",");
}

/** Number of streams a format id string will download ("137+140" -> 2). */
export function countFormatParts(formatIds: string): number {
	return formatIds.split("+").filter((s) => s.trim()).length || 1;
}
