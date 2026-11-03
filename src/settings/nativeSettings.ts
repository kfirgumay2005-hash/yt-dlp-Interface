/**
 * Obsidian 1.13+ draws settings tabs itself from `getSettingDefinitions()`, and its settings search
 * then finds every setting. This turns the plugin's registry into those definitions: one page per
 * category, every setting rendered by its existing `render` function (so the controls are the
 * same as in the classic tab). Older Obsidian versions keep the classic tab (`display()`).
 */

import { requireApiVersion, type Setting, type SettingDefinition, type SettingDefinitionItem } from "obsidian";
import { log } from "../core/log.ts";
import type { SettingKey } from "../core/settings.ts";
import type YtDlpPlugin from "../main.ts";
import { categoryInfo, type CategoryId } from "./categories.ts";
import type { SettingDef } from "./registry.ts";

/** True when Obsidian renders this plugin's settings natively (1.13.0 and later). */
export function nativeSettings(): boolean {
	try {
		return requireApiVersion("1.13.0");
	} catch {
		return false;
	}
}

export interface NativeSettingsHost {
	plugin: YtDlpPlugin;
	/** Visible categories, in order. */
	categories(): CategoryId[];
	/** Visible settings of a category. */
	defsOf(id: CategoryId): SettingDef[];
	resetCategory(id: CategoryId, keys: SettingKey[]): Promise<void>;
	/** Re-read the definitions and re-render (structure or dependent rows changed). */
	rerender(): void;
}

/** Put `extra` right after the row; Obsidian may attach the row only after render() returns. */
function placeAfter(row: HTMLElement, extra: HTMLElement): void {
	if (row.parentElement) {
		row.after(extra);
		return;
	}
	window.requestAnimationFrame(() => {
		if (row.parentElement) row.after(extra);
		else row.appendChild(extra);
	});
}

function renderItem(host: NativeSettingsHost, def: SettingDef): SettingDefinition {
	return {
		name: def.name,
		desc: def.desc,
		aliases: [...def.keywords],
		render: (setting: Setting) => {
			const row = setting.settingEl;
			row.addClass("ytdlp-setting", "ytdlp-setting-native");
			if (def.className) row.addClass(def.className);
			row.dataset.ytdlpSetting = def.id;
			if (!setting.nameEl.textContent) setting.setName(def.name);
			if (!setting.descEl.textContent) setting.setDesc(def.desc);
			// Rows that add content below themselves (status lines, lists, the hosts manager) get it here.
			const extra = createDiv({ cls: "ytdlp-setting-extra" });
			if (def.className) extra.addClass(def.className);
			extra.dataset.ytdlpSettingExtra = def.id;
			placeAfter(row, extra);
			const cleanups: Array<() => void> = [];
			try {
				def.render({
					plugin: host.plugin,
					setting,
					containerEl: extra,
					refresh: () => host.rerender(),
					onCleanup: (fn) => cleanups.push(fn),
				});
			} catch (e) {
				log.error(`Couldn't show setting ${def.id}`, e);
				extra.createDiv({ cls: "ytdlp-tool-warning", text: "This setting couldn't be shown. See the log for details." });
			}
			return () => {
				for (const fn of cleanups.splice(0)) {
					try {
						fn();
					} catch (e) {
						log.error("Settings cleanup failed", e);
					}
				}
				extra.remove();
			};
		},
	};
}

export function buildSettingDefinitions(host: NativeSettingsHost): SettingDefinitionItem[] {
	return host.categories().map((id): SettingDefinitionItem => {
		const info = categoryInfo(id);
		const defs = host.defsOf(id);
		const keys = defs.flatMap((d) => d.keys);
		const items: SettingDefinitionItem[] = [{ type: "group", cls: "ytdlp-settings ytdlp-settings-native", items: defs.map((d) => renderItem(host, d)) }];
		if (keys.length > 0) {
			items.push({
				type: "group",
				items: [
					{
						name: "Reset this category",
						desc: `Every ${info.name} setting goes back to its default value.`,
						searchable: false,
						action: () => void host.resetCategory(id, keys),
					},
				],
			});
		}
		return { type: "page", name: info.name, items };
	});
}

/** The settings modal's element, when it is open. */
function settingsModalEl(): HTMLElement | null {
	return document.querySelector<HTMLElement>(".modal.mod-settings");
}

/** The navigable entry of a category page in the plugin's native settings tab. */
export function categoryEntry(name: string): HTMLElement | null {
	const modal = settingsModalEl();
	if (!modal) return null;
	for (const item of Array.from(modal.querySelectorAll<HTMLElement>(".vertical-tab-content .setting-item"))) {
		const label = item.querySelector(".setting-item-name")?.textContent?.trim();
		if (label === name) return item;
	}
	return null;
}

/** Open a category page (clicks its entry; Obsidian has no API for this yet). */
export function openCategoryPage(name: string): boolean {
	const entry = categoryEntry(name);
	if (!entry) return false;
	entry.click();
	return true;
}

/** Focus Obsidian's own settings search box, optionally with text in it. */
export function focusObsidianSettingsSearch(initial?: string): boolean {
	const input = settingsModalEl()?.querySelector<HTMLInputElement>('input[type="search"]');
	if (!input) return false;
	if (initial !== undefined) {
		input.value = initial;
		input.dispatchEvent(new Event("input", { bubbles: true }));
	}
	input.focus();
	input.select();
	return true;
}

/**
 * Re-read a tab's definitions and re-render it. `SettingTab.update()` exists from 1.13.0, the same
 * version that renders natively; callers only use this when `nativeSettings()` is true.
 */
export function updateNativeTab(tab: object): void {
	const t = tab as { update?: () => void };
	t.update?.();
}
