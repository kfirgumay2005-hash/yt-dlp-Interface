import type { TutorialDef } from "../types.ts";

export const hostsTutorial: TutorialDef = {
	id: "hosts",
	title: "Hosts file: block / unblock YouTube",
	version: 3,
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
			title: "Every entry",
			body: "Each entry can be turned off (it stays in the file as a # comment) or deleted. Windows' own lines show a lock and are never changed.",
			target: '.ytdlp-view [data-ytdlp-hosts-table="true"]',
		},
		{
			title: "Preset groups",
			body: "Groups block or unblock several sites at once. YouTube is built in; add your own (for example news or games).",
			target: '.ytdlp-view [data-ytdlp-hosts-groups="true"]',
		},
		{
			title: "Still blocked after unblocking?",
			body: "Windows also reads hosts.ics, next to the hosts file. Blocks written there stay after you unblock here, and a warning appears when it blocks YouTube. Reset hosts.ics… erases all of its content, after saving a copy to the backups folder.",
			target: '.ytdlp-view [data-ytdlp-hosts-ics="true"]',
		},
		{
			title: "Flush DNS",
			body: "Flush DNS makes Windows forget old addresses right away. On some PCs Windows only allows it as administrator; then the plugin asks for permission.",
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
