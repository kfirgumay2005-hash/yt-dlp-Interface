/**
 * Library tab: every file the plugin downloaded — open/play, reveal in the vault, insert an embed
 * into the note, open the source, delete (with confirmation). Missing files are pruned.
 */

import * as path from "node:path";
import { MarkdownView, Menu, Notice, setIcon, TFile } from "obsidian";
import { mediaKind } from "../../core/convert.ts";
import { openConverter } from "../../convert/convertUi.ts";
import { filterLibrary, type LibraryItem } from "../../core/library.ts";
import { formatDuration } from "../../core/timecode.ts";
import { formatBytes } from "../../tools/download.ts";
import type YtDlpPlugin from "../../main.ts";
import { confirm } from "../confirmModal.ts";
import { openPath, showItemInFolder } from "../system.ts";
import type { PanelTab } from "./view.ts";

const KIND_ICON: Record<LibraryItem["kind"], string> = { video: "film", audio: "music", image: "image", text: "captions", other: "file" };

export class LibraryTab implements PanelTab {
	readonly id = "library" as const;
	readonly title = "Library";
	readonly icon = "library";
	private plugin: YtDlpPlugin;
	private listEl: HTMLElement | null = null;
	private query = "";
	private kind: LibraryItem["kind"] | "all" = "all";
	private unsub: (() => void) | null = null;

	constructor(plugin: YtDlpPlugin) {
		this.plugin = plugin;
	}

	render(el: HTMLElement): void {
		this.plugin.library.prune();
		const head = el.createDiv({ cls: "ytdlp-library-head" });
		const q = head.createEl("input", { type: "search", attr: { placeholder: "Filter…", "aria-label": "Filter library" } });
		q.value = this.query;
		q.addEventListener("input", () => {
			this.query = q.value;
			this.paint();
		});
		const k = head.createEl("select", { cls: "dropdown", attr: { "aria-label": "Type" } });
		for (const [v, l] of [
			["all", "All"],
			["video", "Video"],
			["audio", "Audio"],
			["image", "Images & GIFs"],
			["text", "Subtitles"],
		] as const)
			k.createEl("option", { value: v, text: l });
		k.value = this.kind;
		k.addEventListener("change", () => {
			this.kind = k.value as LibraryItem["kind"] | "all";
			this.paint();
		});
		this.listEl = el.createDiv({ cls: "ytdlp-card-list" });
		this.paint();
		this.unsub = this.plugin.library.subscribe(() => this.paint());
	}

	destroy(): void {
		this.unsub?.();
		this.unsub = null;
		this.listEl = null;
	}

	private paint(): void {
		const list = this.listEl;
		if (!list) return;
		list.empty();
		const items = filterLibrary(this.plugin.library.items, this.query, this.kind);
		if (items.length === 0) {
			list.createDiv({ cls: "ytdlp-empty", text: this.plugin.library.items.length ? "Nothing matches." : "Files you download with the plugin show up here." });
			return;
		}
		for (const it of items) this.row(list, it);
	}

	private row(list: HTMLElement, it: LibraryItem): void {
		const card = list.createDiv({ cls: "ytdlp-card ytdlp-library-item" });
		const icon = card.createDiv({ cls: "ytdlp-library-icon" });
		setIcon(icon, KIND_ICON[it.kind]);
		const main = card.createDiv({ cls: "ytdlp-job-main" });
		const title = main.createDiv({ cls: "ytdlp-job-title ytdlp-link-like", text: it.title, attr: { title: it.path } });
		title.addEventListener("click", () => void this.open(it));
		const meta = [it.path.split(/[\\/]/).pop(), it.duration ? formatDuration(it.duration) : "", it.size ? formatBytes(it.size) : "", new Date(it.downloadedAt).toLocaleDateString()].filter(Boolean);
		main.createDiv({ cls: "ytdlp-job-meta", text: meta.join(" · ") });
		const actions = card.createDiv({ cls: "ytdlp-job-actions ytdlp-row-actions" });
		const btn = (name: string, label: string, fn: (e: MouseEvent) => void) => {
			const b = actions.createEl("button", { cls: "clickable-icon", attr: { "aria-label": label, type: "button" } });
			setIcon(b, name);
			b.addEventListener("click", fn);
		};
		btn(it.kind === "video" || it.kind === "audio" ? "play" : "file", "Open", () => void this.open(it));
		btn("more-vertical", "More", (e) => this.menu(it).showAtMouseEvent(e));
		card.addEventListener("contextmenu", (e) => {
			e.preventDefault();
			this.menu(it).showAtMouseEvent(e);
		});
		if (!it.external) {
			card.setAttr("draggable", "true");
			card.addEventListener("dragstart", (e) => {
				const f = this.plugin.app.vault.getAbstractFileByPath(it.path);
				if (f instanceof TFile) e.dataTransfer?.setData("text/plain", `!${this.plugin.app.fileManager.generateMarkdownLink(f, this.plugin.app.workspace.getActiveFile()?.path ?? "").replace(/^!/, "")}`);
			});
		}
	}

