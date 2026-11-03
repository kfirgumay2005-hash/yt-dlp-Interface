import type { TutorialDef } from "../types.ts";

export const pluginFoldersTutorial: TutorialDef = {
	id: "plugin-folders",
	title: "Where the plugin keeps its files",
	version: 1,
	description: "Choose the folders for installed tools, hosts backups and temporary download files.",
	steps: [
		{
			title: "Tools folder",
			body: "Install puts yt-dlp, ffmpeg and deno here. Type a path or press Browse…; the plugin offers to move the tools that are already installed, then looks for them again.",
			prepare: (p) => p.openSettings({ category: "folders" }),
			target: '[data-ytdlp-setting="toolsFolder"]',
		},
		{
			title: "Hosts backups folder",
			body: "A copy of the hosts file (and of hosts.ics) is saved here before every change. Existing backups can be moved along.",
			prepare: (p) => p.openSettings({ category: "folders" }),
			target: '[data-ytdlp-setting="hostsBackupFolder"]',
		},
		{
			title: "Temporary files folder",
			body: "Downloads are put together here before they move to their destination. Choose a drive with enough free space for big videos.",
			prepare: (p) => p.openSettings({ category: "folders" }),
			target: '[data-ytdlp-setting="tempFolder"]',
		},
		{
			title: "Back to the default",
			body: "The line under each row shows the folder in use. The arrow button returns to the default; the folder button opens it.",
		},
	],
};
