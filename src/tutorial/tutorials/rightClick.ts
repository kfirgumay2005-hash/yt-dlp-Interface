import type { TutorialDef } from "../types.ts";

export const rightClickTutorial: TutorialDef = {
	id: "right-click",
	title: "Right-click downloads & destinations",
	version: 2,
	description: "Download any link in a note with a right-click; choose where files go and how they land in the note.",
	steps: [
		{
			title: "Right-click a link",
			body: "In any note, right-click a video link — a plain URL, a [text](url) link or an embed, in editing or reading view. The yt-dlp interface items appear in the menu.",
		},
		{
			title: "The menu items",
			body: "Download: right away, with your defaults. Download to…: one of your favourite folders, or choose one. Download with options…: change preset, quality, file name or folder first. Download audio: the audio preset. Make GIF / clip…: pick a time range.",
		},
		{
			title: "Replace the link with the file",
			body: "“Download & replace link with embed” turns the link into an embed of the downloaded file, followed by the original link, once the download is done.",
			prepare: (p) => p.openSettings({ category: "note" }),
			target: '[data-ytdlp-setting="replaceTemplate"]',
		},
		{
			title: "What gets inserted",
			body: "These templates decide what's written into the note. Use {{embed}}, {{title}}, {{url}}, {{channel}}, {{date}} and {{duration}}.",
			prepare: (p) => p.openSettings({ category: "note" }),
			target: '[data-ytdlp-setting="insertTemplate"]',
		},
		{
			title: "Where files go",
			body: "By default downloads follow Obsidian's “Default location for new attachments”. You can use a default folder of your own, or be asked every time.",
			prepare: (p) => p.openSettings({ category: "folders" }),
			target: '[data-ytdlp-setting="destinationMode"]',
		},
		{
			title: "Your default folder",
			body: "Choose a folder in the vault, or anywhere on the computer with “Outside vault…”. In the panel, “Always save here” under a chosen folder does the same; in the folder picker, hold Shift while choosing.",
			prepare: (p) => p.openSettings({ category: "folders" }),
			target: '[data-ytdlp-setting="customFolder"]',
		},
		{
			title: "Favourite folders",
			body: "Up to three folders (inside or outside the vault) that appear in “Download to…” and in the panel. The first one can be the default.",
			prepare: (p) => p.openSettings({ category: "folders" }),
			target: '[data-ytdlp-setting="favorites"]',
		},
		{
			title: "Only video sites?",
			body: "Choose whether the menu items show for every web link or only for video sites, and edit the list of sites.",
			prepare: (p) => p.openSettings({ category: "interface" }),
			target: '[data-ytdlp-setting="contextMenuScope"]',
		},
		{
			title: "Commands too",
			body: "“Download link under cursor”, “Download all links in this note…” and “Download link from clipboard” do the same from the command palette — give them hotkeys if you like.",
		},
	],
};
