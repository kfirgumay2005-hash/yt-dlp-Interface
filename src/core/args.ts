/**
 * Build yt-dlp argument arrays from a job and its preset. Pure: no I/O, no shell, the URL is
 * always the last argument after "--" so it can never be read as an option.
 */

import { applyMaxHeightToFormat, applyMaxHeightToSort } from "./format.ts";
import type { JobOverrides, SeriesInfo } from "./jobs.ts";
import { canCut, type Container, type Preset } from "./presets.ts";
import { forbiddenArgs, splitArgs } from "./shellwords.ts";
import { sectionArg } from "./timecode.ts";
import { fileNameToTemplate, sanitizeFileName } from "./filenames.ts";

export const FILE_MARK = "YTDLP_FILE:";
export const PROGRESS_MARK = "YTDLP_PROGRESS|";
export const PP_MARK = "YTDLP_PP|";
export const FORMAT_MARK = "YTDLP_FORMAT:";

export interface NetworkOptions {
	proxy: string;
	rateLimit: string;
	retries: number;
	cookiesMode: "off" | "browser" | "file";
	cookiesBrowser: string;
	cookiesProfile: string;
	cookiesFile: string;
	corporateNetwork: boolean;
	extraArgs: string;
}

export interface SubtitleOptions {
	enabled: boolean;
	auto: boolean;
	langs: string;
}

export interface DownloadOptions {
	outputTemplate: string;
	embedMetadata: boolean;
	embedThumbnail: boolean;
	embedChapters: boolean;
	/** Global max height (0 = no limit). */
	maxHeight: number;
	/** Global container for presets that produce video ("" = the preset's own). */
	container: Container;
	keepUploadDate: boolean;
}

export interface BuildInput {
	url: string;
	preset: Preset;
	overrides: JobOverrides;
	series?: SeriesInfo;
	playlist?: { items?: string };
	tempDir: string;
	ffmpegPath?: string;
	denoPath?: string;
	platform: string;
	download: DownloadOptions;
	network: NetworkOptions;
	subtitles: SubtitleOptions;
}

export function networkArgs(n: NetworkOptions): string[] {
	const a: string[] = [];
	if (n.proxy.trim()) a.push("--proxy", n.proxy.trim());
	if (n.rateLimit.trim()) a.push("-r", n.rateLimit.trim());
	if (n.retries > 0) a.push("-R", String(n.retries), "--fragment-retries", String(n.retries));
	if (n.cookiesMode === "browser" && n.cookiesBrowser) {
		a.push("--cookies-from-browser", n.cookiesProfile.trim() ? `${n.cookiesBrowser}:${n.cookiesProfile.trim()}` : n.cookiesBrowser);
	} else if (n.cookiesMode === "file" && n.cookiesFile.trim()) {
		a.push("--cookies", n.cookiesFile.trim());
	}
	if (n.corporateNetwork) a.push("--compat-options", "no-certifi");
	return a;
}

export function toolArgs(ffmpegPath?: string, denoPath?: string): string[] {
	const a: string[] = [];
	if (ffmpegPath) a.push("--ffmpeg-location", ffmpegPath);
	if (denoPath) a.push("--js-runtimes", `deno:${denoPath}`);
	return a;
}

/** Raw user arguments, refusing the few options that would break the plugin's handling. */
export function rawArgs(text: string, where: string): string[] {
	if (!text.trim()) return [];
	const args = splitArgs(text);
	const bad = forbiddenArgs(args);
	if (bad.length > 0) throw new Error(`${where} contains options the plugin can't allow: ${bad.join(", ")}`);
	return args;
}

/** -J info lookup: title, duration, thumbnail, formats, and whether it's a playlist. */
export function buildInfoArgs(url: string, input: Pick<BuildInput, "network" | "ffmpegPath" | "denoPath">, opts: { flat: boolean } = { flat: true }): string[] {
	return [
		"-J",
		...(opts.flat ? ["--flat-playlist"] : []),
		"--no-warnings",
		"--color",
		"no_color",
		...toolArgs(input.ffmpegPath, input.denoPath),
		...networkArgs(input.network),
		...rawArgs(input.network.extraArgs, "Extra arguments"),
		"--",
		url,
	];
}

