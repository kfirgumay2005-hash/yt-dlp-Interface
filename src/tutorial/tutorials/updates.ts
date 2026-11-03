import type { TutorialDef } from "../types.ts";
import { categoryNav, showCategoryList } from "../targets.ts";

export const updatesTutorial: TutorialDef = {
	id: "updates",
	title: "Updates",
	version: 2,
	description: "Keep yt-dlp working: update checks, channels, automatic updates and the update notice.",
	steps: [
		{
			title: "Why updates matter",
			body: "Sites like YouTube change often, and an old yt-dlp stops working with them. New yt-dlp versions come out every few weeks.",
		},
		{
			title: "Updates category",
			body: "Everything about updates lives here.",
			prepare: showCategoryList("updates"),
			target: categoryNav("updates"),
		},
		{
			title: "Check now",
			body: "See which version you have and whether a newer one exists for yt-dlp, ffmpeg and deno. Press Check now to ask GitHub right away.",
			prepare: (p) => p.openSettings({ category: "updates" }),
			target: '[data-ytdlp-setting="updates-check-now"]',
		},
		{
			title: "Update channel",
			body: "Stable is right for almost everyone. If a site just broke and the fix isn't released yet, Nightly usually has it.",
			prepare: (p) => p.openSettings({ category: "updates" }),
			target: '[data-ytdlp-setting="ytDlpChannel"]',
		},
		{
			title: "Automatic updates",
			body: "Turn this on and the plugin updates its own yt-dlp quietly before your next download, then tells you.",
			prepare: (p) => p.openSettings({ category: "updates" }),
			target: '[data-ytdlp-setting="autoUpdateYtDlp"]',
		},
		{
			title: "The update notice",
			body: "With this on, starting a download while a newer yt-dlp exists shows a small notice: Update now, Later, or Skip this version. Your download starts either way.",
			prepare: (p) => p.openSettings({ category: "updates" }),
			target: '[data-ytdlp-setting="notifyBeforeDownload"]',
		},
		{
			title: "Your own yt-dlp",
			body: "If you use your own yt-dlp.exe (or one from winget or pip), Update uses the right method for it and asks first. The plugin never replaces it silently.",
		},
	],
};
