import { toggle } from "../controls.ts";
import type { SettingDef } from "../registry.ts";

export const interfaceSettings: SettingDef[] = [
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
	toggle("quietDoneNotices", {
		category: "interface",
		name: "Quiet “done” notices",
		desc: "Show finished downloads only briefly, without the Open button. Failures are always shown.",
		keywords: ["notice", "notification", "quiet", "silent", "toast", "popup", "done"],
	}),
];
