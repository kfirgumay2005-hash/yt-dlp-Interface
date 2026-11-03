import type { TutorialDef } from "../types.ts";

export const welcomeTutorial: TutorialDef = {
	id: "welcome",
	title: "Welcome & setup",
	version: 2,
	firstRun: true,
	description: "Where the tools live, how to use your own yt-dlp.exe, and where to find everything else.",
	steps: [
		{
			title: "Welcome to yt-dlp interface",
			body: "This plugin downloads video and audio from YouTube and many other sites, using the yt-dlp program. This short tour shows where the important things are. You can leave at any time with Skip.",
		},
		{
			title: "Settings are grouped",
			body: "Settings are split into categories on the left. Tools is where yt-dlp, ffmpeg, deno and Python are set up.",
			prepare: (p) => p.openSettings({ category: "tools" }),
			target: '[data-ytdlp-category-nav="tools"]',
		},
		{
			title: "Is yt-dlp installed?",
			body: "Each tool shows whether it was found, where it is, and which version it is.",
			prepare: (p) => p.openSettings({ category: "tools" }),
			target: '[data-ytdlp-setting="tool-yt-dlp"]',
		},
		{
			title: "One-click install",
			body: "Missing tools have an Install button. It downloads the official release from GitHub into the plugin's folder and checks it against the published checksum. Installed tools get Update and Reinstall buttons.",
			prepare: (p) => p.openSettings({ category: "tools" }),
			target: '[data-ytdlp-setting="tool-yt-dlp"] .ytdlp-tool-actions',
		},
		{
			title: "Use your own yt-dlp.exe",
			body: "If you already have yt-dlp somewhere, point to it here with Browse…, then press Test to make sure it runs. Leave it empty and the plugin finds it on its own.",
			prepare: (p) => p.openSettings({ category: "tools" }),
			target: '[data-ytdlp-setting="ytDlpPath"]',
		},
		{
			title: "Check again",
			body: "Installed something just now? Press Check again and the plugin searches for it again.",
			prepare: (p) => p.openSettings({ category: "tools" }),
			target: '[data-ytdlp-setting="tool-yt-dlp"] .ytdlp-btn-recheck',
			waitFor: "click",
			actionHint: "Click the highlighted button, or press Next.",
		},
		{
			title: "Search every setting",
			body: "Type here to search across all categories at once, for example “path” or “log”.",
			prepare: (p) => p.openSettings({ category: "tools" }),
			target: ".ytdlp-settings-search",
		},
		{
			title: "Tutorials any time",
			body: "Every feature has a short tour like this one. Start or replay them from Tutorials, or with the command “Start tutorial…”.",
			prepare: (p) => p.openSettings({ category: "tutorials" }),
			target: '[data-ytdlp-category-nav="tutorials"]',
		},
	],
};
