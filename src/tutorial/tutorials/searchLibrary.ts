import type { TutorialDef } from "../types.ts";

export const searchLibraryTutorial: TutorialDef = {
	id: "search-library",
	title: "Search & library",
	version: 2,
	description: "Search YouTube from Obsidian, and find everything you downloaded in the library.",
	steps: [
		{
			title: "Search YouTube",
			body: "Type what you're looking for and press Enter. Pick “This week” or “This month” to find recent videos.",
			prepare: async (p) => {
				await p.openPanel("search");
			},
			target: ".ytdlp-view .ytdlp-search-form",
		},
		{
			title: "Use a result",
			body: "Each result has Download (default preset), Options… (choose preset, folder…), Insert link (into the note you're editing) and Open. You can also drag a result into a note to drop a link.",
			target: ".ytdlp-view .ytdlp-search-results",
		},
		{
			title: "Load more",
			body: "At the end of the list, Load more gets the next page of results.",
			target: ".ytdlp-view .ytdlp-search-more",
		},
		{
			title: "The library",
			body: "Everything you downloaded with the plugin is listed here, newest first. Files you delete or move are tracked automatically.",
			prepare: async (p) => {
				await p.openPanel("library");
			},
			target: '.ytdlp-view [data-ytdlp-tab="library"]',
		},
		{
			title: "Library actions",
			body: "Click a title to open or play it. The ⋮ menu reveals it in the vault, inserts an embed into your note, converts or cuts it, opens the source page, or deletes the file. Drag an item into a note to embed it.",
			target: ".ytdlp-view .ytdlp-tabbody",
		},
		{
			title: "Fill in titles",
			body: "Have notes full of bare YouTube links? Run “Fill in video titles in this note” and they become [Real title](link).",
		},
	],
};
