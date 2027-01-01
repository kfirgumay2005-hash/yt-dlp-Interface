import type { TutorialDef } from "../types.ts";

function presetSelect(): HTMLSelectElement | null {
	return document.querySelector<HTMLSelectElement>(".ytdlp-view .ytdlp-field-preset select");
}

export const clipsTutorial: TutorialDef = {
	id: "clips",
	title: "Clips and GIFs",
	version: 3,
	description: "Download just a part of a video or a song, or turn it into an animated GIF.",
	steps: [
		{
			title: "Only the part you need",
			body: "Clips download just a time range of a video, cut at exact times. GIFs turn that range into an animated image you can embed in a note.",
		},
		{
			title: "Pick Clip or GIF",
			body: "In the panel, choose the preset “Clip (time range)” or “GIF”.",
			prepare: async (p) => {
				await p.openPanel("download");
			},
			target: ".ytdlp-view .ytdlp-field-preset",
			waitFor: () => {
				const v = presetSelect()?.value ?? "";
				return v === "clip" || v === "gif";
			},
			actionHint: "Choose “Clip (time range)” or “GIF”, or press Next.",
		},
		{
			title: "Start and end",
			body: "Type the start and end, like 8, 0:08 or 00:00:08. If the link has a t= time (e.g. …?t=90), it's used as the start.",
			target: '.ytdlp-view [data-ytdlp-clip-fields="true"]',
		},
		{
			title: "Cut MP3 and everything else",
			body: "Every video and audio preset (MP3, M4A, WAV, MP4…) has the same two fields, “Cut from” and “Cut to”. Leave one empty for the beginning or the end, or both to download everything. A cut file has only the length you chose, and is saved without the video's chapters.",
			target: '.ytdlp-view [data-ytdlp-clip-fields="true"]',
		},
		{
			title: "GIF size",
			body: "For GIFs, choose frames per second and width. 15 fps at 480 px is a good balance; smaller is lighter. Turn on “Keep source clip” to also keep the short video.",
			target: '.ytdlp-view [data-ytdlp-clip-fields="true"]',
		},
		{
			title: "From a note",
			body: "Right-click a video link and choose “Make GIF / clip…”, or use the command “Make GIF from link under cursor”. The same dialog opens, ready to go.",
		},
	],
};
