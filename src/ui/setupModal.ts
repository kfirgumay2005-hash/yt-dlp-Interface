/**
 * Tools setup: shows which tools were found, what each one is needed for, and lets the user
 * point at an existing executable. Shown on first enable and with "Open tools setup".
 */

import { Modal, Notice, setIcon } from "obsidian";
import type { ToolId } from "../core/toolCandidates.ts";
import type YtDlpPlugin from "../main.ts";
import { TOOL_INFO, type ToolStatus } from "../tools/toolManager.ts";
import { pickFile } from "./system.ts";

export interface SetupModalOptions {
	firstRun?: boolean;
	/** Called when the modal closes. `takeTour` is true when the user chose to start the welcome tour. */
	onClose?: (result: { takeTour: boolean }) => void;
}

const ROWS: Array<{ id: ToolId; required: string }> = [
	{ id: "yt-dlp", required: "Required" },
	{ id: "ffmpeg", required: "Recommended" },
	{ id: "deno", required: "Recommended for YouTube" },
	{ id: "python", required: "Optional" },
];

export class SetupModal extends Modal {
	private plugin: YtDlpPlugin;
	private opts: SetupModalOptions;
	private takeTour = false;
	private unsub: (() => void) | null = null;
	private rowEls = new Map<ToolId, HTMLElement>();

	constructor(plugin: YtDlpPlugin, opts: SetupModalOptions = {}) {
		super(plugin.app);
		this.plugin = plugin;
		this.opts = opts;
	}

	override onOpen(): void {
		this.modalEl.addClass("ytdlp-setup-modal");
		this.titleEl.setText(this.opts.firstRun ? "Welcome to yt-dlp" : "Tools setup");
		const { contentEl } = this;
		contentEl.createEl("p", {
			text: this.opts.firstRun
				? "yt-dlp downloads video and audio from YouTube and many other sites. It uses a few free programs; here is what was found on this computer."
				: "These programs do the actual downloading and converting. Here is what was found on this computer.",
		});
		const list = contentEl.createDiv({ cls: "ytdlp-setup-list" });
		for (const r of ROWS) {
			const row = list.createDiv({ cls: "ytdlp-setup-row" });
			row.dataset.ytdlpSetupTool = r.id;
			this.rowEls.set(r.id, row);
			this.paintRow(r.id, r.required);
		}
		this.unsub = this.plugin.tools.subscribe((id) => {
			const r = ROWS.find((x) => x.id === id || (id === "ffprobe" && x.id === "ffmpeg"));
			if (r) this.paintRow(r.id, r.required);
		});

		contentEl.createEl("p", {
			cls: "ytdlp-setup-note",
			text: "Automatic installing and updating of these tools is coming in the next version of the plugin. For now you can point to programs you already have.",
		});

		const footer = contentEl.createDiv({ cls: "ytdlp-modal-footer" });
		const recheck = footer.createEl("button", { text: "Check all again" });
		recheck.addEventListener("click", async () => {
			recheck.disabled = true;
			try {
				await this.plugin.tools.detectAll();
			} finally {
				recheck.disabled = false;
			}
		});
		footer.createDiv({ cls: "ytdlp-spacer" });
		if (this.opts.firstRun) {
			const skip = footer.createEl("button", { text: "Skip the tour" });
			skip.addEventListener("click", () => this.close());
			const tour = footer.createEl("button", { cls: "mod-cta", text: "Take the tour" });
			tour.addEventListener("click", () => {
				this.takeTour = true;
				this.close();
			});
		} else {
			const close = footer.createEl("button", { cls: "mod-cta", text: "Done" });
			close.addEventListener("click", () => this.close());
		}
	}

	private paintRow(id: ToolId, required: string): void {
		const row = this.rowEls.get(id);
		if (!row) return;
		const st = this.plugin.tools.get(id);
		row.empty();
		const icon = row.createDiv({ cls: "ytdlp-setup-icon" });
		const main = row.createDiv({ cls: "ytdlp-setup-main" });
		const head = main.createDiv({ cls: "ytdlp-setup-head" });
		head.createSpan({ cls: "ytdlp-setup-name", text: TOOL_INFO[id].label });
		head.createSpan({ cls: "ytdlp-badge", text: required });
		main.createDiv({ cls: "ytdlp-setup-purpose", text: TOOL_INFO[id].purpose });
		main.createDiv({ cls: "ytdlp-setup-state", text: describe(st, id === "ffmpeg" ? this.plugin.tools.get("ffprobe") : null) });
		if (st.checking) {
			setIcon(icon, "loader");
			icon.addClass("ytdlp-spin");
		} else {
			setIcon(icon, st.found ? (st.belowMinimum ? "alert-triangle" : "check-circle-2") : "circle-dashed");
			row.toggleClass("is-ok", st.found && !st.belowMinimum);
			row.toggleClass("is-missing", !st.found);
		}
		const actions = row.createDiv({ cls: "ytdlp-setup-actions" });
		const choose = actions.createEl("button", { text: "Choose existing file…" });
		choose.addEventListener("click", async () => {
			const info = TOOL_INFO[id];
			const picked = await pickFile({
				title: `Choose ${info.label}`,
				filters: process.platform === "win32" ? [{ name: "Programs", extensions: ["exe"] }] : undefined,
			});
			if (!picked || !info.explicitKey) return;
			const test = await this.plugin.tools.testPath(id, picked);
			if (!test.ok) {
				new Notice(`That file doesn't work as ${info.label}: ${test.message}`);
				return;
			}
			(this.plugin.settings as unknown as Record<string, unknown>)[info.explicitKey] = picked;
			await this.plugin.saveSettings();
			await this.plugin.tools.detect(id);
			if (id === "ffmpeg") await this.plugin.tools.detect("ffprobe");
		});
	}

	override onClose(): void {
		this.unsub?.();
		this.contentEl.empty();
		this.opts.onClose?.({ takeTour: this.takeTour });
	}
}

function describe(st: ToolStatus, ffprobe: ToolStatus | null): string {
	if (st.checking) return "Checking…";
	if (!st.found) return st.checkedAt ? "Not found" : "Not checked yet";
	let s = `Found ${st.version ?? ""} at ${st.path}`;
	if (st.belowMinimum) s += " — older than yt-dlp supports";
	if (ffprobe && !ffprobe.checking && !ffprobe.found && ffprobe.checkedAt) s += " (ffprobe is missing next to it)";
	return s;
}
