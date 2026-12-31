/** ffmpeg argument arrays for the plugin's own post-processing (GIF, subtitle embedding). Pure. */

import { iso6392 } from "./srt.ts";

/**
 * The known-working GIF command, with fps and width as parameters:
 * (`seek`: optional input options such as -ss / -t)
 * ffmpeg -i clip.mp4 -vf "fps=15,scale=480:-1:flags=lanczos,split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse" output.gif
 */
export function gifArgs(input: string, output: string, fps: number, width: number, seek: readonly string[] = []): string[] {
	const f = Math.min(50, Math.max(1, Math.round(fps)));
	const w = Math.min(1920, Math.max(16, Math.round(width)));
	return [
		"-hide_banner",
		"-nostdin",
		"-y",
		...seek,
		"-i",
		input,
		"-vf",
		`fps=${f},scale=${w}:-1:flags=lanczos,split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse`,
		"-loop",
		"0",
		output,
	];
}

export interface SubtitleTrack {
	path: string;
	lang: string | null;
}

/**
 * Add subtitle tracks to a video without re-encoding (-c copy). MP4 needs mov_text, MKV keeps SRT.
 * Existing subtitle streams of the video are kept.
 */
export function embedSubtitlesArgs(video: string, subs: SubtitleTrack[], output: string, container: "mp4" | "mkv" | "mov", existingSubtitleStreams = 0): string[] {
	const a = ["-hide_banner", "-nostdin", "-y", "-i", video];
	for (const s of subs) a.push("-i", s.path);
	a.push("-map", "0");
	subs.forEach((_s, i) => a.push("-map", String(i + 1)));
	a.push("-c", "copy", "-c:s", container === "mkv" ? "srt" : "mov_text");
	// The new streams come after the video's own subtitle streams.
	subs.forEach((s, i) => {
		const n = existingSubtitleStreams + i;
		if (s.lang) a.push(`-metadata:s:s:${n}`, `language=${iso6392(s.lang)}`);
		a.push(`-metadata:s:s:${n}`, `title=${s.lang ? s.lang : "Subtitles"}${/auto|orig/i.test(s.path) ? " (auto)" : ""}`);
	});
	if (container !== "mkv") a.push("-movflags", "+faststart");
	a.push(output);
	return a;
}

export function containerOf(file: string): "mp4" | "mkv" | "mov" | "webm" | "other" {
	const m = file.toLowerCase().match(/\.([a-z0-9]+)$/);
	const ext = m?.[1] ?? "";
	if (ext === "mp4" || ext === "m4v") return "mp4";
	if (ext === "mkv") return "mkv";
	if (ext === "mov") return "mov";
	if (ext === "webm") return "webm";
	return "other";
}
