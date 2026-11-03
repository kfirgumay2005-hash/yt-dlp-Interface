/**
 * Finding and understanding links: raw URLs, Markdown links and embeds, YouTube URL forms,
 * and "is this a video site". Pure.
 */

export type LinkKind = "raw" | "markdown" | "embed" | "angle" | "wiki";

export interface FoundLink {
	url: string;
	/** Link text for Markdown links/embeds ("" for raw URLs). */
	text: string;
	kind: LinkKind;
	/** Character offsets of the whole link syntax within the searched text. */
	start: number;
	end: number;
}

const TRAILING = /[).,;:!?\]'"’”»>]+$/;

/** Strip punctuation that usually follows a URL in prose, keeping balanced parentheses. */
export function trimUrl(raw: string): string {
	let url = raw;
	for (;;) {
		const m = url.match(TRAILING);
		if (!m) break;
		const last = url[url.length - 1];
		if (last === ")" && (url.match(/\(/g)?.length ?? 0) >= (url.match(/\)/g)?.length ?? 0)) break;
		url = url.slice(0, -1);
	}
	return url;
}

export function isHttpUrl(s: string): boolean {
	try {
		const u = new URL(s);
		return (u.protocol === "http:" || u.protocol === "https:") && !!u.hostname;
	} catch {
		return false;
	}
}

/** Every link in a text, in order: embeds, Markdown links, <angle> links and raw URLs. */
export function findLinks(text: string): FoundLink[] {
	const out: FoundLink[] = [];
	const taken: Array<[number, number]> = [];
	const overlaps = (s: number, e: number) => taken.some(([a, b]) => s < b && e > a);
	const md = /(!?)\[((?:[^\]\\]|\\.)*)\]\(\s*<?(https?:\/\/[^\s)>]+(?:\([^\s)]*\)[^\s)>]*)*)>?(?:\s+"[^"]*")?\s*\)/g;
	for (const m of text.matchAll(md)) {
		const s = m.index!;
		const e = s + m[0].length;
		out.push({ url: m[3], text: m[2], kind: m[1] ? "embed" : "markdown", start: s, end: e });
		taken.push([s, e]);
	}
	for (const m of text.matchAll(/<(https?:\/\/[^\s>]+)>/g)) {
		const s = m.index!;
		const e = s + m[0].length;
		if (overlaps(s, e)) continue;
		out.push({ url: m[1], text: "", kind: "angle", start: s, end: e });
		taken.push([s, e]);
	}
	for (const m of text.matchAll(/https?:\/\/[^\s<>"'`\]\[]+/g)) {
		const s = m.index!;
		const url = trimUrl(m[0]);
		const e = s + url.length;
		if (overlaps(s, e)) continue;
		if (!isHttpUrl(url)) continue;
		out.push({ url, text: "", kind: "raw", start: s, end: e });
		taken.push([s, e]);
	}
	return out.sort((a, b) => a.start - b.start);
}

/** URLs from a pasted block: one per line, or any links found in it. Duplicates removed. */
export function extractUrls(text: string): string[] {
	const seen = new Set<string>();
	const out: string[] = [];
	for (const l of findLinks(text)) {
		if (seen.has(l.url)) continue;
		seen.add(l.url);
		out.push(l.url);
	}
	return out;
}

/** The link at a character position in a line (cursor or right-click position). */
export function linkAt(line: string, ch: number): FoundLink | null {
	for (const l of findLinks(line)) if (ch >= l.start && ch <= l.end) return l;
	return null;
}

const YT_HOSTS = /^(?:www\.|m\.|music\.)?(?:youtube\.com|youtube-nocookie\.com)$/i;

export interface YouTubeRef {
	videoId?: string;
	playlistId?: string;
	kind: "watch" | "short" | "live" | "embed" | "playlist" | "channel" | "other";
	/** t= / start= in seconds (also handles 1h2m3s). */
	start?: number;
	end?: number;
}

function parseT(v: string | null): number | undefined {
	if (!v) return undefined;
	if (/^\d+$/.test(v)) return Number(v);
	const m = v.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/);
	if (!m || (!m[1] && !m[2] && !m[3])) return undefined;
	return Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
}

/** Understand all YouTube URL forms: watch, youtu.be, shorts, live, embed, music, playlist, channel. */
export function parseYouTube(url: string): YouTubeRef | null {
	let u: URL;
	try {
		u = new URL(url);
	} catch {
		return null;
	}
	const host = u.hostname.toLowerCase();
	const params = u.searchParams;
	const hashParams = new URLSearchParams(u.hash.replace(/^#/, ""));
	const start = parseT(params.get("t") ?? params.get("start") ?? hashParams.get("t"));
	const end = parseT(params.get("end"));
	const id = (s: string | undefined | null) => (s && /^[\w-]{11}$/.test(s) ? s : undefined);
	if (host === "youtu.be") {
		const vid = id(u.pathname.slice(1).split("/")[0]);
		return vid ? { videoId: vid, playlistId: params.get("list") ?? undefined, kind: "watch", start, end } : null;
	}
	if (!YT_HOSTS.test(host)) return null;
	const seg = u.pathname.split("/").filter(Boolean);
	const list = params.get("list") ?? undefined;
	if (seg[0] === "watch") return { videoId: id(params.get("v")), playlistId: list, kind: "watch", start, end };
	if (seg[0] === "shorts") return { videoId: id(seg[1]), kind: "short", start, end };
	if (seg[0] === "live") return { videoId: id(seg[1]), kind: "live", start, end };
	if (seg[0] === "embed" || seg[0] === "v" || seg[0] === "e") return { videoId: id(seg[1]), playlistId: list, kind: "embed", start, end };
	if (seg[0] === "playlist") return list ? { playlistId: list, kind: "playlist" } : null;
	if (seg[0]?.startsWith("@") || seg[0] === "channel" || seg[0] === "c" || seg[0] === "user") return { kind: "channel" };
	return { kind: "other" };
}

export function isYouTube(url: string): boolean {
	return parseYouTube(url) !== null;
}

/** A single YouTube video (not a playlist/channel page). */
export function isYouTubeVideo(url: string): boolean {
	const r = parseYouTube(url);
	return !!r?.videoId;
}

export function youTubeWatchUrl(videoId: string, start?: number): string {
	return `https://www.youtube.com/watch?v=${videoId}${start ? `&t=${Math.floor(start)}s` : ""}`;
}

export const DEFAULT_VIDEO_SITES = [
	"youtube.com",
	"youtu.be",
	"youtube-nocookie.com",
	"vimeo.com",
	"x.com",
	"twitter.com",
	"tiktok.com",
	"instagram.com",
	"twitch.tv",
	"soundcloud.com",
	"facebook.com",
	"fb.watch",
	"reddit.com",
	"v.redd.it",
	"dailymotion.com",
	"bilibili.com",
	"bandcamp.com",
	"rumble.com",
	"streamable.com",
	"archive.org",
	"ted.com",
	"nicovideo.jp",
	"mixcloud.com",
	"kick.com",
];

export function hostOf(url: string): string | null {
	try {
		return new URL(url).hostname.toLowerCase().replace(/\.$/, "");
	} catch {
		return null;
	}
}

/** Does the URL's host equal or end with one of `sites` ("youtube.com" matches "m.youtube.com")? */
export function matchesSite(url: string, sites: readonly string[]): boolean {
	const host = hostOf(url);
	if (!host) return false;
	return sites.some((raw) => {
		const s = raw.trim().toLowerCase().replace(/^\*?\./, "");
		return s && (host === s || host.endsWith(`.${s}`));
	});
}
