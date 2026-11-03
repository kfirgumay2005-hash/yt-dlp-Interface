/** Queue tab: every job with thumbnail, state, progress, speed, ETA and its actions. */

import { Menu, Notice, setIcon, TFile } from "obsidian";
import { isActive, isFinished, stateLabel, type DownloadJob } from "../../core/jobs.ts";
import { displayCommand } from "../../core/shellwords.ts";
import { formatDuration } from "../../core/timecode.ts";
import { formatBytes } from "../../tools/download.ts";
import { shortUrl } from "../../download/service.ts";
import type YtDlpPlugin from "../../main.ts";
import type { PanelTab, YtDlpView } from "./view.ts";
import { asyncHandler } from "../../core/async.ts";

function destLabel(job: DownloadJob): string {
	const d = job.destination;
	if (d.kind === "vault") return d.folder || "Vault root";
	if (d.kind === "external") return d.path;
	return "Attachment folder";
}

export class QueueTab implements PanelTab {
	readonly id = "queue" as const;
	readonly title = "Queue";
	readonly icon = "list-video";
	private plugin: YtDlpPlugin;
	private view: YtDlpView;
	private listEl: HTMLElement | null = null;
	private headEl: HTMLElement | null = null;
	private rows = new Map<string, HTMLElement>();
	private unsub: (() => void) | null = null;
	private frame = 0;
	private pending = new Set<string>();
	private fullPending = false;

	constructor(plugin: YtDlpPlugin, view: YtDlpView) {
		this.plugin = plugin;
		this.view = view;
	}

	badge(): string {
		const n = this.plugin.downloads.queue.activeCount() + this.plugin.downloads.queue.queuedCount();
		return n ? String(n) : "";
	}

	render(el: HTMLElement): void {
		this.headEl = el.createDiv({ cls: "ytdlp-queue-head" });
		this.listEl = el.createDiv({ cls: "ytdlp-queue-list" });
		this.paintAll();
		this.unsub = this.plugin.downloads.queue.subscribe((job) => {
			if (job) this.pending.add(job.id);
			else this.fullPending = true;
			if (!this.frame) this.frame = window.requestAnimationFrame(() => this.flush());
		});
	}

	destroy(): void {
		this.unsub?.();
		this.unsub = null;
		if (this.frame) window.cancelAnimationFrame(this.frame);
		this.frame = 0;
		this.rows.clear();
		this.listEl = this.headEl = null;
	}

	private flush(): void {
		this.frame = 0;
		if (this.fullPending) {
			this.fullPending = false;
			this.pending.clear();
			this.paintAll();
			return;
		}
		for (const id of this.pending) {
			const job = this.plugin.downloads.queue.get(id);
			const row = this.rows.get(id);
			if (job && row) this.paintRow(row, job);
			else this.fullPending = true;
		}
		this.pending.clear();
		this.paintHead();
		if (this.fullPending) this.flush();
	}

	private paintHead(): void {
		const h = this.headEl;
		if (!h) return;
		h.empty();
		const q = this.plugin.downloads.queue;
		const active = q.activeCount();
		const queued = q.queuedCount();
		const failed = q.jobs.filter((j) => j.state === "failed" || j.state === "interrupted").length;
		h.createDiv({ cls: "ytdlp-queue-summary", text: q.jobs.length === 0 ? "" : `${active} running · ${queued} waiting${failed ? ` · ${failed} failed` : ""}` });
		const actions = h.createDiv({ cls: "ytdlp-queue-actions" });
		const btn = (icon: string, label: string, fn: () => void, disabled: boolean) => {
			const b = actions.createEl("button", { cls: "clickable-icon", attr: { "aria-label": label, type: "button" } });
			setIcon(b, icon);
			b.disabled = disabled;
			b.addEventListener("click", fn);
		};
		btn("rotate-ccw", "Retry failed", () => this.plugin.downloads.queue.retryFailed(), failed === 0);
		btn("square", "Cancel all", () => this.plugin.downloads.queue.cancelAll(), active + queued === 0);
		btn("list-x", "Clear finished", () => this.plugin.downloads.queue.clearFinished(), !q.jobs.some((j) => j.state === "done" || j.state === "cancelled"));
		this.view.paintTabBar();
	}

