/**
 * Tools setup: shows which tools were found and what each one is for, with Install all,
 * per-tool Install (GitHub, or winget on Windows), "Choose existing file…" and Skip.
 * Shown on first enable, with "Open tools setup", and when a download needs a missing tool.
 */

import { Modal, Notice, setIcon } from "obsidian";
import type { InstallableTool } from "../core/github.ts";
import type { ToolId } from "../core/toolCandidates.ts";
import type YtDlpPlugin from "../main.ts";
import { TOOL_INFO, type ToolStatus } from "../tools/toolManager.ts";
import { pickFile } from "./system.ts";
import { asyncHandler } from "../core/async.ts";

export interface SetupModalOptions {
	firstRun?: boolean;
	/** Tools the pending action needs; the modal says why, and "Continue" waits for them. */
	required?: ToolId[];
	/** e.g. "This download needs ffmpeg to merge video and audio." */
	reason?: string;
	/** Called when the modal closes. */
	onClose?: (result: { takeTour: boolean; ready: boolean; skipped: boolean }) => void;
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
	private skipped = false;
	private unsub: (() => void) | null = null;
	private rowEls = new Map<ToolId, HTMLElement>();
	private busy = false;
	private installAllBtn: HTMLButtonElement | null = null;

	constructor(plugin: YtDlpPlugin, opts: SetupModalOptions = {}) {
		super(plugin.app);
		this.plugin = plugin;
		this.opts = opts;
	}

	private missingInstallable(): InstallableTool[] {
		const wanted: InstallableTool[] = ["yt-dlp", "ffmpeg", "deno"];
		return wanted.filter((t) => {
			if (t === "yt-dlp" && this.plugin.settings.engine === "pip") return false;
			const st = this.plugin.tools.get(t);
			return !st.found || (t === "ffmpeg" && !this.plugin.tools.get("ffprobe").found);
		});
	}

	private ready(): boolean {
		const req = this.opts.required ?? ["yt-dlp"];
		return req.every((id) => this.plugin.tools.get(id).found);
	}

	override onOpen(): void {
		this.modalEl.addClass("ytdlp-setup-modal");
		this.titleEl.setText(this.opts.firstRun ? "Welcome to yt-dlp interface" : this.opts.required ? "A tool is missing" : "Tools setup");
		const { contentEl } = this;
		contentEl.createEl("p", {
			text: this.opts.firstRun
				? "yt-dlp downloads video and audio from YouTube and many other sites. It uses a few free programs; here is what was found on this computer. Missing ones can be installed with one click."
				: this.opts.reason ?? "These programs do the actual downloading and converting. Here is what was found on this computer.",
		});
		const list = contentEl.createDiv({ cls: "ytdlp-setup-list" });
		for (const r of ROWS) {
			const row = list.createDiv({ cls: "ytdlp-setup-row" });
			row.dataset.ytdlpSetupTool = r.id;
			this.rowEls.set(r.id, row);
		}
		this.paintAll();
		this.unsub = this.plugin.tools.subscribe(() => this.paintAll());

		contentEl.createEl("p", {
			cls: "ytdlp-setup-note",
			text: "Installs download the official releases from GitHub into the plugin folder and check them against the published checksums. Nothing else on your computer is changed.",
		});

		const footer = contentEl.createDiv({ cls: "ytdlp-modal-footer" });
		const recheck = footer.createEl("button", { text: "Check again" });
		recheck.addEventListener("click", asyncHandler(async () => {
			recheck.disabled = true;
			try {
				await this.plugin.tools.detectAll();
			} finally {
				recheck.disabled = false;
			}
		}));
		this.installAllBtn = footer.createEl("button", { text: "Install all", cls: "mod-cta" });
		this.installAllBtn.dataset.ytdlpSetupInstallAll = "true";
		this.installAllBtn.addEventListener("click", () => void this.installAll());
		footer.createDiv({ cls: "ytdlp-spacer" });
		if (this.opts.firstRun) {
			const skip = footer.createEl("button", { text: "Skip the tour" });
			skip.addEventListener("click", () => this.close());
			const tour = footer.createEl("button", { cls: "mod-cta", text: "Take the tour" });
			tour.addEventListener("click", () => {
				this.takeTour = true;
				this.close();
			});
		} else if (this.opts.required) {
			const skip = footer.createEl("button", { text: "Skip" });
			skip.addEventListener("click", () => {
				this.skipped = true;
				this.close();
			});
			const cont = footer.createEl("button", { cls: "mod-cta", text: "Continue" });
			cont.addEventListener("click", () => {
				if (!this.ready()) {
					new Notice("Still missing: " + (this.opts.required ?? []).filter((id) => !this.plugin.tools.get(id).found).join(", "));
					return;
				}
				this.close();
			});
		} else {
			const close = footer.createEl("button", { text: "Done" });
			close.addEventListener("click", () => this.close());
		}
		this.paintAll();
	}

