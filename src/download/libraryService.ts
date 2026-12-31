/** Keeps the library index: adds finished downloads, follows renames, prunes deleted files. */

import * as fs from "node:fs";
import { TFile, debounce } from "obsidian";
import type { DownloadJob } from "../core/jobs.ts";
import { addToLibrary, kindOfFile, pruneLibrary, renameInLibrary, type LibraryItem } from "../core/library.ts";
import type YtDlpPlugin from "../main.ts";

export class LibraryService {
	private plugin: YtDlpPlugin;
	private listeners = new Set<() => void>();
	private save: () => void;

	constructor(plugin: YtDlpPlugin) {
		this.plugin = plugin;
		this.save = debounce(() => void plugin.savePersisted(), 1000, true);
		plugin.registerEvent(
			plugin.app.vault.on("rename", (file, oldPath) => {
				if (!this.items.some((i) => !i.external && i.path === oldPath)) return;
				plugin.state.library = renameInLibrary(this.items, oldPath, file.path);
				this.changed();
			}),
		);
		plugin.registerEvent(
			plugin.app.vault.on("delete", (file) => {
				if (!this.items.some((i) => !i.external && i.path === file.path)) return;
				plugin.state.library = this.items.filter((i) => i.external || i.path !== file.path);
				this.changed();
			}),
		);
	}

	get items(): LibraryItem[] {
		return this.plugin.state.library;
	}

	subscribe(l: () => void): () => void {
		this.listeners.add(l);
		return () => this.listeners.delete(l);
	}

	private changed(): void {
		this.save();
		for (const l of this.listeners) l();
	}

	record(job: DownloadJob): void {
		const preset = this.plugin.downloads.engine.preset(job.presetId);
		const items: LibraryItem[] = job.files.map((p, i) => {
			const external = job.destination.kind === "external";
			let size: number | undefined;
			try {
				size = fs.statSync(this.plugin.downloads.absolutePath(job, p)).size;
			} catch {
				size = undefined;
			}
			return {
				id: `${job.id}-${i}`,
				path: p,
				external,
				title: job.title ?? p.split(/[\\/]/).pop() ?? p,
				url: job.url,
				channel: job.channel,
				duration: job.duration,
				presetName: preset.name,
				kind: kindOfFile(p),
				downloadedAt: job.finishedAt ?? Date.now(),
				size,
			};
		});
		this.plugin.state.library = addToLibrary(this.items, items);
		this.changed();
	}

	/** Add a file made by the converter. */
	recordFile(file: Pick<LibraryItem, "id" | "path" | "external" | "presetName" | "duration" | "size">): void {
		const title = (file.path.split(/[\\/]/).pop() ?? file.path).replace(/\.[^.]+$/, "");
		this.plugin.state.library = addToLibrary(this.items, [{ ...file, title, url: "", kind: kindOfFile(file.path), downloadedAt: Date.now() }]);
		this.changed();
	}

	exists(item: LibraryItem): boolean {
		if (item.external) return fs.existsSync(item.path);
		return this.plugin.app.vault.getAbstractFileByPath(item.path) instanceof TFile;
	}

	/** Drop entries whose files are gone. */
	prune(): number {
		const { lib, removed } = pruneLibrary(this.items, (i) => this.exists(i));
		if (removed) {
			this.plugin.state.library = lib;
			this.changed();
		}
		return removed;
	}

	async deleteFile(item: LibraryItem): Promise<void> {
		if (item.external) {
			await fs.promises.rm(item.path, { force: true });
		} else {
			const f = this.plugin.app.vault.getAbstractFileByPath(item.path);
			if (f instanceof TFile) await this.plugin.app.fileManager.trashFile(f);
		}
		this.plugin.state.library = this.items.filter((i) => i.id !== item.id);
		this.changed();
	}
}