	private paintAll(): void {
		const list = this.listEl;
		if (!list) return;
		list.empty();
		this.rows.clear();
		this.paintHead();
		const jobs = [...this.plugin.downloads.queue.jobs].reverse();
		if (jobs.length === 0) {
			const e = list.createDiv({ cls: "ytdlp-empty" });
			e.createDiv({ text: "No downloads yet." });
			const go = e.createEl("button", { text: "Start a download", cls: "mod-cta" });
			go.addEventListener("click", () => this.view.show("download"));
			return;
		}
		for (const job of jobs) {
			const row = list.createDiv({ cls: "ytdlp-job" });
			row.dataset.ytdlpJob = job.id;
			this.rows.set(job.id, row);
			this.paintRow(row, job);
		}
	}

	private paintRow(row: HTMLElement, job: DownloadJob): void {
		row.empty();
		row.className = `ytdlp-job is-${job.state}`;
		const thumb = row.createDiv({ cls: "ytdlp-job-thumb" });
		if (job.thumbnail && /^https?:\/\//.test(job.thumbnail)) {
			const img = thumb.createEl("img", { attr: { src: job.thumbnail, alt: "", loading: "lazy", referrerpolicy: "no-referrer" } });
			img.addEventListener("error", () => {
				img.remove();
				setIcon(thumb, "film");
			});
		} else setIcon(thumb, "film");
		if (job.duration) thumb.createSpan({ cls: "ytdlp-job-duration", text: formatDuration(job.duration) });

		const main = row.createDiv({ cls: "ytdlp-job-main" });
		main.createDiv({ cls: "ytdlp-job-title", text: job.title ?? shortUrl(job.url), attr: { title: job.title ?? job.url } });
		const meta = main.createDiv({ cls: "ytdlp-job-meta" });
		meta.createSpan({ cls: `ytdlp-job-state is-${job.state}`, text: stateLabel(job.state) });
		meta.createSpan({ text: this.plugin.downloads.engine.preset(job.presetId).name });
		meta.createSpan({ text: `→ ${destLabel(job)}` });

		if (isActive(job) || job.state === "queued") {
			const p = job.progress;
			const bar = main.createDiv({ cls: "ytdlp-progress-bar" });
			const fill = bar.createDiv({ cls: "ytdlp-progress-fill" });
			if (p.percent === null || job.state === "fetching" || job.state === "merging" || job.state === "postprocessing") bar.addClass("is-indeterminate");
			else fill.setCssProps({ "--ytdlp-progress": `${Math.round(p.percent)}%` });
			if (job.state === "queued") bar.addClass("is-waiting");
			const parts: string[] = [p.stage];
			if (p.percent !== null && job.state === "downloading") parts.push(`${p.percent.toFixed(1)}%`);
			if (p.totalBytes) parts.push(formatBytes(p.totalBytes));
			if (p.speed) parts.push(`${formatBytes(p.speed)}/s`);
			if (p.eta !== null && p.eta > 0) parts.push(`ETA ${formatDuration(p.eta)}`);
			if (p.fragmentCount) parts.push(`frag ${p.fragmentIndex ?? 0}/${p.fragmentCount}`);
			main.createDiv({ cls: "ytdlp-job-progress", text: parts.join(" · ") });
		}
		if (job.error && (job.state === "failed" || job.state === "interrupted")) {
			main.createDiv({ cls: "ytdlp-job-error", text: job.error });
			if (job.outdatedHint) {
				const hint = main.createDiv({ cls: "ytdlp-job-hint" });
				hint.appendText("This often means yt-dlp is out of date. ");
				const up = hint.createEl("button", { text: "Update now", cls: "mod-cta ytdlp-small-btn" });
				up.addEventListener("click", asyncHandler(async () => {
					await this.plugin.toolService.checkForUpdates(true);
					if (await this.plugin.toolService.update("yt-dlp")) this.plugin.downloads.queue.retry(job.id);
				}));
			}
		}
		if (job.state === "done" && job.files.length) {
			main.createDiv({ cls: "ytdlp-job-files ytdlp-muted", text: job.files.map((f) => f.split(/[\\/]/).pop()).join(", ") });
		}

		const actions = row.createDiv({ cls: "ytdlp-job-actions" });
		const icon = (name: string, label: string, fn: () => void, cls = "") => {
			const b = actions.createEl("button", { cls: `clickable-icon ${cls}`, attr: { "aria-label": label, type: "button" } });
			setIcon(b, name);
			b.addEventListener("click", (e) => {
				e.stopPropagation();
				fn();
			});
		};
		const q = this.plugin.downloads.queue;
		if (isActive(job) || job.state === "queued") icon("x", "Cancel", () => q.cancel(job.id));
		if (isFinished(job) && job.state !== "done") icon("rotate-ccw", "Retry", () => q.retry(job.id));
		if (job.state === "done" && job.files[0]) icon("play", "Open file", () => void this.plugin.downloads.openFile(job, job.files[0]));
		icon("more-vertical", "More", () => {});
		const more = actions.lastElementChild as HTMLElement;
		more.onclick = (e) => {
			e.stopPropagation();
			this.menu(job).showAtMouseEvent(e);
		};
		row.oncontextmenu = (e) => {
			e.preventDefault();
			this.menu(job).showAtMouseEvent(e);
		};
	}

