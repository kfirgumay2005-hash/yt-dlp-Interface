/**
 * The ```yt-dlp-offline``` code block: an offline copy (separate video + audio files) played in
 * sync. Format:
 *
 *     ```yt-dlp-offline
 *     title: …
 *     video: attachments/….mp4
 *     audio: attachments/….m4a
 *     source: https://www.youtube.com/watch?v=…
 *     ```
 * Pure.
 */

export const OFFLINE_BLOCK = "yt-dlp-offline";

export interface OfflineBlock {
	title: string;
	video: string;
	audio: string;
	source: string;
	/** Optional start / end in seconds. */
	start?: number;
	end?: number;
}

export function parseOfflineBlock(src: string): OfflineBlock {
	const out: OfflineBlock = { title: "", video: "", audio: "", source: "" };
	for (const raw of src.split(/\r?\n/)) {
		const m = raw.match(/^\s*([a-z]+)\s*:\s*(.*?)\s*$/i);
		if (!m) continue;
		const key = m[1].toLowerCase();
		let v = m[2];
		if (/^".*"$/.test(v) || /^'.*'$/.test(v)) v = v.slice(1, -1);
		// Accept [[wikilinks]] and ![[embeds]] as paths too.
		const wl = v.match(/^!?\[\[([^\]|#]+)(?:[|#][^\]]*)?\]\]$/);
		if (wl) v = wl[1];
		if (key === "title" || key === "video" || key === "audio" || key === "source") out[key] = v;
		else if ((key === "start" || key === "end") && /^\d+(?:\.\d+)?$/.test(v)) out[key] = Number(v);
	}
	return out;
}

/** Text for one line value: keep it on one line. */
function oneLine(s: string): string {
	return s.replace(/\r?\n/g, " ").trim();
}

export function renderOfflineBlock(b: OfflineBlock): string {
	const lines = [`title: ${oneLine(b.title)}`, `video: ${oneLine(b.video)}`, `audio: ${oneLine(b.audio)}`, `source: ${oneLine(b.source)}`];
	if (b.start !== undefined) lines.push(`start: ${b.start}`);
	if (b.end !== undefined) lines.push(`end: ${b.end}`);
	return ["```" + OFFLINE_BLOCK, ...lines, "```"].join("\n");
}

/** Pick the video and the audio file of an offline download. */
export function splitOfflineFiles(files: string[]): { video?: string; audio?: string } {
	const video = files.find((f) => /\.video\.[a-z0-9]+$/i.test(f)) ?? files.find((f) => /\.(mp4|webm|mkv|mov)$/i.test(f));
	const audio = files.find((f) => /\.audio\.[a-z0-9]+$/i.test(f)) ?? files.find((f) => /\.(m4a|mp3|opus|ogg|webm|aac)$/i.test(f) && f !== video);
	return { video, audio };
}
