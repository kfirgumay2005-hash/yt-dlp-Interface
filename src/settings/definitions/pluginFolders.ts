/**
 * Settings → Folders → "Plugin folders": where the plugin keeps its own files (installed tools,
 * hosts backups, temporary download files). Changing one offers to move what's already there.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { Notice } from "obsidian";
import { isSameOrInside, moveProblem, type PluginFolderKey } from "../../core/folders.ts";
import { moveFolderContents } from "../../download/files.ts";
import type YtDlpPlugin from "../../main.ts";
import { choose } from "../../ui/choiceModal.ts";
import { openPath, pickFolder } from "../../ui/system.ts";
import type { SettingDef, SettingRenderContext } from "../registry.ts";

interface FolderInfo {
	key: PluginFolderKey;
	name: string;
	desc: string;
	keywords: string[];
	platforms?: string[];
	/** Offer to move existing files when the location changes. */
	movable: boolean;
	afterChange?: (plugin: YtDlpPlugin) => Promise<void> | void;
}

function nonEmpty(dir: string): boolean {
	try {
		return fs.readdirSync(dir).length > 0;
	} catch {
		return false;
	}
}

async function changeFolder(plugin: YtDlpPlugin, info: FolderInfo, value: string): Promise<void> {
	const before = plugin.folderPath(info.key);
	plugin.settings[info.key] = value.trim();
	const after = plugin.folderPath(info.key);
	await plugin.saveSettings();
	if (isSameOrInside(before, after, path) && isSameOrInside(after, before, path)) return;
	try {
		await fs.promises.mkdir(after, { recursive: true });
	} catch (e) {
		new Notice(`Couldn't create ${after}: ${(e as Error).message}`, 10_000);
		return;
	}
	if (info.movable && nonEmpty(before)) {
		const problem = moveProblem(before, after, path);
		if (problem) {
			new Notice(`The files in ${before} were not moved: ${problem}`, 10_000);
		} else {
			const r = await choose(plugin.app, {
				title: "Move the existing files?",
				message: `${info.name} is now ${after}. Move what's in ${before} there too?`,
				choices: [
					{ id: "move", label: "Move the files", cta: true },
					{ id: "leave", label: "Leave them" },
				],
			});
			if (r.choice === "move") {
				const res = await moveFolderContents(before, after);
				if (res.failed.length) new Notice(`Moved ${res.moved}. Couldn't move: ${res.failed.join(", ")} (in use, or already in the new folder).`, 12_000);
				else new Notice(`Moved ${res.moved} item${res.moved === 1 ? "" : "s"} to ${after}.`);
			}
		}
	}
	await info.afterChange?.(plugin);
}

function folderDef(info: FolderInfo): SettingDef {
	return {
		id: info.key,
		category: "folders",
		name: info.name,
		desc: info.desc,
		keys: [info.key],
		keywords: ["plugin folder", "location", "path", "move", "where", ...info.keywords],
		platforms: info.platforms,
		className: "ytdlp-path-row",
		render: ({ plugin, setting, containerEl, refresh }: SettingRenderContext) => {
			const current = containerEl.createDiv({ cls: "ytdlp-muted ytdlp-folder-current" });
			const paintCurrent = () => current.setText(`In use: ${plugin.folderPath(info.key)}`);
			paintCurrent();
			let input: HTMLInputElement | null = null;
			const commit = async (v: string) => {
				await changeFolder(plugin, info, v);
				paintCurrent();
			};
			setting.addText((t) => {
				input = t.inputEl;
				t.inputEl.addClass("ytdlp-path-input");
				t.setPlaceholder(plugin.defaultFolder(info.key)).setValue(plugin.settings[info.key]);
				// Commit on blur/Enter, not per keystroke (a change can move files).
				t.inputEl.addEventListener("change", () => void commit(t.inputEl.value));
			});
			setting.addButton((b) =>
				b.setButtonText("Browse…").onClick(async () => {
					const picked = await pickFolder({ title: info.name, defaultPath: plugin.folderPath(info.key) });
					if (!picked) return;
					if (input) input.value = picked;
					await commit(picked);
				}),
			);
			setting.addExtraButton((b) =>
				b
					.setIcon("folder-open")
					.setTooltip("Open folder")
					.onClick(async () => {
						const dir = plugin.folderPath(info.key);
						fs.mkdirSync(dir, { recursive: true });
						if (!(await openPath(dir))) new Notice(`Couldn't open ${dir}`);
					}),
			);
			setting.addExtraButton((b) =>
				b
					.setIcon("rotate-ccw")
					.setTooltip("Back to the default location")
					.onClick(async () => {
						if (!plugin.settings[info.key]) return;
						await commit("");
						refresh();
					}),
			);
		},
	};
}

export const pluginFolderSettings: SettingDef[] = [
	folderDef({
		key: "toolsFolder",
		name: "Tools folder",
		desc: "Where Install puts yt-dlp, ffmpeg, ffprobe and deno. An absolute path, or a path relative to the vault. Empty = the plugin's bin folder.",
		keywords: ["tools", "bin", "install", "executables", "yt-dlp", "ffmpeg", "deno"],
		movable: true,
		afterChange: (plugin) => plugin.tools.detectAll(),
	}),
	folderDef({
		key: "hostsBackupFolder",
		name: "Hosts backups folder",
		desc: "Where a copy of the hosts file (and hosts.ics) is saved before every change. Empty = the plugin's hosts-backups folder.",
		keywords: ["hosts", "backup", "backups", "restore"],
		platforms: ["win32"],
		movable: true,
		afterChange: (plugin) => void plugin.hosts?.service.read().catch(() => {}),
	}),
	folderDef({
		key: "tempFolder",
		name: "Temporary files folder",
		desc: "Downloads are assembled here and then moved to their destination; also used for the hosts-file copy. Pick a drive with free space for big videos. Empty = the system temp folder.",
		keywords: ["temp", "temporary", "tmp", "cache", "working", "scratch", "disk space"],
		movable: false,
	}),
];