function effectiveHeight(preset: Preset, o: JobOverrides, global: number): number {
	if (o.maxHeight !== undefined) return o.maxHeight;
	const vals = [preset.maxHeight, preset.kind === "video" ? global : 0].filter((v) => v > 0);
	return vals.length ? Math.min(...vals) : 0;
}

export function effectiveContainer(preset: Preset, o: JobOverrides, global: Container): Container {
	if (o.container) return o.container;
	if (preset.kind === "video" && global && preset.container) return global;
	return preset.container;
}

function thumbnailEmbeddable(container: string, audioFormat: string): boolean {
	if (audioFormat) return ["mp3", "m4a", "opus", "vorbis", "flac", "alac", "aac"].includes(audioFormat);
	return ["mp4", "mkv", "mov", ""].includes(container);
}

export function seriesTemplate(s: SeriesInfo): string {
	const pad = (n: number, w: number) => String(n).padStart(w, "0");
	const name = sanitizeFileName(s.name || "Series").replace(/%/g, "%%");
	const base = `${name} S${pad(s.season, 2)}E${pad(s.episode, Math.max(1, s.padding))}`;
	return `${base}${s.includeTitle ? " - %(title)s" : ""}.%(ext)s`;
}

export function outputTemplate(input: Pick<BuildInput, "download" | "overrides" | "series" | "preset">): string {
	if (input.series) return seriesTemplate(input.series);
	if (input.overrides.fileName?.trim()) return fileNameToTemplate(input.overrides.fileName);
	const t = input.download.outputTemplate.trim() || "%(title)s.%(ext)s";
	return t.includes("%(ext)s") ? t : `${t}.%(ext)s`;
}

export function subtitleArgs(s: SubtitleOptions, langsOverride?: string): string[] {
	const a = ["--write-subs"];
	if (s.auto) a.push("--write-auto-subs");
	a.push("--sub-langs", (langsOverride ?? s.langs).trim() || "en", "--sub-format", "srt/best", "--convert-subs", "srt");
	return a;
}

/**
 * "Save offline": the video and the audio as two separate files (comma in -f downloads both
 * formats), named "<title>.video.mp4" and "<title>.audio.m4a". No merging, so no ffmpeg needed.
 */
export function offlineFormat(height: number): string {
	const h = height > 0 ? `[height<=${height}]` : "";
	return `bv*${h}[ext=mp4]/bv*${h},ba[ext=m4a]/ba`;
}

export const OFFLINE_TEMPLATE = "%(title)s%(height&.video|.audio)s.%(ext)s";

function offlineArgs(input: BuildInput, base: string[]): string[] {
	const a = [...base];
	a.push("-f", offlineFormat(input.overrides.offline!.height), "-P", input.tempDir, "-o", OFFLINE_TEMPLATE);
	if (!input.download.keepUploadDate) a.push("--no-mtime");
	if (input.platform === "win32") a.push("--windows-filenames");
	a.push("--trim-filenames", "180");
	a.push(...rawArgs(input.network.extraArgs, "Extra arguments"));
	a.push("--", input.url);
	return a;
}

