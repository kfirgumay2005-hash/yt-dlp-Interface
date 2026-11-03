/**
 * "Choose now": pick a destination at download time — a vault folder with fuzzy suggestions,
 * one of the favourite folders, or "Outside vault…" via the system folder dialog.
 */

import { FuzzySuggestModal, TFolder, type FuzzyMatch } from "obsidian";
import * as path from "node:path";
import type { Destination } from "../core/jobs.ts";
import type YtDlpPlugin from "../main.ts";
import { pickFolder } from "./system.ts";

type Item =
	| { kind: "folder"; path: string; label: string }
	| { kind: "favorite"; folder: string; label: string }
	| { kind: "attachments"; label: string }
	| { kind: "outside"; label: string };

export function favoriteDestination(folder: string): Destination {
	return path.isAbsolute(folder) ? { kind: "external", path: folder } : { kind: "vault", folder: folder.replace(/^\/+|\/+$/g, "") };
}

export function favoriteLabel(f: { name: string; folder: string }): string {
	return f.name || (path.isAbsolute(f.folder) ? path.basename(f.folder) || f.folder : f.folder || "Vault root");
}

class DestinationPicker extends FuzzySuggestModal<Item> {
	private plugin: YtDlpPlugin;
	private sourcePath: string;
	private resolve: (d: Destination | null) => void;
	private chosen = false;

	constructor(plugin: YtDlpPlugin, sourcePath: string, resolve: (d: Destination | null) => void) {
		super(plugin.app);
		this.plugin = plugin;
		this.sourcePath = sourcePath;
		this.resolve = resolve;
		this.setPlaceholder("Choose a folder for the download…");
		this.setInstructions([
			{ command: "↑↓", purpose: "to navigate" },
			{ command: "↵", purpose: "to choose" },
			{ command: "esc", purpose: "to cancel" },
		]);
	}

	override getItems(): Item[] {
		const items: Item[] = [];
		for (const f of this.plugin.settings.favorites) if (f.folder) items.push({ kind: "favorite", folder: f.folder, label: `★ ${favoriteLabel(f)}` });
		items.push({ kind: "attachments", label: "Attachment folder (Obsidian's setting)" });
		items.push({ kind: "outside", label: "Outside vault…" });
		const folders = this.app.vault.getAllLoadedFiles().filter((f): f is TFolder => f instanceof TFolder);
		folders.sort((a, b) => a.path.localeCompare(b.path));
		for (const f of folders) items.push({ kind: "folder", path: f.isRoot() ? "" : f.path, label: f.isRoot() ? "/ (vault root)" : f.path });
		return items;
	}

	override getItemText(item: Item): string {
		return item.label;
	}

	override renderSuggestion(m: FuzzyMatch<Item>, el: HTMLElement): void {
		super.renderSuggestion(m, el);
		if (m.item.kind === "favorite") el.addClass("ytdlp-suggest-favorite");
		if (m.item.kind === "outside" || m.item.kind === "attachments") el.addClass("ytdlp-suggest-special");
	}

	override onChooseItem(item: Item): void {
		this.chosen = true;
		switch (item.kind) {
			case "folder":
				this.resolve({ kind: "vault", folder: item.path });
				break;
			case "favorite":
				this.resolve(favoriteDestination(item.folder));
				break;
			case "attachments":
				this.resolve({ kind: "attachments", sourcePath: this.sourcePath });
				break;
			case "outside":
				void pickFolder({ title: "Choose a folder outside the vault" }).then((p) => this.resolve(p ? { kind: "external", path: p } : null));
				break;
		}
	}

	override onClose(): void {
		super.onClose();
		// onChooseItem runs after onClose in some Obsidian versions; give it a tick.
		window.setTimeout(() => {
			if (!this.chosen) this.resolve(null);
		}, 50);
	}
}

export function pickDestination(plugin: YtDlpPlugin, sourcePath = ""): Promise<Destination | null> {
	return new Promise((resolve) => {
		let done = false;
		new DestinationPicker(plugin, sourcePath, (d) => {
			if (done) return;
			done = true;
			resolve(d);
		}).open();
	});
}