	private async installAll(): Promise<void> {
		const tools = this.missingInstallable();
		if (tools.length === 0) {
			new Notice("Everything is installed.");
			return;
		}
		this.busy = true;
		this.paintAll();
		try {
			await this.plugin.toolService.install(tools);
		} finally {
			this.busy = false;
			this.paintAll();
		}
		if (this.opts.required && this.ready() && !this.opts.firstRun) this.close();
	}

	private paintAll(): void {
		for (const r of ROWS) this.paintRow(r.id, r.required);
		if (this.installAllBtn) {
			const n = this.missingInstallable().length;
			this.installAllBtn.disabled = this.busy || n === 0;
			this.installAllBtn.setText(n === 0 ? "All installed" : `Install all (${n})`);
		}
	}

	private paintRow(id: ToolId, requiredLabel: string): void {
		const row = this.rowEls.get(id);
		if (!row) return;
		const st = this.plugin.tools.get(id);
		const needed = this.opts.required?.includes(id);
		row.empty();
		row.toggleClass("is-needed", !!needed && !st.found);
		const icon = row.createDiv({ cls: "ytdlp-setup-icon" });
		const main = row.createDiv({ cls: "ytdlp-setup-main" });
		const head = main.createDiv({ cls: "ytdlp-setup-head" });
		head.createSpan({ cls: "ytdlp-setup-name", text: TOOL_INFO[id].label });
		head.createSpan({ cls: "ytdlp-badge", text: needed ? "Needed now" : requiredLabel });
		main.createDiv({ cls: "ytdlp-setup-purpose", text: TOOL_INFO[id].purpose });
		main.createDiv({ cls: "ytdlp-setup-state", text: describe(st, id === "ffmpeg" ? this.plugin.tools.get("ffprobe") : null) });
		row.removeClass("is-ok", "is-missing");
		if (st.checking) {
			setIcon(icon, "loader");
			icon.addClass("ytdlp-spin");
		} else {
			setIcon(icon, st.found ? (st.belowMinimum ? "alert-triangle" : "check-circle-2") : "circle-dashed");
			row.toggleClass("is-ok", st.found && !st.belowMinimum);
			row.toggleClass("is-missing", !st.found);
		}
		const actions = row.createDiv({ cls: "ytdlp-setup-actions" });
		const svc = this.plugin.toolService;
		if (!st.found && !this.busy) {
			if (id === "python") {
				const b = actions.createEl("button", { text: "Install Python" });
				b.addEventListener("click", () => void svc.installPython());
			} else if (id === "yt-dlp" && this.plugin.settings.engine === "pip") {
				const b = actions.createEl("button", { text: "Install with pip", cls: "mod-cta" });
				b.addEventListener("click", () => void svc.pipInstallYtDlp());
			} else {
				const b = actions.createEl("button", { text: "Install", cls: "mod-cta" });
				b.dataset.ytdlpSetupInstall = id;
				b.addEventListener("click", asyncHandler(async () => {
					this.busy = true;
					this.paintAll();
					try {
						await svc.install([id as InstallableTool]);
					} finally {
						this.busy = false;
						this.paintAll();
					}
				}));
				if (svc.wingetAvailable() && (id === "ffmpeg" || id === "deno")) {
					const w = actions.createEl("button", { text: "Install with winget" });
					w.addEventListener("click", () => void svc.installWithWinget(id));
				}
			}
		}
		if (TOOL_INFO[id].explicitKey) {
			const choose = actions.createEl("button", { text: "Choose existing file…" });
			choose.addEventListener("click", asyncHandler(async () => {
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
			}));
		}
	}

	override onClose(): void {
		this.unsub?.();
		this.contentEl.empty();
		this.opts.onClose?.({ takeTour: this.takeTour, ready: this.ready(), skipped: this.skipped });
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
