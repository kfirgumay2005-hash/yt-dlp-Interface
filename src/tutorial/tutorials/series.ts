import type { TutorialDef } from "../types.ts";

export const seriesTutorial: TutorialDef = {
	id: "series",
	title: "Series & playlists",
	version: 1,
	description: "Download a list of videos as numbered episodes, or a whole playlist at once.",
	steps: [
		{
			title: "Series mode",
			body: "Switch the Download tab to Series. Every link you paste becomes the next episode, in the order of the lines.",
			prepare: async (p) => {
				p.panelForm.mode = "series";
				await p.openPanel("download");
				p.refreshPanel();
			},
			target: ".ytdlp-view .ytdlp-segmented",
		},
		{
			title: "Name, season, first episode",
			body: "Files are named like “My Show S01E00001”, saved in Series/My Show/. The first episode number moves on by itself after each batch, so the next batch continues the numbering.",
			target: '.ytdlp-view [data-ytdlp-series-fields="true"]',
		},
		{
			title: "Playlists become episodes",
			body: "Paste a playlist link in Series mode and all its videos become episodes in playlist order. You can pick a range, like 1-10 or 3,5,8.",
			target: ".ytdlp-view .ytdlp-links-input",
		},
		{
			title: "Episode names",
			body: "Choose how many digits episode numbers get, whether the video title is added, and the base folder for series.",
			prepare: (p) => p.openSettings({ category: "folders" }),
			target: '[data-ytdlp-setting="episodePadding"]',
		},
		{
			title: "Playlists in normal mode",
			body: "In Videos mode a playlist or channel link asks first, showing how many items it has, so you never download a whole channel by accident.",
			prepare: async (p) => {
				p.panelForm.mode = "videos";
				await p.openPanel("download");
				p.refreshPanel();
			},
			target: ".ytdlp-view .ytdlp-segmented",
		},
	],
};