	private menu(job: DownloadJob): Menu {
		const m = new Menu();
		const q = this.plugin.downloads.queue;
		const dl = this.plugin.downloads;
		if (isActive(job) || job.state === "queued") m.addItem((i) => i.setTitle("Cancel").setIcon("x").onClick(() => q.cancel(job.id)));
		if (isFinished(job)) m.addItem((i) => i.setTitle(job.state === "done" ? "Download again" : "Retry").setIcon("rotate-ccw").onClick(() => q.retry(job.id)));
		if (job.state === "done" && job.files[0]) {
			const main = job.files[0];
			m.addItem((i) => i.setTitle("Open file").setIcon("play").onClick(() => void dl.openFile(job, main)));
			m.addItem((i) => i.setTitle("Show in system explorer").setIcon("folder-open").onClick(() => dl.reveal(job, main)));
		}
		if (job.note?.path) {
			const notePath = job.note.path;
			m.addItem((i) =>
				i
					.setTitle("Open the note it was inserted into")
					.setIcon("file-text")
					.onClick(async () => {
						const f = this.plugin.app.vault.getAbstractFileByPath(notePath);
						if (f instanceof TFile) await this.plugin.app.workspace.getLeaf(false).openFile(f);
						else new Notice("That note no longer exists.");
					}),
			);
		}
		m.addSeparator();
		m.addItem((i) =>
			i
				.setTitle("Copy link")
				.setIcon("link")
				.onClick(async () => {
					await navigator.clipboard.writeText(job.url);
					new Notice("Link copied.");
				}),
		);
		if (job.error)
			m.addItem((i) =>
				i
					.setTitle("Copy error")
					.setIcon("copy")
					.onClick(async () => {
						await navigator.clipboard.writeText(`${job.error}\n\n${job.url}${job.args ? `\n${displayCommand(job.args[0], job.args.slice(1))}` : ""}`);
						new Notice("Error copied.");
					}),
			);
		if (job.args)
			m.addItem((i) =>
				i
					.setTitle("Copy command")
					.setIcon("terminal")
					.onClick(async () => {
						await navigator.clipboard.writeText(displayCommand(job.args![0], job.args!.slice(1)));
						new Notice("Command copied.");
					}),
			);
		m.addSeparator();
		m.addItem((i) =>
			i
				.setTitle(isActive(job) ? "Cancel and remove" : "Remove from list")
				.setIcon("trash-2")
				.onClick(() => q.remove(job.id)),
		);
		return m;
	}
}
