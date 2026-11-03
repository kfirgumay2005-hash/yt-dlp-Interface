/** Settings categories, in navigation order. */

export type CategoryId =
	| "tools"
	| "updates"
	| "downloads"
	| "presets"
	| "subtitles"
	| "folders"
	| "note"
	| "interface"
	| "network"
	| "hosts"
	| "tutorials"
	| "advanced";

export interface CategoryInfo {
	id: CategoryId;
	name: string;
	/** Lucide icon name. */
	icon: string;
	/** Only shown on these platforms (default: all). */
	platforms?: string[];
}

export const CATEGORIES: readonly CategoryInfo[] = [
	{ id: "tools", name: "Tools", icon: "wrench" },
	{ id: "updates", name: "Updates", icon: "refresh-cw" },
	{ id: "downloads", name: "Downloads", icon: "download" },
	{ id: "presets", name: "Presets", icon: "list" },
	{ id: "subtitles", name: "Subtitles", icon: "captions" },
	{ id: "folders", name: "Folders", icon: "folder" },
	{ id: "note", name: "Note integration", icon: "file-text" },
	{ id: "interface", name: "Interface", icon: "layout-panel-left" },
	{ id: "network", name: "Network", icon: "globe" },
	{ id: "hosts", name: "Hosts file", icon: "shield", platforms: ["win32"] },
	{ id: "tutorials", name: "Tutorials", icon: "graduation-cap" },
	{ id: "advanced", name: "Advanced", icon: "sliders-horizontal" },
];

export const CATEGORY_ORDER: readonly CategoryId[] = CATEGORIES.map((c) => c.id);

export const CATEGORY_NAMES: Readonly<Record<string, string>> = Object.fromEntries(CATEGORIES.map((c) => [c.id, c.name]));

export function categoryInfo(id: CategoryId): CategoryInfo {
	return CATEGORIES.find((c) => c.id === id)!;
}
