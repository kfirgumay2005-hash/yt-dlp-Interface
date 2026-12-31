import type { TutorialDef } from "../types.ts";

export const convertTutorial: TutorialDef = {
	id: "convert",
	title: "Convert and cut files",
	version: 1,
	description: "Turn files you already have into another format (MP4 to MP3, MP3 to MP4 and many more), or keep only a part of them.",
	steps: [
		{
			title: "The Convert tab",
			body: "Convert video, sound, images and subtitles that are already on your computer. Nothing is uploaded, and the original files are never changed.",
			prepare: async (p) => {
				await p.openPanel("convert");
			},
			target: '.ytdlp-view [data-ytdlp-tab="convert"]',
		},
		{
			title: "Add files",
			body: "Add one or more files from the vault or from anywhere on your computer. You can also right-click a file in the file explorer, or use the ⋮ menu in the Library, and choose “Convert or cut…”.",
			target: ".ytdlp-view .ytdlp-convert-add",
			waitFor: (p) => p.converter.items.length > 0,
			actionHint: "Add a file, or press Next.",
		},
		{
			title: "Choose the format",
			body: "Only formats your files can become are listed. A video can become sound, a GIF or a single picture. Sound can become a video, with its cover art or a black picture.",
			target: ".ytdlp-view .ytdlp-convert-target",
		},
		{
			title: "Cut a part",
			body: "Type where to start and where to end. Leave one empty for the beginning or the end of the file. To only cut, choose the format the file already has.",
			target: ".ytdlp-view .ytdlp-convert-cut",
		},
		{
			title: "Convert",
			body: "The new file is saved next to the original, unless you choose another folder. You can use other tabs while it works.",
			target: ".ytdlp-view .ytdlp-convert-btn",
		},
	],
};
