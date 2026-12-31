/** Ways into the Convert tab: commands, and "Convert or cut…" on files in the vault. */

import { Notice, TFile, type TAbstractFile } from "obsidian";
import * as path from "node:path";
import { mediaKind } from "../core/convert.ts";
import type YtDlpPlugin from "../main.ts";

/** Open the Convert tab, with these files added (absolute paths). */
export async function openConverter(plugin: YtDlpPlugin, files: string[] = []): Promise<void> {
	await plugin.openPanel("convert");
	if (files.length) plugin.converter.add(files);
}

function convertible(plugin: YtDlpPlugin, files: Array<TAbstractFile | null>): string[] {
	return files.filter((f): f is TFile => f instanceof TFile && mediaKind(f.name) !== null).map((f) => path.join(plugin.vaultBasePath(), ...f.path.split("/")));
}

export function registerConvertUi(plugin: YtDlpPlugin): void {
	plugin.addCommand({ id: "open-converter", name: "Convert or cut files…", callback: () => void openConverter(plugin) });
	plugin.addCommand({
		id: "convert-current-file",
		name: "Convert or cut the current file…",
		checkCallback: (checking) => {
			const files = convertible(plugin, [plugin.app.workspace.getActiveFile()]);
			if (checking) return files.length > 0;
			if (files.length) void openConverter(plugin, files);
			else new Notice("The open file can't be converted.");
			return true;
		},
	});
	const ws = plugin.app.workspace;
	plugin.registerEvent(
		ws.on("file-menu", (menu, file) => {
			const files = convertible(plugin, [file]);
			if (files.length) menu.addItem((i) => i.setTitle("Convert or cut…").setIcon("file-cog").setSection("action").onClick(() => void openConverter(plugin, files)));
		}),
	);
	plugin.registerEvent(
		ws.on("files-menu", (menu, list) => {
			const files = convertible(plugin, list);
			if (files.length) menu.addItem((i) => i.setTitle(`Convert or cut ${files.length} file${files.length === 1 ? "" : "s"}…`).setIcon("file-cog").setSection("action").onClick(() => void openConverter(plugin, files)));
		}),
	);
}
