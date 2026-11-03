/** "Download all links in this note…": a checklist of the note's links, a preset, Download. */

import { Modal, Notice } from "obsidian";
import type { FoundLink } from "../core/urls.ts";
import type YtDlpPlugin from "../main.ts";

export class LinkChecklistModal extends Modal {
	private plugin: YtDlpPlugin;
	private links: Array<FoundLink & { line: number; checked: boolean }>;
	private notePath: string;
	private presetId: string;

	constructor(plugin: YtDlpPlugin, notePath: string, links: Array<FoundLink & { line: number }>, preselect: (url: string) => boolean) {
		super(plugin.app);
		this.plugin = plugin;
		this.notePath = notePath;
		this.links = links.map((l) => ({ ...l, checked: preselect(l.url) }));
		this.presetId = plugin.settings.defaultPresetId;
	}

	override onOpen(): void {
		this.modalEl.addClass("ytdlp-checklist-modal");
		this.titleEl.setText(`Links in this note (${this.links.length})`);
		this.render();
	}

	private render(): void {
		const c = this.contentEl;
		c.empty();
		const head = c.createDiv({ cls: "ytdlp-checklist-head" });
		const all = head.createEl("button", { text: "Select all" });
		all.addEventListener("click", () => {
			this.links.forEach((l) => (l.checked = true));
			this.render();
		});
		const none = head.createEl("button", { text: "Select none" });
		none.addEventListener("click", () => {
			this.links.forEach((l) => (l.checked = false));
			this.render();
		});
		head.createDiv({ cls: "ytdlp-spacer" });
		const sel = head.createEl("select", { cls: "dropdown" });
		for (const p of this.plugin.settings.presets) sel.createEl("option", { value: p.id, text: p.name });
		sel.value = this.presetId;
		sel.addEventListener("change", () => (this.presetId = sel.value));

		const list = c.createDiv({ cls: "ytdlp-checklist" });
		for (const l of this.links) {
			const row = list.createEl("label", { cls: "ytdlp-checklist-item" });
			const cb = row.createEl("input", { type: "checkbox" });
			cb.checked = l.checked;
			cb.addEventListener("change", () => {
				l.checked = cb.checked;
				this.paintCount();
			});
			const t = row.createDiv({ cls: "ytdlp-checklist-text" });
			if (l.text) t.createDiv({ cls: "ytdlp-checklist-title", text: l.text });
			t.createDiv({ cls: "ytdlp-checklist-url", text: l.url });
			t.createDiv({ cls: "ytdlp-muted", text: `Line ${l.line + 1}` });
		}
		const footer = c.createDiv({ cls: "ytdlp-modal-footer" });
		this.countEl = footer.createDiv({ cls: "ytdlp-muted" });
		footer.createDiv({ cls: "ytdlp-spacer" });
		const cancel = footer.createEl("button", { text: "Cancel" });
		cancel.addEventListener("click", () => this.close());
		const go = footer.createEl("button", { text: "Download selected", cls: "mod-cta" });
		go.addEventListener("click", () => void this.go());
		this.paintCount();
	}

	private countEl: HTMLElement | null = null;

	private paintCount(): void {
		const n = this.links.filter((l) => l.checked).length;
		this.countEl?.setText(`${n} selected`);
	}

	private async go(): Promise<void> {
		const chosen = this.links.filter((l) => l.checked);
		if (chosen.length === 0) {
			new Notice("Select at least one link.");
			return;
		}
		this.close();
		await this.plugin.downloads.startDownloads(chosen.map((l) => ({ url: l.url, presetId: this.presetId, title: l.text || undefined })));
	}

	override onClose(): void {
		this.contentEl.empty();
	}
}
