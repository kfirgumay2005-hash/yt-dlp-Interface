/**
 * Converting and cutting local files with ffmpeg: which formats a file can become, and the ffmpeg
 * arguments for each conversion. Pure.
 */

import { gifArgs } from "./ffmpegArgs.ts";
import type { ClipRange } from "./jobs.ts";

export type MediaKind = "video" | "audio" | "image" | "subtitle";
export type Quality = "high" | "medium" | "small";

export interface ConvertFormat {
	id: string;
	/** File extension, without the dot. */
	ext: string;
	label: string;
	kind: MediaKind;
}

export const FORMATS: readonly ConvertFormat[] = [
	{ id: "mp4", ext: "mp4", label: "MP4", kind: "video" },
	{ id: "mkv", ext: "mkv", label: "MKV", kind: "video" },
	{ id: "webm", ext: "webm", label: "WebM", kind: "video" },
	{ id: "mov", ext: "mov", label: "MOV", kind: "video" },
	{ id: "avi", ext: "avi", label: "AVI", kind: "video" },
	{ id: "wmv", ext: "wmv", label: "WMV", kind: "video" },
	{ id: "ts", ext: "ts", label: "TS", kind: "video" },
	{ id: "mp3", ext: "mp3", label: "MP3", kind: "audio" },
	{ id: "m4a", ext: "m4a", label: "M4A (AAC)", kind: "audio" },
	{ id: "aac", ext: "aac", label: "AAC", kind: "audio" },
	{ id: "opus", ext: "opus", label: "Opus", kind: "audio" },
	{ id: "ogg", ext: "ogg", label: "OGG (Vorbis)", kind: "audio" },
	{ id: "flac", ext: "flac", label: "FLAC (lossless)", kind: "audio" },
	{ id: "alac", ext: "m4a", label: "ALAC (lossless M4A)", kind: "audio" },
	{ id: "wav", ext: "wav", label: "WAV", kind: "audio" },
	{ id: "aiff", ext: "aiff", label: "AIFF", kind: "audio" },
	{ id: "wma", ext: "wma", label: "WMA", kind: "audio" },
	{ id: "gif", ext: "gif", label: "GIF", kind: "image" },
	{ id: "jpg", ext: "jpg", label: "JPG", kind: "image" },
	{ id: "png", ext: "png", label: "PNG", kind: "image" },
	{ id: "webp", ext: "webp", label: "WebP", kind: "image" },
	{ id: "bmp", ext: "bmp", label: "BMP", kind: "image" },
	{ id: "tiff", ext: "tiff", label: "TIFF", kind: "image" },
	{ id: "srt", ext: "srt", label: "SRT", kind: "subtitle" },
	{ id: "vtt", ext: "vtt", label: "VTT", kind: "subtitle" },
	{ id: "ass", ext: "ass", label: "ASS", kind: "subtitle" },
];

const INPUTS: Record<MediaKind, readonly string[]> = {
	video: ["mp4", "m4v", "mkv", "webm", "mov", "avi", "wmv", "ts", "m2ts", "mts", "flv", "mpg", "mpeg", "3gp", "ogv", "vob"],
	audio: ["mp3", "m4a", "m4b", "aac", "opus", "ogg", "oga", "flac", "wav", "aiff", "aif", "wma", "ac3", "mka", "amr"],
	image: ["gif", "jpg", "jpeg", "png", "webp", "bmp", "tif", "tiff", "avif"],
	subtitle: ["srt", "vtt", "ass", "ssa"],
};

/** Every extension the converter can open. */
export const INPUT_EXTENSIONS: readonly string[] = Object.values(INPUTS).flat();

export function extensionOf(file: string): string {
	return file.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? "";
}

/** What a file is, from its extension; null when the converter can't open it. */
export function mediaKind(file: string): MediaKind | null {
	const ext = extensionOf(file);
	for (const [kind, exts] of Object.entries(INPUTS)) if (exts.includes(ext)) return kind as MediaKind;
	return null;
}

export function formatById(id: string): ConvertFormat | undefined {
	return FORMATS.find((f) => f.id === id);
}

/** Audio becomes a video with its cover art (or a black picture), so only common containers. */
const AUDIO_TO_VIDEO = ["mp4", "mkv", "webm", "mov", "avi"];

