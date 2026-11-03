import { DEFAULT_VIDEO_SITES } from "../../core/urls.ts";
import { dropdown, number, textArea, toggle } from "../controls.ts";
import { defineSettings, type SettingDef } from "../registry.ts";

export const interfaceSettings: SettingDef[] = [
	dropdown("contextMenuScope", {
		category: "interface",
		name: "Right-click menu on links",
		desc: "Show the download items for every web link, or only for links to known video sites (the list below).",
		keywords: ["context menu", "right click", "menu", "links", "scope"],
		options: [
			["video-sites", "Only video sites"],
			["all", "Every http(s) link"],
		],
	}),
	textArea("videoSites", {
		category: "interface",
		name: "Video sites",
		desc: `One site per line; subdomains are included (youtube.com also matches m.youtube.com). Default list: ${DEFAULT_VIDEO_SITES.slice(0, 8).join(", ")}…`,
		keywords: ["sites", "domains", "youtube", "vimeo", "tiktok", "instagram", "twitch", "soundcloud", "twitter", "x.com", "reddit", "facebook"],
		rows: 6,
	}),
	toggle("renderPlayer", {
		category: "interface",
		name: "Render YouTube links as players",
		desc: "A YouTube link on its own line (or a ![caption](YouTube link) embed) becomes a native player in Reading view and Live Preview, with quality, speed, picture-in-picture and keyboard shortcuts. Streams are fetched with yt-dlp when you press play.",
		keywords: ["player", "embed", "video", "inline", "play", "watch", "iframe", "native"],
		onChange: (p) => p.app.workspace.updateOptions(),
	}),
	...defineSettings([
		{
			id: "playerQuality",
			category: "interface",
			name: "Player quality",
			desc: "Highest quality the in-note player starts with (you can switch while watching).",
			keys: ["playerQuality"],
			keywords: ["player", "quality", "resolution", "720p", "1080p", "stream"],
			render: ({ plugin, setting }) => {
				setting.addDropdown((d) => {
					for (const h of [2160, 1440, 1080, 720, 480, 360]) d.addOption(String(h), `${h}p`);
					d.setValue(String(plugin.settings.playerQuality)).onChange(async (v) => {
						plugin.settings.playerQuality = Number(v);
						await plugin.saveSettings();
					});
				});
			},
		},
		{
			id: "offlineQuality",
			category: "interface",
			name: "Offline copy quality",
			desc: "“Save offline” keeps the video and the audio as two files (no ffmpeg needed), up to this height, and replaces the link with an offline player.",
			keys: ["offlineQuality"],
			keywords: ["offline", "save", "copy", "quality", "local"],
			render: ({ plugin, setting }) => {
				setting.addDropdown((d) => {
					for (const h of [2160, 1440, 1080, 720, 480, 360]) d.addOption(String(h), `${h}p`);
					d.setValue(String(plugin.settings.offlineQuality)).onChange(async (v) => {
						plugin.settings.offlineQuality = Number(v);
						await plugin.saveSettings();
					});
				});
			},
		},
		{
			id: "playerVolume",
			category: "interface",
			name: "Player volume",
			desc: "Remembered from the last time you changed it in a player.",
			keys: ["playerVolume", "playerMuted"],
			keywords: ["volume", "mute", "sound", "player"],
			render: ({ plugin, setting }) => {
				setting.addSlider((sl) =>
					sl
						.setLimits(0, 1, 0.05)
						.setValue(plugin.settings.playerVolume)
						.setDynamicTooltip()
						.onChange(async (v) => {
							plugin.settings.playerVolume = v;
							plugin.settings.playerMuted = v === 0;
							await plugin.saveSettings();
						}),
				);
			},
		},
	]),
	toggle("showRibbon", {
		category: "interface",
		name: "Ribbon icon",
		desc: "Show the yt-dlp interface icon in the left ribbon, with a badge counting running downloads. Takes effect after reloading the plugin.",
		keywords: ["ribbon", "icon", "sidebar", "badge", "button"],
	}),
	toggle("showStatusBar", {
		category: "interface",
		name: "Status bar",
		desc: "Show the current download's progress in the status bar. Click it to open the queue; right-click to cancel. Takes effect after reloading the plugin.",
		keywords: ["status bar", "progress", "bottom", "indicator"],
	}),
	number("searchResults", {
		category: "interface",
		name: "Search results per page",
		desc: "How many YouTube results the Search tab loads at a time (Load more gets the next page).",
		keywords: ["search", "results", "youtube", "page", "count"],
		min: 5,
		max: 50,
	}),
	toggle("quietDoneNotices", {
		category: "interface",
		name: "Quiet “done” notices",
		desc: "Show finished downloads only briefly, without the Open button. Failures are always shown.",
		keywords: ["notice", "notification", "quiet", "silent", "toast", "popup", "done"],
	}),
];
