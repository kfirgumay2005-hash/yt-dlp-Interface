import type { TutorialDef } from "../types.ts";
import { categoryNav, showCategoryList } from "../targets.ts";

export const subtitlesTutorial: TutorialDef = {
	id: "subtitles",
	title: "Subtitles",
	version: 2,
	description: "Download subtitles in your languages, clean up YouTube's auto-captions and embed them in the video.",
	steps: [
		{
			title: "Subtitles settings",
			body: "Everything about subtitles is in this category.",
			prepare: showCategoryList("subtitles"),
			target: categoryNav("subtitles"),
		},
		{
			title: "Turn them on",
			body: "Download subtitles with every video. You can still switch them on or off for a single download in the panel or the options dialog.",
			prepare: (p) => p.openSettings({ category: "subtitles" }),
			target: '[data-ytdlp-setting="subtitlesEnabled"]',
		},
		{
			title: "Languages",
			body: "Your languages in order, separated by commas — for example he,en.",
			prepare: (p) => p.openSettings({ category: "subtitles" }),
			target: '[data-ytdlp-setting="subtitleLangs"]',
		},
		{
			title: "Auto-generated captions",
			body: "Many videos only have YouTube's automatic captions. Include them here.",
			prepare: (p) => p.openSettings({ category: "subtitles" }),
			target: '[data-ytdlp-setting="subtitlesAuto"]',
		},
		{
			title: "Clean, readable blocks",
			body: "Automatic captions repeat every line as it scrolls. The plugin rewrites them into clean blocks of at most two lines, without overlaps. Proper subtitles are left as they are.",
			prepare: (p) => p.openSettings({ category: "subtitles" }),
			target: '[data-ytdlp-setting="subtitlesCleanup"]',
		},
		{
			title: "Inside the video",
			body: "Subtitles are added as tracks inside MP4 and MKV files, so any player can switch them on. Turn on “Keep .srt” to also keep the files. WebM always keeps .srt files.",
			prepare: (p) => p.openSettings({ category: "subtitles" }),
			target: '[data-ytdlp-setting="embedSubtitles"]',
		},
		{
			title: "Subtitles only",
			body: "Need just the text? The preset “Subtitles only” downloads the .srt without the video.",
		},
	],
};
