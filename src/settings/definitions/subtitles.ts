import { text, toggle } from "../controls.ts";
import type { SettingDef } from "../registry.ts";

export const subtitleSettings: SettingDef[] = [
	toggle("subtitlesEnabled", {
		category: "subtitles",
		name: "Download subtitles",
		desc: "Download subtitles with every video (you can still switch it per download).",
		keywords: ["subtitles", "captions", "srt", "cc", "subs"],
	}),
	toggle("subtitlesAuto", {
		category: "subtitles",
		name: "Include auto-generated subtitles",
		desc: "Use YouTube's automatic captions when there are no subtitles written by a person.",
		keywords: ["automatic", "auto", "captions", "generated", "asr"],
	}),
	text("subtitleLangs", {
		category: "subtitles",
		name: "Languages",
		desc: "Comma-separated language codes, in order of preference. Example: he,en. Use “all” for every language, or patterns like en.* for all English variants.",
		keywords: ["language", "lang", "hebrew", "english", "he", "en", "locale"],
		placeholder: "en",
		validate: (v) => (/^[\w.*,\-+ ]*$/.test(v) ? null : "Use language codes separated by commas, e.g. he,en"),
	}),
	toggle("subtitlesCleanup", {
		category: "subtitles",
		name: "Clean up auto-generated captions",
		desc: "YouTube's automatic captions repeat each line as it scrolls. Rewrite them into clean blocks of at most two lines, without overlaps or repeats. Subtitles that are already clean are not touched.",
		keywords: ["rolling", "cleanup", "duplicate", "repeat", "overlap", "auto captions", "fix"],
	}),
	toggle("embedSubtitles", {
		category: "subtitles",
		name: "Embed subtitles in the video",
		desc: "Add the subtitles as tracks inside MP4 and MKV files (no re-encoding), so any player can show them. WebM files keep separate .srt files.",
		keywords: ["embed", "track", "mov_text", "mkv", "mp4", "inside"],
	}),
	toggle("keepSrt", {
		category: "subtitles",
		name: "Keep .srt next to the video",
		desc: "Also keep the (cleaned) .srt files after embedding them.",
		keywords: ["srt", "keep", "file", "separate", "sidecar"],
	}),
];
