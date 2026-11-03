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
];
