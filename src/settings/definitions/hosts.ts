import { isIp } from "../../core/hosts.ts";
import { DOH_HINT } from "../../hosts/hostsController.ts";
import { HostsManager } from "../../ui/hostsManager.ts";
import { dropdown, number, text, toggle } from "../controls.ts";
import { defineSettings, type SettingDef } from "../registry.ts";

const WIN = ["win32"];

export const hostsSettings: SettingDef[] = [
	...defineSettings([
		{
			id: "hosts-manager",
			category: "hosts",
			name: "Hosts file",
			desc: "Block and unblock sites (YouTube and any other) by editing Windows' hosts file. Every change asks for administrator permission and makes a backup first.",
			keys: ["hostGroups"],
			platforms: WIN,
			className: "ytdlp-hosts-setting",
			keywords: ["hosts", "block", "unblock", "youtube", "site", "domain", "entries", "group", "preset", "backup", "restore", "raw", "dns"],
			render: ({ plugin, containerEl, onCleanup }) => {
				const m = new HostsManager(plugin, containerEl.createDiv());
				m.mount();
				onCleanup(() => m.unmount());
			},
		},
	]),
	text("hostsDefaultIp", {
		category: "hosts",
		name: "Address for blocked sites",
		desc: "Blocked sites point here. 127.0.0.1 (this computer) is the usual choice; 0.0.0.0 fails a little faster.",
		keywords: ["ip", "address", "127.0.0.1", "0.0.0.0", "loopback"],
		platforms: WIN,
		validate: (v) => (isIp(v.trim()) ? null : "Enter an IP address, e.g. 127.0.0.1"),
	}),
	toggle("hostsAddWww", {
		category: "hosts",
		name: "Add www. automatically",
		desc: "When you add a site without “www.” (for example example.com), www.example.com is added too, so both forms are blocked.",
		keywords: ["www", "add", "automatic", "subdomain", "both"],
		platforms: WIN,
		onChange: (plugin) => plugin.hosts?.service.notify(),
	}),
	toggle("hostsAutoClearIcs", {
		category: "hosts",
		name: "Keep hosts.ics empty",
		desc: "Check hosts.ics when Obsidian starts and after every block or unblock, and erase it when it has content (a copy goes to the backups folder first; Windows asks for administrator permission).",
		keywords: ["hosts.ics", "ics", "erase", "clear", "empty", "automatic", "reset", "startup"],
		platforms: WIN,
		onChange: async (plugin) => {
			plugin.hosts?.service.notify();
			if (plugin.settings.hostsAutoClearIcs) await plugin.hosts?.autoClearIcs("now");
		},
	}),
	dropdown("hostsTempUnblock", {
		category: "hosts",
		name: "Downloading from a blocked site",
		desc: "Blocking YouTube in the hosts file also blocks yt-dlp. Ask what to do, unblock temporarily without asking (blocked again when the download finishes, even after a restart), or leave it blocked.",
		keywords: ["temporary", "unblock", "download", "blocked", "reblock", "behaviour"],
		platforms: WIN,
		options: [
			["ask", "Ask me"],
			["temporary", "Unblock temporarily"],
			["never", "Leave it blocked"],
		],
	}),
	number("hostsBackupsKeep", {
		category: "hosts",
		name: "Backups to keep",
		desc: "The hosts file is copied to the hosts backups folder (Settings → Folders) before every change. Older backups are deleted.",
		keywords: ["backup", "history", "keep", "restore"],
		platforms: WIN,
		min: 1,
		max: 200,
	}),
	...defineSettings([
		{
			id: "hosts-doh",
			category: "hosts",
			name: "Browsers that ignore the hosts file",
			desc: DOH_HINT,
			platforms: WIN,
			keywords: ["doh", "dns over https", "secure dns", "browser", "cache", "chrome", "edge", "firefox"],
			render: () => {},
		},
	]),
];