/** The formats one file can become. */
export function targetsFor(file: string): ConvertFormat[] {
	const kind = mediaKind(file);
	switch (kind) {
		case "video":
			return FORMATS.filter((f) => f.kind !== "subtitle");
		case "audio":
			return FORMATS.filter((f) => f.kind === "audio" || AUDIO_TO_VIDEO.includes(f.id));
		case "image":
			return FORMATS.filter((f) => f.kind === "image" || (f.kind === "video" && extensionOf(file) === "gif"));
		case "subtitle":
			return FORMATS.filter((f) => f.kind === "subtitle");
		default:
			return [];
	}
}

/** The formats every one of the files can become. */
export function commonTargets(files: readonly string[]): ConvertFormat[] {
	if (files.length === 0) return [];
	const lists = files.map((f) => new Set(targetsFor(f).map((t) => t.id)));
	return FORMATS.filter((f) => lists.every((l) => l.has(f.id)));
}

/** One picture out of a video or GIF: only the start time matters. */
export function isStill(target: ConvertFormat): boolean {
	return target.kind === "image" && target.id !== "gif";
}

/** Can a time range be applied to this file? (Still images have no time.) */
export function hasTime(file: string): boolean {
	const kind = mediaKind(file);
	return kind === "video" || kind === "audio" || kind === "subtitle" || extensionOf(file) === "gif";
}

/** What ffprobe says about a file. */
export interface ProbeInfo {
	duration: number | null;
	videoCodec: string | null;
	audioCodec: string | null;
	audioChannels: number;
	/** Cover art stream that can be copied (JPEG or PNG), else null. */
	coverIndex: number | null;
	/** Codecs of the subtitle streams. */
	subtitles: string[];
}

export function parseProbe(json: unknown): ProbeInfo {
	const j = (json ?? {}) as { streams?: Array<Record<string, unknown>>; format?: { duration?: string } };
	const out: ProbeInfo = { duration: null, videoCodec: null, audioCodec: null, audioChannels: 0, coverIndex: null, subtitles: [] };
	const d = Number(j.format?.duration);
	if (Number.isFinite(d) && d > 0) out.duration = d;
	for (const s of Array.isArray(j.streams) ? j.streams : []) {
		const codec = typeof s.codec_name === "string" ? s.codec_name : "";
		if (s.codec_type === "video") {
			const cover = (s.disposition as { attached_pic?: number } | undefined)?.attached_pic === 1;
			if (!cover) out.videoCodec ??= codec;
			else if (out.coverIndex === null && (codec === "mjpeg" || codec === "png")) out.coverIndex = Number(s.index);
		} else if (s.codec_type === "audio" && out.audioCodec === null) {
			out.audioCodec = codec;
			out.audioChannels = Number(s.channels) || 0;
		} else if (s.codec_type === "subtitle") out.subtitles.push(codec);
	}
	return out;
}

export interface ConvertOptions {
	target: ConvertFormat;
	quality: Quality;
	/** null = the whole file. */
	range: ClipRange | null;
	/** null when ffprobe is missing: everything is re-encoded. */
	info: ProbeInfo | null;
	gif: { fps: number; width: number };
}

/** Same format, whole file, original quality: the result would be a plain copy. */
export function isNoOp(file: string, o: Pick<ConvertOptions, "target" | "quality" | "range">): boolean {
	const same = extensionOf(file).replace("jpeg", "jpg").replace(/^tif$/, "tiff") === o.target.ext && o.target.id !== "alac";
	return same && !o.range && o.quality === "high" && o.target.id !== "gif";
}

const pick = <T>(q: Quality, high: T, medium: T, small: T): T => (q === "high" ? high : q === "medium" ? medium : small);

/** Streams a container can hold without re-encoding (and that common players accept). */
const COPY_VIDEO: Record<string, readonly string[]> = {
	mp4: ["h264", "hevc", "av1"],
	mov: ["h264", "hevc"],
	webm: ["vp8", "vp9", "av1"],
	ts: ["h264", "hevc"],
	mkv: ["h264", "hevc", "av1", "vp8", "vp9", "mpeg4", "mpeg2video"],
};
const COPY_AUDIO: Record<string, readonly string[]> = {
	mp4: ["aac"],
	mov: ["aac"],
	webm: ["opus", "vorbis"],
	ts: ["aac", "mp3"],
	mkv: ["aac", "mp3", "opus", "vorbis", "flac", "ac3", "eac3"],
	mp3: ["mp3"],
	m4a: ["aac"],
	aac: ["aac"],
	opus: ["opus"],
	ogg: ["vorbis"],
	flac: ["flac"],
};
const TEXT_SUBTITLES = ["subrip", "ass", "ssa", "mov_text", "webvtt", "text"];

