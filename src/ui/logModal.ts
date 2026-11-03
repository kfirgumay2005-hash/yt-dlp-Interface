import { App, Modal, Notice } from "obsidian";
import { formatLogEntry, log } from "../core/log.ts";
import { asyncHandler } from "../core/async.ts";

/** Fallback log viewer (the side panel's Log tab is the main one). */
export class LogModal extends Modal {
	constructor(app: App) {
		super(app);
	}

	override onOpen(): void {
		this.modalEl.addClass("ytdlp-log-modal");
		this.titleEl.setText("yt-dlp interface log");
		const pre = this.contentEl.createEl("pre", { cls: "ytdlp-log-pre" });
		pre.setText(log.getEntries().map(formatLogEntry).join("\n") || "The log is empty.");
		const footer = this.contentEl.createDiv({ cls: "ytdlp-modal-footer" });
		footer.createDiv({ cls: "ytdlp-spacer" });
		const copy = footer.createEl("button", { text: "Copy", cls: "mod-cta" });
		copy.addEventListener("click", asyncHandler(async () => {
			await navigator.clipboard.writeText(log.getEntries().map(formatLogEntry).join("\n"));
			new Notice("Log copied.");
		}));
	}

	override onClose(): void {
		this.contentEl.empty();
	}
}