	private async open(it: LibraryItem): Promise<void> {
		if (!it.external) {
			const f = this.plugin.app.vault.getAbstractFileByPath(it.path);
			if (f instanceof TFile) {
				await this.plugin.app.workspace.getLeaf(true).openFile(f);
				return;
			}
		}
		if (!(await openPath(it.external ? it.path : this.absolute(it)))) new Notice("Couldn't open the file. It may have been moved or deleted.");
	}

	private absolute(it: LibraryItem): string {
		return it.external ? it.path : path.join(this.plugin.vaultBasePath(), ...it.path.split("/"));
	}

	private menu(it: LibraryItem): Menu {
		const m = new Menu();
		m.addItem((i) => i.setTitle("Open").setIcon("play").onClick(() => void this.open(it)));
		if (!it.external) {
			m.addItem((i) =>
				i
					.setTitle("Reveal in vault")
					.setIcon("folder-tree")
					.onClick(() => this.revealInVault(it)),
			);
			m.addItem((i) =>
				i
					.setTitle("Insert embed into note")
					.setIcon("file-input")
					.onClick(() => this.insertEmbed(it)),
			);
		}
		m.addItem((i) => i.setTitle("Show in system explorer").setIcon("folder-open").onClick(() => showItemInFolder(this.absolute(it))));
		if (mediaKind(it.path)) m.addItem((i) => i.setTitle("Convert or cut…").setIcon("file-cog").onClick(() => void openConverter(this.plugin, [this.absolute(it)])));
		if (it.url) m.addItem((i) => i.setTitle("Open source").setIcon("external-link").onClick(() => window.open(it.url)));
		m.addSeparator();
		m.addItem((i) =>
			i
				.setTitle("Delete file…")
				.setIcon("trash-2")
				.setWarning(true)
				.onClick(async () => {
					const ok = await confirm(this.plugin.app, {
						title: "Delete this file?",
						message: `“${it.path.split(/[\\/]/).pop()}” will be ${it.external ? "deleted from disk" : "moved to the trash (following your Obsidian setting)"}.`,
						confirmText: "Delete",
						destructive: true,
					});
					if (ok) await this.plugin.library.deleteFile(it);
				}),
		);
		return m;
	}

	private revealInVault(it: LibraryItem): void {
		const f = this.plugin.app.vault.getAbstractFileByPath(it.path);
		const explorer = (this.plugin.app as unknown as { internalPlugins?: { getPluginById(id: string): { instance?: { revealInFolder?(f: unknown): void } } | null } }).internalPlugins?.getPluginById("file-explorer");
		if (f && explorer?.instance?.revealInFolder) explorer.instance.revealInFolder(f);
		else new Notice("Couldn't reveal the file (is the file explorer enabled?).");
	}

	private insertEmbed(it: LibraryItem): void {
		const ws = this.plugin.app.workspace;
		const ed = ws.activeEditor?.editor ?? ws.getActiveViewOfType(MarkdownView)?.editor;
		const f = this.plugin.app.vault.getAbstractFileByPath(it.path);
		if (!ed || !(f instanceof TFile)) {
			new Notice(ed ? "The file is no longer in the vault." : "Open a note first.");
			return;
		}
		const link = this.plugin.app.fileManager.generateMarkdownLink(f, ws.activeEditor?.file?.path ?? "");
		ed.replaceSelection(link.startsWith("!") ? link : `!${link}`);
	}
}
