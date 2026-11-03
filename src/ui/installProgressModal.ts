/**
 * A progress dialog for installs and updates: stage text, progress bar, recent output and a
 * Cancel button. Closing the dialog while it runs cancels the task.
 */

import { App, Modal, setIcon } from "obsidian";
import type { InstallProgress } from "../tools/installer.ts";

export type ProgressTask = (report: (p: InstallProgress) => void, signal: AbortSignal) => Promise<string>;

export interface TaskStep {
	title: string;
	run: ProgressTask;
}

export interface ProgressOutcome {
	ok: boolean;
	cancelled: boolean;
	/** One message per finished step (success message or error). */
	messages: string[];
}

class InstallProgressModal extends Modal {
	private title: string;
	private steps: TaskStep[];
	private ac = new AbortController();
	private running = true;
	private resolve: (o: ProgressOutcome) => void;
	private stageEl!: HTMLElement;
	private barEl!: HTMLElement;
	private barFill!: HTMLElement;
	private logEl!: HTMLElement;
	private stepsEl!: HTMLElement;
	private cancelBtn!: HTMLButtonElement;
	private outcome: ProgressOutcome = { ok: true, cancelled: false, messages: [] };

	constructor(app: App, title: string, steps: TaskStep[], resolve: (o: ProgressOutcome) => void) {
		super(app);
		this.title = title;
		this.steps = steps;
		this.resolve = resolve;
	}

	override onOpen(): void {
		this.modalEl.addClass("ytdlp-progress-modal");
		this.titleEl.setText(this.title);
		const c = this.contentEl;
		if (this.steps.length > 1) this.stepsEl = c.createDiv({ cls: "ytdlp-progress-steps" });
		this.stageEl = c.createDiv({ cls: "ytdlp-progress-stage", text: "Starting…" });
		this.barEl = c.createDiv({ cls: "ytdlp-progress-bar is-indeterminate" });
		this.barFill = this.barEl.createDiv({ cls: "ytdlp-progress-fill" });
		const det = c.createEl("details", { cls: "ytdlp-progress-details" });
		det.createEl("summary", { text: "Details" });
		this.logEl = det.createEl("pre", { cls: "ytdlp-progress-log" });
		const footer = c.createDiv({ cls: "ytdlp-modal-footer" });
		footer.createDiv({ cls: "ytdlp-spacer" });
		this.cancelBtn = footer.createEl("button", { text: "Cancel" });
		this.cancelBtn.addEventListener("click", () => {
			if (this.running) this.ac.abort();
			else this.close();
		});
		void this.runAll();
	}

	private paintSteps(current: number): void {
		if (!this.stepsEl) return;
		this.stepsEl.empty();
		this.steps.forEach((s, i) => {
			const row = this.stepsEl.createDiv({ cls: "ytdlp-progress-step" });
			const icon = row.createSpan({ cls: "ytdlp-progress-step-icon" });
			const msg = this.outcome.messages[i];
			if (i < current) setIcon(icon, msg?.startsWith("✗") ? "x-circle" : "check-circle-2");
			else if (i === current) {
				setIcon(icon, "loader");
				icon.addClass("ytdlp-spin");
			} else setIcon(icon, "circle");
			row.createSpan({ text: s.title });
			if (i === current) row.addClass("is-current");
		});
	}

	private report(p: InstallProgress): void {
		this.stageEl.setText(p.message);
		if (p.fraction !== undefined && Number.isFinite(p.fraction)) {
			this.barEl.removeClass("is-indeterminate");
			this.barFill.setCssProps({ "--ytdlp-progress": `${Math.round(Math.min(1, Math.max(0, p.fraction)) * 100)}%` });
		} else if (p.stage !== "download") {
			this.barEl.addClass("is-indeterminate");
		}
		if (p.stage !== "download" || p.fraction === 0) {
			this.logEl.appendText(`${p.message}\n`);
			const lines = this.logEl.textContent?.split("\n") ?? [];
			if (lines.length > 200) this.logEl.setText(lines.slice(-200).join("\n"));
		}
	}

	private async runAll(): Promise<void> {
		for (let i = 0; i < this.steps.length; i++) {
			if (this.ac.signal.aborted) break;
			this.paintSteps(i);
			this.barEl.addClass("is-indeterminate");
			this.barFill.setCssProps({ "--ytdlp-progress": "0%" });
			try {
				const msg = await this.steps[i].run((p) => this.report(p), this.ac.signal);
				this.outcome.messages.push(`✓ ${msg}`);
			} catch (e) {
				const cancelled = this.ac.signal.aborted || (e as Error)?.name === "InstallCancelledError";
				if (cancelled) {
					this.outcome.cancelled = true;
					this.outcome.ok = false;
					this.outcome.messages.push("✗ Cancelled");
					break;
				}
				this.outcome.ok = false;
				this.outcome.messages.push(`✗ ${this.steps[i].title}: ${(e as Error)?.message ?? e}`);
			}
		}
		this.running = false;
		this.paintSteps(this.steps.length);
		this.barEl.removeClass("is-indeterminate");
		if (this.outcome.ok) this.barFill.setCssProps({ "--ytdlp-progress": "100%" });
		this.barEl.toggleClass("is-error", !this.outcome.ok);
		this.stageEl.empty();
		this.stageEl.toggleClass("is-error", !this.outcome.ok);
		for (const m of this.outcome.messages) this.stageEl.createDiv({ text: m });
		this.cancelBtn.setText("Close");
		this.cancelBtn.addClass("mod-cta");
		if (this.outcome.ok) window.setTimeout(() => this.close(), 1800);
	}

	override onClose(): void {
		if (this.running) this.ac.abort();
		this.contentEl.empty();
		this.resolve(this.outcome);
	}
}

/** Run one or more steps in a progress dialog. Resolves when the dialog closes. */
export function runWithProgress(app: App, title: string, steps: TaskStep[]): Promise<ProgressOutcome> {
	return new Promise((resolve) => new InstallProgressModal(app, title, steps, resolve).open());
}