const EVEN = "scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p";

function videoEncoder(id: string, q: Quality): string[] {
	if (id === "webm") return ["-c:v", "libvpx-vp9", "-crf", pick(q, "26", "33", "40"), "-b:v", "0", "-deadline", "good", "-cpu-used", "4", "-row-mt", "1"];
	if (id === "avi") return ["-c:v", "mpeg4", "-vtag", "xvid", "-q:v", pick(q, "3", "5", "9")];
	if (id === "wmv") return ["-c:v", "wmv2", "-q:v", pick(q, "3", "5", "9")];
	return ["-c:v", "libx264", "-preset", "medium", "-crf", pick(q, "18", "23", "28")];
}

function audioEncoder(id: string, q: Quality, channels: number): string[] {
	const stereo = channels > 2 ? ["-ac", "2"] : [];
	switch (id) {
		case "mp3":
		case "avi":
			return ["-c:a", "libmp3lame", ...pick(q, ["-q:a", "0"], ["-b:a", "192k"], ["-b:a", "96k"]), ...stereo];
		case "webm":
		case "opus":
			return ["-c:a", "libopus", "-b:a", pick(q, "192k", "128k", "64k"), ...stereo];
		case "ogg":
			return ["-c:a", "libvorbis", "-q:a", pick(q, "8", "5", "2")];
		case "wma":
		case "wmv":
			// WMA stops at 48 kHz.
			return ["-ar", "44100", "-c:a", "wmav2", "-b:a", pick(q, "192k", "128k", "96k"), ...stereo];
		case "flac":
			return ["-c:a", "flac"];
		case "alac":
			return ["-c:a", "alac"];
		case "wav":
			return ["-c:a", "pcm_s16le"];
		case "aiff":
			return ["-c:a", "pcm_s16be"];
		default:
			return ["-c:a", "aac", "-b:a", pick(q, "256k", "160k", "96k")];
	}
}

function subtitleArgs(id: string, info: ProbeInfo | null, cut: boolean): string[] {
	const codec = id === "mp4" || id === "mov" ? "mov_text" : id === "mkv" ? "srt" : id === "webm" ? "webvtt" : "";
	if (!codec || !info?.subtitles.length || !info.subtitles.every((s) => TEXT_SUBTITLES.includes(s))) return [];
	// A line that starts before the cut has a negative time, which would delay the whole file: drop it.
	return ["-map", "0:s?", "-c:s", codec, ...(cut ? ["-bsf:s", "noise=drop=lt(pts\\,0)"] : [])];
}

