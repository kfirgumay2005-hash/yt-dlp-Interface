import { DEFAULT_VIDEO_SITES } from "../../core/urls.ts";
import { dropdown, number, textArea, toggle } from "../controls.ts";
import type { SettingDef } from "../registry.ts";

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
	toggle("showRibbon", {
		category: "interface",
		name: "Ribbon icon",
		desc: "Show the yt-dlp icon in the left ribbon, with a badge counting running downloads. Takes effect after reloading the plugin.",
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
