/**
 * Download presets: the built-in ones (anchored on known-working commands) and user presets.
 * A preset is structured (format, sort, container, audio format…) plus a raw-arguments field. Pure.
 */

export type PresetKind = "video" | "audio" | "clip" | "gif" | "subtitles" | "thumbnail";
export type Container = "" | "mp4" | "mkv" | "webm" | "mov";
export type AudioFormat = "" | "mp3" | "wav" | "m4a" | "opus" | "flac" | "aac" | "vorbis" | "alac";

export interface Preset {
	id: string;
	name: string;
	description: string;
	builtIn: boolean;
	kind: PresetKind;
	/** -f */
	format: string;
	/** -S */
	formatSort: string;
	/** --merge-output-format (video kinds) */
	container: Container;
	/** -x --audio-format (audio kind) */
	audioFormat: AudioFormat;
	/** --audio-quality (0 best … 10 worst, or e.g. 192K) */
	audioQuality: string;
	/** Max video height; 0 = no limit. Applied on top of format/sort. */
	maxHeight: number;
	/** Extra raw arguments, split like a terminal command line. */
	extraArgs: string;
}

export const CONTAINERS: Container[] = ["mp4", "mkv", "webm", "mov"];
export const AUDIO_FORMATS: AudioFormat[] = ["mp3", "m4a", "opus", "flac", "wav", "aac", "vorbis", "alac"];
export const HEIGHTS = [2160, 1440, 1080, 720, 480, 360];

function p(x: Partial<Preset> & Pick<Preset, "id" | "name" | "kind">): Preset {
	return {
		description: "",
		builtIn: true,
		format: "",
		formatSort: "",
		container: "",
		audioFormat: "",
		audioQuality: "",
		maxHeight: 0,
		extraArgs: "",
		...x,
	};
}

export const BUILTIN_PRESETS: Preset[] = [
	p({
		id: "mp4-h264",
		name: "MP4 high quality (H.264, most compatible)",
		kind: "video",
		description: "Best quality that plays everywhere: H.264 video and AAC audio in an MP4.",
		formatSort: "vcodec:h264,res,acodec:m4a",
		container: "mp4",
	}),
	p({ id: "best", name: "Best available video", kind: "video", description: "The best video and audio streams, whatever their codec.", format: "bv*+ba/b", container: "mkv" }),
	...HEIGHTS.filter((h) => h !== 360).map((h) =>
		p({
			id: `max-${h}`,
			name: `Max ${h === 2160 ? "4K (2160p)" : `${h}p`}`,
			kind: "video",
			description: `Best video up to ${h} pixels high.`,
			format: `bv*[height<=${h}]+ba/b[height<=${h}]`,
			container: "mp4",
			maxHeight: h,
		}),
	),
	p({ id: "mp3", name: "MP3 high quality", kind: "audio", description: "Audio only, best-quality VBR MP3.", format: "ba", audioFormat: "mp3", audioQuality: "0" }),
	p({ id: "m4a", name: "M4A (AAC)", kind: "audio", description: "Audio only, AAC in M4A; usually no re-encoding.", format: "ba[ext=m4a]/ba", audioFormat: "m4a", audioQuality: "0" }),
	p({ id: "opus", name: "Opus", kind: "audio", description: "Audio only, Opus; small files, great quality.", format: "ba", audioFormat: "opus", audioQuality: "0" }),
	p({ id: "ogg", name: "OGG (Vorbis)", kind: "audio", description: "Audio only, Ogg Vorbis (.ogg).", format: "ba", audioFormat: "vorbis", audioQuality: "0" }),
	p({ id: "flac", name: "FLAC (lossless container)", kind: "audio", description: "Audio only, FLAC.", format: "ba", audioFormat: "flac" }),
	p({ id: "wav", name: "WAV", kind: "audio", description: "Audio only, uncompressed WAV.", format: "ba", audioFormat: "wav" }),
	p({
		id: "clip",
		name: "Clip (time range)",
		kind: "clip",
		description: "Only part of the video, cut at exact times.",
		format: "bv[height<=720]+ba/b[height<=720]",
		container: "mp4",
		maxHeight: 720,
	}),
	p({ id: "gif", name: "GIF", kind: "gif", description: "A part of the video as an animated GIF.", format: "bv[height<=720]/b[height<=720]", maxHeight: 720 }),
	p({ id: "subtitles", name: "Subtitles only", kind: "subtitles", description: "Download only the subtitles as .srt." }),
	p({ id: "thumbnail", name: "Thumbnail only", kind: "thumbnail", description: "Download only the thumbnail image." }),
];

export const DEFAULT_PRESET_ID = "mp4-h264";
export const AUDIO_PRESET_ID = "mp3";

export function builtinPreset(id: string): Preset | undefined {
	return BUILTIN_PRESETS.find((b) => b.id === id);
}

/**
 * Bring a saved preset list up to date: built-ins added by a plugin update appear (unless the user
 * deleted them), unknown fields are dropped and missing fields get defaults.
 */
export function reconcilePresets(saved: unknown, deletedBuiltins: readonly string[]): Preset[] {
	const list: Preset[] = [];
	const seen = new Set<string>();
	if (Array.isArray(saved)) {
		for (const raw of saved) {
			if (!raw || typeof raw !== "object") continue;
			const r = raw as Record<string, unknown>;
			if (typeof r.id !== "string" || typeof r.name !== "string" || seen.has(r.id)) continue;
			const base = builtinPreset(r.id) ?? p({ id: r.id, name: r.name, kind: "video", builtIn: false });
			const merged = { ...base } as unknown as Record<string, unknown>;
			for (const k of Object.keys(base)) if (k in r && typeof r[k] === typeof (base as unknown as Record<string, unknown>)[k]) merged[k] = r[k];
			merged.builtIn = !!builtinPreset(r.id) && r.builtIn !== false;
			list.push(merged as unknown as Preset);
			seen.add(r.id);
		}
	}
	for (const b of BUILTIN_PRESETS) {
		if (!seen.has(b.id) && !deletedBuiltins.includes(b.id)) list.push(structuredClone(b));
	}
	return list;
}

export function newPresetId(existing: readonly Preset[], base = "custom"): string {
	let i = 1;
	while (existing.some((x) => x.id === `${base}-${i}`)) i++;
	return `${base}-${i}`;
}

/** Is this preset's output a video (embeds as video), audio, image, or text? */
export function outputKind(kind: PresetKind): "video" | "audio" | "image" | "text" {
	if (kind === "audio") return "audio";
	if (kind === "gif" || kind === "thumbnail") return "image";
	if (kind === "subtitles") return "text";
	return "video";
}

/** Can only a time range of this preset's output be downloaded? */
export function canCut(kind: PresetKind): boolean {
	return kind !== "subtitles" && kind !== "thumbnail";
}

/** Clip and GIF presets are about a time range, so they need one; for the others it is optional. */
export function needsRange(kind: PresetKind): boolean {
	return kind === "clip" || kind === "gif";
}

/** Which tools a preset needs. */
export function requiredTools(preset: Preset, opts: { subtitlesEmbed: boolean; cut?: boolean }): Array<"yt-dlp" | "ffmpeg"> {
	const needsFfmpeg =
		!!opts.cut ||
		preset.kind === "audio" ||
		preset.kind === "clip" ||
		preset.kind === "gif" ||
		(preset.kind === "video" && (preset.format.includes("+") || preset.format === "" || !!preset.container)) ||
		(preset.kind === "video" && opts.subtitlesEmbed);
	return needsFfmpeg ? ["yt-dlp", "ffmpeg"] : ["yt-dlp"];
}
