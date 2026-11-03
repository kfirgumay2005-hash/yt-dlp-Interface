import type { TutorialDef } from "../types.ts";

function linksBox(): HTMLTextAreaElement | null {
	return document.querySelector<HTMLTextAreaElement>(".ytdlp-view .ytdlp-links-input");
}

export const firstDownloadTutorial: TutorialDef = {
	id: "first-download",
	title: "Your first download",
	version: 2,
	description: "The yt-dlp interface panel: paste a link, pick a preset and download; then watch it in the queue.",
	steps: [
		{
			title: "The yt-dlp interface panel",
			body: "This panel is where downloads start. Open it any time with the download icon in the ribbon, or the command “Open the yt-dlp interface panel”.",
			prepare: async (p) => {
				await p.openPanel("download");
			},
			target: ".ytdlp-view .ytdlp-tabbar",
		},
		{
			title: "Paste a link",
			body: "Paste one or more links here, one per line: videos, playlists or channels, from YouTube or any site yt-dlp supports.",
			prepare: async (p) => {
				await p.openPanel("download");
			},
			target: ".ytdlp-view .ytdlp-links-input",
			waitFor: () => (linksBox()?.value.trim().length ?? 0) > 0,
			actionHint: "Paste a link (or use “Paste from clipboard”), or press Next.",
		},
		{
			title: "Choose what you get",
			body: "The preset decides the result: an MP4 that plays everywhere, the best quality, audio as MP3, OGG or WAV, a clip, a GIF… Quality and container can be changed for this download only.",
			target: ".ytdlp-view .ytdlp-field-preset",
		},
		{
			title: "Where it's saved",
			body: "By default files go where Obsidian puts attachments. Pick a favourite folder or “Choose…” for this download, or change the default in Settings → Folders.",
			target: ".ytdlp-view .ytdlp-field-destination",
		},
		{
			title: "Straight into your note",
			body: "Turn this on to put an embed of the file into the note you were editing, at the cursor, when the download finishes.",
			target: '.ytdlp-view [data-ytdlp-insert-toggle="true"]',
		},
		{
			title: "Download",
			body: "Press Download (or Ctrl+Enter in the links box). If yt-dlp or ffmpeg is missing, the plugin offers to install it first.",
			target: '.ytdlp-view [data-ytdlp-download="true"]',
			waitFor: "click",
			actionHint: "Click Download, or press Next to skip.",
		},
		{
			title: "The queue",
			body: "Every download shows its progress, speed and time left here. Cancel, retry, open the file or show it in Explorer from the buttons and the ⋮ menu.",
			prepare: async (p) => {
				await p.openPanel("queue");
			},
			target: '.ytdlp-view [data-ytdlp-tab="queue"]',
		},
		{
			title: "Status bar and log",
			body: "While something downloads, the status bar shows its progress (click to open the queue, right-click to cancel). If something goes wrong, the Log tab has every detail.",
			prepare: async (p) => {
				await p.openPanel("queue");
			},
			target: '.ytdlp-view [data-ytdlp-tab="log"]',
		},
	],
};
