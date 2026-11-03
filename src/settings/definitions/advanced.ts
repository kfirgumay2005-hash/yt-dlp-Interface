import { Notice } from "obsidian";
import { log } from "../../core/log.ts";
import { DEFAULT_SETTINGS, exportSettingsJson, importSettingsJson, type YtDlpSettings } from "../../core/settings.ts";
import { confirm } from "../../ui/confirmModal.ts";
import { pickTextFile, saveTextFile } from "../../ui/system.ts";
import { defineSettings, type SettingDef } from "../registry.ts";
import type YtDlpPlugin from "../../main.ts";

async function applyImported(plugin: YtDlpPlugin, json: string, refresh: () => void): Promise<void> {
	let result: { settings: YtDlpSettings; ignored: string[] };
	try {
		result = importSettingsJson(json);
	} catch (e) {
		new Notice(`Import failed: ${(e as Error).message}`);
		return;
	}
	const ok = await confirm(plugin.app, {
		title: "Import settings?",
		message:
			"Your current settings will be replaced by the imported ones." +
			(result.ignored.length > 0 ? ` These unknown entries will be ignored: ${result.ignored.join(", ")}.` : ""),
		confirmText: "Import",
	});
	if (!ok) return;
	plugin.settings = result.settings;
	await plugin.saveSettings();
	await plugin.tools.detectAll();
	new Notice("Settings imported.");
	refresh();
}

export const advancedSettings: SettingDef[] = defineSettings([
	{
		id: "debugLogging",
		category: "advanced",
		name: "Debug logging",
		desc: "Record detailed diagnostics in the log (tool searches, every command and its output). Useful when reporting a problem.",
		keys: ["debugLogging"],
		keywords: ["log", "verbose", "diagnostics", "troubleshoot", "debug", "console"],
		render: ({ plugin, setting }) => {
			setting.addToggle((t) =>
				t.setValue(plugin.settings.debugLogging).onChange(async (v) => {
					plugin.settings.debugLogging = v;
					log.debugEnabled = v;
					await plugin.saveSettings();
				}),
			);
		},
	},
	{
		id: "settings-export",
		category: "advanced",
		name: "Export settings",
		desc: "Save all settings as a JSON file, or copy them to the clipboard.",
		keywords: ["backup", "json", "save", "copy", "transfer", "export"],
		render: ({ plugin, setting }) => {
			setting.addButton((b) =>
				b.setButtonText("Copy").onClick(async () => {
					await navigator.clipboard.writeText(exportSettingsJson(plugin.settings, plugin.manifest.version));
					new Notice("Settings copied to the clipboard.");
				}),
			);
			setting.addButton((b) =>
				b.setButtonText("Save file…").onClick(() => {
					saveTextFile("ytdlpinterface-settings.json", exportSettingsJson(plugin.settings, plugin.manifest.version));
				}),
			);
		},
	},
	{
		id: "settings-import",
		category: "advanced",
		name: "Import settings",
		desc: "Load settings from a JSON file made with Export settings, or from the clipboard.",
		keywords: ["restore", "json", "load", "paste", "transfer", "import"],
		render: ({ plugin, setting, refresh }) => {
			setting.addButton((b) =>
				b.setButtonText("Paste").onClick(async () => {
					const text = await navigator.clipboard.readText();
					await applyImported(plugin, text, refresh);
				}),
			);
			setting.addButton((b) =>
				b.setButtonText("Choose file…").onClick(async () => {
					const text = await pickTextFile(".json,application/json");
					if (text !== null) await applyImported(plugin, text, refresh);
				}),
			);
		},
	},
	{
		id: "settings-reset-all",
		category: "advanced",
		name: "Reset everything to defaults",
		desc: "Reset every setting in every category. Your downloads, library and tutorial progress are kept.",
		keywords: ["defaults", "factory", "clear", "restore", "reset"],
		render: ({ plugin, setting, refresh }) => {
			setting.addButton((b) =>
				b
					.setButtonText("Reset all settings")
					.setClass("mod-warning")
					.onClick(async () => {
						const ok = await confirm(plugin.app, {
							title: "Reset all settings?",
							message: "Every setting goes back to its default value. This can't be undone (export your settings first if you might want them back).",
							confirmText: "Reset all",
							destructive: true,
						});
						if (!ok) return;
						plugin.settings = structuredClone(DEFAULT_SETTINGS);
						log.debugEnabled = false;
						await plugin.saveSettings();
						await plugin.tools.detectAll();
						new Notice("All settings reset to defaults.");
						refresh();
					}),
			);
		},
	},
]);