/** The full argument list for a download. */
export function buildDownloadArgs(input: BuildInput): string[] {
	const { preset, overrides: o, download: d } = input;
	const a: string[] = [
		"--newline",
		"--color",
		"no_color",
		"--progress",
		"--no-simulate",
		"--print",
		`after_move:${FILE_MARK}%(filepath)s`,
		"--print",
		`before_dl:${FORMAT_MARK}%(format_id)s`,
		"--progress-template",
		`download:${PROGRESS_MARK}%(progress.status)s|%(progress.downloaded_bytes)s|%(progress.total_bytes)s|%(progress.total_bytes_estimate)s|%(progress.speed)s|%(progress.eta)s|%(progress.fragment_index)s|%(progress.fragment_count)s`,
		"--progress-template",
		`postprocess:${PP_MARK}%(progress.status)s|%(progress.postprocessor)s`,
		...toolArgs(input.ffmpegPath, input.denoPath),
	];
	if (input.playlist) {
		a.push("--yes-playlist");
		if (input.playlist.items?.trim()) a.push("-I", input.playlist.items.trim());
	} else {
		a.push("--no-playlist");
	}
	a.push(...networkArgs(input.network));

	if (o.offline) return offlineArgs(input, a);

	const height = effectiveHeight(preset, o, d.maxHeight);
	const container = effectiveContainer(preset, o, d.container);
	const audioFormat = o.audioFormat || preset.audioFormat;
	let embeddable = true;

	switch (preset.kind) {
		case "video":
		case "clip": {
			const fmt = preset.format || (height ? "bv*+ba/b" : "");
			if (fmt) a.push("-f", height ? applyMaxHeightToFormat(fmt, height) : fmt);
			if (preset.formatSort) a.push("-S", height ? applyMaxHeightToSort(preset.formatSort, height) : preset.formatSort);
			else if (height && !fmt) a.push("-S", `res:${height}`);
			if (container) a.push("--merge-output-format", container);
			if (input.subtitles.enabled || o.subtitles) {
				if (o.subtitles !== false) a.push(...subtitleArgs(input.subtitles));
			}
			embeddable = thumbnailEmbeddable(container, "");
			break;
		}
		case "gif": {
			const fmt = preset.format || "bv/b";
			a.push("-f", height ? applyMaxHeightToFormat(fmt, height) : fmt);
			embeddable = false;
			break;
		}
		case "audio": {
			a.push("-f", preset.format || "ba/b", "-x");
			if (audioFormat) a.push("--audio-format", audioFormat);
			if (preset.audioQuality) a.push("--audio-quality", preset.audioQuality);
			embeddable = thumbnailEmbeddable("", audioFormat || "best");
			if (audioFormat === "wav") embeddable = false;
			break;
		}
		case "subtitles":
			a.push("--skip-download", ...subtitleArgs({ ...input.subtitles, auto: input.subtitles.auto }));
			embeddable = false;
			break;
		case "thumbnail":
			a.push("--skip-download", "--write-thumbnail", "--convert-thumbnails", "jpg");
			embeddable = false;
			break;
	}

	// Exact cuts. Audio needs --force-keyframes-at-cuts too: without it yt-dlp leaves a file ffmpeg can't convert.
	if (o.clip && canCut(preset.kind)) a.push("--download-sections", sectionArg(o.clip.start, o.clip.end), "--force-keyframes-at-cuts");

	// yt-dlp writes the whole video's chapters into a cut file. In MP4 they are a track of their own, so players
	// show the full length and get stuck after the cut. --embed-metadata adds chapters too unless told not to.
	const embedChapters = d.embedChapters && !o.clip;
	if (embeddable && preset.kind !== "gif") {
		if (d.embedMetadata) a.push("--embed-metadata");
		a.push(embedChapters ? "--embed-chapters" : "--no-embed-chapters");
		if (d.embedThumbnail) a.push("--embed-thumbnail");
	} else if (d.embedMetadata && preset.kind === "audio" && audioFormat !== "wav") {
		a.push("--embed-metadata");
	}
	if (!d.keepUploadDate) a.push("--no-mtime");

	a.push("-P", input.tempDir, "-o", outputTemplate(input));
	if (input.platform === "win32") a.push("--windows-filenames");
	a.push("--trim-filenames", "180");

	a.push(...rawArgs(preset.extraArgs, `The preset “${preset.name}”`));
	if (o.extraArgs) a.push(...rawArgs(o.extraArgs, "This download's extra arguments"));
	a.push(...rawArgs(input.network.extraArgs, "Extra arguments"));
	a.push("--", input.url);
	return a;
}