/** ffmpeg arguments that turn `input` into `output`. (Subtitle files are cut with `cutSrt`, not here.) */
export function convertArgs(input: string, output: string, o: ConvertOptions): string[] {
	const { target, quality, range, info } = o;
	const kind = mediaKind(input);
	const time: string[] = [];
	if (range && hasTime(input) && kind !== "subtitle") {
		if (range.start > 0) time.push("-ss", String(range.start));
		if (range.end !== null && !isStill(target)) time.push("-t", String(Math.round((range.end - range.start) * 1000) / 1000));
	}
	// The length again, for the output: an input -t doesn't cut chapters, and in MP4 they'd make the file look longer.
	const length = time.includes("-t") ? time.slice(-2) : [];
	const progress = ["-progress", "pipe:1", "-nostats"];
	const head = ["-hide_banner", "-nostdin", "-y", ...progress, ...time, "-i", input];
	const faststart = ["mp4", "mov", "m4a"].includes(target.ext) ? ["-movflags", "+faststart"] : [];
	const mayCopy = quality === "high" && !range;
	const copies = (table: Record<string, readonly string[]>, codec: string | null | undefined) => mayCopy && !!codec && !!table[target.id]?.includes(codec);

	if (target.kind === "subtitle") return [...head, output];

	if (target.id === "gif") {
		if (kind === "video") return [...progress, ...gifArgs(input, output, o.gif.fps, o.gif.width, time)];
		return [...head, "-vf", "split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse", "-loop", "0", output];
	}

	if (target.kind === "image") {
		if (target.id === "webp") {
			const animated = extensionOf(input) === "gif";
			const enc = ["-c:v", animated ? "libwebp_anim" : "libwebp", "-quality", pick(quality, "92", "80", "60")];
			return [...head, "-map", "0:v:0", ...enc, ...(animated ? ["-loop", "0"] : ["-frames:v", "1", "-update", "1"]), output];
		}
		const still = ["-frames:v", "1", "-update", "1", output];
		if (target.id === "jpg" || target.id === "bmp") {
			// These have no transparency: put the picture on white.
			const white = `[0:v:0]format=rgba,split[a][b];[a]drawbox=c=white:t=fill:replace=1[w];[w][b]overlay=format=auto,format=${target.id === "jpg" ? "yuvj420p" : "bgr24"}[v]`;
			return [...head, "-filter_complex", white, "-map", "[v]", ...(target.id === "jpg" ? ["-q:v", pick(quality, "2", "5", "12")] : []), ...still];
		}
		return [...head, "-map", "0:v:0", ...still];
	}

	if (target.kind === "audio") {
		const audio = copies(COPY_AUDIO, info?.audioCodec) ? ["-c:a", "copy"] : audioEncoder(target.id, quality, info?.audioChannels ?? 0);
		const cover = info?.coverIndex != null && ["mp3", "m4a", "alac", "flac"].includes(target.id) ? ["-map", `0:${info.coverIndex}`, "-c:v", "copy", "-disposition:v:0", "attached_pic"] : [];
		return [...head, "-map", "0:a:0", ...cover, ...audio, ...(target.id === "mp3" ? ["-id3v2_version", "3"] : []), ...length, ...faststart, output];
	}

	const audio = copies(COPY_AUDIO, info?.audioCodec) ? ["-c:a", "copy"] : audioEncoder(target.id, quality, info?.audioChannels ?? 0);
	if (kind === "audio") {
		// A video needs a picture: the cover art on black, or just black.
		const canvas = ["-f", "lavfi", "-i", "color=c=black:s=1280x720:r=10"];
		const picture =
			info?.coverIndex != null
				? `[0:${info.coverIndex}]scale=1280:720:force_original_aspect_ratio=decrease[c];[1:v][c]overlay=(W-w)/2:(H-h)/2:eof_action=repeat,format=yuv420p[v]`
				: "[1:v]format=yuv420p[v]";
		const total = info?.duration ? Math.min(info.duration, range?.end ?? Infinity) - (range?.start ?? 0) : null;
		const stop = total !== null && total > 0 ? ["-t", String(Math.round(total * 1000) / 1000)] : ["-shortest", ...length];
		return [...head, ...canvas, "-filter_complex", picture, "-map", "[v]", "-map", "0:a:0", ...videoEncoder(target.id, quality), ...audio, ...stop, ...faststart, output];
	}
	const copyVideo = copies(COPY_VIDEO, info?.videoCodec);
	const video = copyVideo
		? ["-c:v", "copy", ...(info?.videoCodec === "hevc" && (target.id === "mp4" || target.id === "mov") ? ["-tag:v", "hvc1"] : [])]
		: ["-vf", EVEN, ...videoEncoder(target.id, quality)];
	// "V" is video without cover art.
	return [...head, "-map", "0:V:0", "-map", "0:a:0?", ...subtitleArgs(target.id, info, !!range), ...video, ...audio, ...length, ...faststart, output];
}

/** Seconds written so far, from a line of ffmpeg's -progress output. */
export function parseConvertProgress(line: string): number | null {
	const m = line.match(/^out_time_us=(\d+)/);
	return m ? Number(m[1]) / 1e6 : null;
}

/** How long the result will be, for the progress bar. */
export function outputDuration(info: ProbeInfo | null, range: ClipRange | null): number | null {
	const end = Math.min(info?.duration ?? Infinity, range?.end ?? Infinity);
	const d = end - (range?.start ?? 0);
	return Number.isFinite(d) && d > 0 ? d : null;
}

/** Name of the new file: the same name with the new extension, and "(cut)" when only a part was kept. */
export function outputName(inputName: string, target: ConvertFormat, range: ClipRange | null): string {
	const base = inputName.replace(/\.[^.]+$/, "") || inputName;
	return `${base}${range && !isStill(target) ? " (cut)" : ""}.${target.ext}`;
}
