import type { TutorialDef } from "../types.ts";

export const hostsTutorial: TutorialDef = {
	id: "hosts",
	title: "Hosts file: block / unblock YouTube",
	version: 5,
	description: "Block YouTube (or any site) on this computer with one click, and unblock it again — safely, with backups.",
	isAvailable: () => process.platform === "win32",
	steps: [
		{
			title: "What this does",
			body: "Windows' hosts file can point a site at your own computer, so it doesn't open anywhere — browsers and apps alike. The plugin edits it for you, keeps everything else in the file as it is, and backs it up before every change.",
		},
		{
			title: "The Hosts tab",
			body: "The hosts manager lives in its own tab in the yt-dlp interface panel (and in Settings → Hosts file).",
			prepare: async (p) => {
				await p.openPanel("hosts");
			},
			target: '.ytdlp-view [data-ytdlp-tab="hosts"]',
		},
		{
			title: "One click",
			body: "Block YouTube adds (or turns on) all YouTube addresses; Unblock turns them off. Windows asks for administrator permission each time — that's expected.",
			target: '.ytdlp-view [data-ytdlp-hosts-toggle="true"]',
		},
		{
			title: "Which addresses",
			body: "Open “Addresses this button blocks” to see the list. Remove an address with ✕ (if it's blocked now, it's unblocked), or type one and press Add (if YouTube is blocked now, it's blocked right away). YouTube Music (music.youtube.com) isn't in the list by default — add it if you want it blocked too. Defaults puts the list back.",
			prepare: async (p) => {
				await p.openPanel("hosts");
				const d = document.querySelector<HTMLDetailsElement>('.ytdlp-view [data-ytdlp-hosts-yt-list="true"]');
				if (d) d.open = true;
			},
			target: '.ytdlp-view [data-ytdlp-hosts-yt-list="true"]',
		},
		{
			title: "Any site",
			body: "Type a site or paste a link here to block it. Choose a group to keep related sites together.",
			target: '.ytdlp-view [data-ytdlp-hosts-add="true"]',
		},
		{
			title: "Add www. automatically",
			body: "With this ticked (the default), adding example.com also adds www.example.com, so both forms are blocked. The choice is remembered.",
			target: '.ytdlp-view [data-ytdlp-hosts-www="true"]',
		},
		{
			title: "Every entry",
			body: "Tick or untick entries, or mark them for deletion with the bin — nothing is written yet. Windows' own lines show a lock and are never changed.",
			target: '.ytdlp-view [data-ytdlp-hosts-table="true"]',
		},
		{
			title: "Select all",
			body: "Ticks every entry in the table; press it again to untick them all. With a filter or a group chosen, only the entries shown change. As with single ticks, nothing is written until you press Apply.",
			target: '.ytdlp-view [data-ytdlp-hosts-select-all="true"]',
		},
		{
			title: "Apply once",
			body: "When you're done, press Apply: all marked changes are written together, with one administrator prompt. Discard forgets them.",
			target: '.ytdlp-view [data-ytdlp-hosts-apply="true"]',
		},
		{
			title: "Preset groups",
			body: "Groups block or unblock several sites at once. YouTube is built in. In New group, tick sites that are already in the hosts file, or use Select all (press again to deselect all). The arrows move a group up or down in the list.",
			target: '.ytdlp-view [data-ytdlp-hosts-groups="true"]',
		},
		{
			title: "Flush, find and copy",
			body: "Flush DNS makes Windows forget old addresses right away. Navigate to hosts file shows it in File Explorer, and Copy hosts file puts its text on the clipboard (the raw editor has a Copy button too).",
			target: '.ytdlp-view [data-ytdlp-hosts-navigate="true"]',
		},
		{
			title: "Still blocked after unblocking?",
			body: "Windows also reads hosts.ics, next to the hosts file; blocks written there stay after you unblock here. View hosts.ics shows its content, and Reset hosts.ics… erases it after saving a copy to the backups folder.",
			target: '.ytdlp-view [data-ytdlp-hosts-ics="true"]',
		},
		{
			title: "Keep hosts.ics empty",
			body: "Tick this and the plugin checks hosts.ics whenever Obsidian starts and after every block or unblock, and erases it when it has content. Windows asks for administrator permission each time it does.",
			target: '.ytdlp-view [data-ytdlp-hosts-ics-auto="true"]',
		},
		{
			title: "Downloads still work",
			body: "Blocking YouTube also blocks yt-dlp. When you download from a blocked site, the plugin offers to unblock it just for the download and blocks it again afterwards — even if Obsidian restarts in between.",
		},
		{
			title: "Commands",
			body: "The YouTube button lives only in the Hosts tab of the panel. Commands: Block YouTube, Unblock YouTube, Toggle YouTube block, Restore hosts backup…, Flush DNS cache, Reset hosts.ics….",
		},
	],
};
