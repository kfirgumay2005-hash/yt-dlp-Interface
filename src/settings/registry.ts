/**
 * The declarative settings registry. Every setting is registered exactly once with its category,
 * name, description and keywords; the category view and the search results both render from here.
 */

import type { Setting } from "obsidian";
import type { SearchableSetting } from "../core/settingsSearch.ts";
import type { SettingKey } from "../core/settings.ts";
import type YtDlpPlugin from "../main.ts";
import type { CategoryId } from "./categories.ts";

export interface SettingRenderContext {
	plugin: YtDlpPlugin;
	/** The Setting row, already created with the (possibly highlighted) name and description. */
	setting: Setting;
	/** The wrapper element of this setting (for extra content below the row). */
	containerEl: HTMLElement;
	/** Re-render the whole visible settings content (e.g. after a value changes other rows). */
	refresh: () => void;
	/** Register cleanup to run when this row is re-rendered or the settings tab closes. */
	onCleanup: (fn: () => void) => void;
}

export interface SettingDef extends SearchableSetting {
	id: string;
	category: CategoryId;
	/** Settings keys this row controls; "Reset this category" resets these. */
	keys: readonly SettingKey[];
	/** Only shown on these platforms (default: all). */
	platforms?: readonly string[];
	/** Optional extra CSS class on the wrapper. */
	className?: string;
	render: (ctx: SettingRenderContext) => void;
}

export function defineSettings(defs: Array<Omit<SettingDef, "keywords" | "keys"> & { keywords?: string[]; keys?: SettingKey[] }>): SettingDef[] {
	return defs.map((d) => ({ ...d, keywords: d.keywords ?? [], keys: d.keys ?? [] }));
}

/** Throws on duplicate ids so registration mistakes are caught by tests and at load. */
export function validateRegistry(defs: readonly SettingDef[]): void {
	const ids = new Set<string>();
	for (const d of defs) {
		if (ids.has(d.id)) throw new Error(`Duplicate setting id: ${d.id}`);
		ids.add(d.id);
	}
}

export function visibleDefs(defs: readonly SettingDef[], platform: string): SettingDef[] {
	return defs.filter((d) => !d.platforms || d.platforms.includes(platform));
}
