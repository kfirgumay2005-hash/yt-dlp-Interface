/**
 * Tutorial targets and steps that differ between the classic settings tab (own category bar and
 * search box) and Obsidian 1.13+'s native settings (category pages, Obsidian's search box).
 */

import type YtDlpPlugin from "../main.ts";
import { categoryInfo, type CategoryId } from "../settings/categories.ts";
import { categoryEntry, nativeSettings } from "../settings/nativeSettings.ts";
import type { TargetSpec } from "./types.ts";

/** A category in the settings: the category bar button, or the native page's entry. */
export function categoryNav(id: CategoryId): TargetSpec {
	return () => (nativeSettings() ? categoryEntry(categoryInfo(id).name) : document.querySelector<HTMLElement>(`[data-ytdlp-category-nav="${id}"]`));
}

/**
 * Show the settings so a category's entry is visible: the category itself in the classic tab,
 * the tab's list of category pages in native settings.
 */
export function showCategoryList(id: CategoryId): (p: YtDlpPlugin) => Promise<void> {
	return (p) => p.openSettings(nativeSettings() ? {} : { category: id });
}

/** The settings search box: the plugin's own, or Obsidian's in native settings. */
export const settingsSearchBox: TargetSpec = () =>
	document.querySelector<HTMLElement>(nativeSettings() ? '.modal.mod-settings input[type="search"]' : ".ytdlp-settings-search");
