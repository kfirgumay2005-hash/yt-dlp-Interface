/**
 * The front door for downloads: every entry point (panel, context menu, commands) calls
 * `startDownloads`. It checks tools (opening the setup dialog when needed), resolves the
 * destination, runs pre-flight checks (update notice, hosts-file block), and queues the jobs.
 * Also owns the start / done / failed notices.
 */

import * as path from "node:path";
import { Notice, TFile, debounce } from "obsidian";
import { emptyProgress, newJobId, type Destination, type DownloadJob, type JobOverrides, type NoteTarget, type SeriesInfo } from "../core/jobs.ts";
import { log } from "../core/log.ts";
import { requiredTools } from "../core/presets.ts";
import type YtDlpPlugin from "../main.ts";
import { choose } from "../ui/choiceModal.ts";
import { favoriteDestination, pickDestination } from "../ui/destinationPicker.ts";
import { openPath, showItemInFolder } from "../ui/system.ts";
import { DownloadEngine, type MediaInfo } from "./engine.ts";
import { DownloadQueue } from "./queue.ts";
import { asyncHandler } from "../core/async.ts";

export interface DownloadRequest {
	url: string;
	presetId?: string;
	overrides?: JobOverrides;
	/** Default: from settings. "ask" opens the folder picker. */
	destination?: Destination | "default" | "ask";
	note?: NoteTarget;
	series?: SeriesInfo;
	playlist?: { items?: string; confirmed: boolean };
	/** Known metadata (e.g. from search results), shown before the info lookup finishes. */
	title?: string;
	thumbnail?: string;
	duration?: number;
	channel?: string;
}

/** Runs before jobs are queued; may change them, or return false to cancel. */
export type Preflight = (jobs: DownloadJob[]) => Promise<boolean>;

export class DownloadService {
	private plugin: YtDlpPlugin;
	readonly engine: DownloadEngine;
	readonly queue: DownloadQueue;
	preflights: Preflight[] = [];
	/** Called when a job finishes successfully (library, note insertion…). */
	onDone: Array<(job: DownloadJob) => Promise<void> | void> = [];
	/** Called when a job finishes in any way (done, failed, cancelled). */
	onFinishedAny: Array<(job: DownloadJob) => void> = [];

	constructor(plugin: YtDlpPlugin) {
		this.plugin = plugin;
		this.engine = new DownloadEngine(plugin, {
			confirmPlaylist: (job, info) => this.confirmPlaylist(job, info),
			onConflict: async (name) => {
				const r = await choose(plugin.app, {
					title: "File already exists",
					message: `“${name}” is already in the destination folder.`,
					choices: [
						{ id: "skip", label: "Skip" },
						{ id: "replace", label: "Replace", warning: true },
						{ id: "rename", label: "Keep both", cta: true },
					],
				});
				return r.choice ?? "rename";
			},
		});
		const persist = debounce(() => {
			plugin.state.queue = this.queue.jobs;
			void plugin.savePersisted();
		}, 1000, true);
		this.queue = new DownloadQueue(
			{
				runner: (job, ctl) => this.engine.run(job, ctl),
				concurrency: () => plugin.settings.concurrency,
				persist,
				onFinished: (job) => void this.finished(job),
			},
			plugin.state.queue,
		);
	}

	/** Default destination from settings. Returns "ask" when the user wants to choose every time. */
	defaultDestination(sourcePath: string): Destination | "ask" {
		const s = this.plugin.settings;
		switch (s.destinationMode) {
			case "custom":
				return favoriteDestination(s.customFolder);
			case "favorite": {
				const f = s.favorites[0];
				return f?.folder ? favoriteDestination(f.folder) : { kind: "attachments", sourcePath };
			}
			case "ask":
				return "ask";
			default:
				return { kind: "attachments", sourcePath };
		}
	}

	private activeNotePath(): string {
		return this.plugin.app.workspace.getActiveFile()?.path ?? "";
	}

	/** Queue downloads. Resolves with the queued jobs (empty when the user cancelled). */
	async startDownloads(requests: DownloadRequest[]): Promise<DownloadJob[]> {
		if (requests.length === 0) return [];
		const s = this.plugin.settings;
		const presets = requests.map((r) => this.engine.preset(r.presetId ?? s.defaultPresetId));

		// 1. Tools (lazy setup).
		const needed = new Set<"yt-dlp" | "ffmpeg">();
		presets.forEach((p, i) => {
			if (requests[i].overrides?.offline) needed.add("yt-dlp");
			else requiredTools(p, { subtitlesEmbed: !!(requests[i].overrides?.subtitles ?? s.subtitlesEnabled), cut: !!requests[i].overrides?.clip }).forEach((t) => needed.add(t));
		});
		const req = [...needed];
		const reason = req.includes("ffmpeg")
			? "This download needs yt-dlp, and ffmpeg to merge video and audio or convert the file."
			: "This download needs yt-dlp.";
		const ready = await this.plugin.ensureTools(req, reason);
		if (!this.plugin.tools.get("yt-dlp").found) {
			if (!ready) new Notice("The download was not started: yt-dlp isn't installed.");
			return [];
		}
		if (!ready) log.warn("Continuing without ffmpeg; merging or converting may fail.");

		// 2. Destinations.
		const notePath = this.activeNotePath();
		let asked: Destination | null | undefined;
		const jobs: DownloadJob[] = [];
		for (let i = 0; i < requests.length; i++) {
			const r = requests[i];
			let dest = r.destination && r.destination !== "default" ? r.destination : this.defaultDestination(r.note?.path ?? notePath);
			if (dest === "ask") {
				if (asked === undefined) asked = await pickDestination(this.plugin, r.note?.path ?? notePath);
				if (!asked) {
					new Notice("Download cancelled: no folder chosen.");
					return [];
				}
				dest = asked;
			}
			jobs.push({
				id: newJobId(),
				url: r.url.trim(),
				presetId: presets[i].id,
				overrides: r.overrides ?? {},
				destination: dest,
				note: r.note,
				series: r.series,
				playlist: r.playlist,
				state: "queued",
				title: r.title,
				thumbnail: r.thumbnail,
				duration: r.duration,
				channel: r.channel,
				progress: emptyProgress(),
				createdAt: Date.now(),
				warnings: [],
				files: [],
			});
		}

		// 3. Pre-flight: update notice (non-blocking), hosts-file block, …
		void this.plugin.toolService.beforeDownload().catch((e) => log.debug("beforeDownload failed", e));
		for (const pf of this.preflights) {
			if (!(await pf(jobs))) return [];
		}

		this.queue.add(jobs);
		const first = jobs[0];
		new Notice(jobs.length === 1 ? `Download queued: ${first.title ?? shortUrl(first.url)}` : `${jobs.length} downloads queued`, 3000);
		return jobs;
	}

	private async confirmPlaylist(job: DownloadJob, info: MediaInfo): Promise<boolean> {
		this.queue.setPaused(true);
		try {
			const count = info.playlistCount ?? info.entries.length;
			const frag = createFragment();
			frag.createEl("p", { text: `This link is a playlist or channel${info.title ? `: “${info.title}”` : ""}, with ${count || "an unknown number of"} item${count === 1 ? "" : "s"}.` });
			frag.createEl("p", { cls: "ytdlp-muted", text: "Download all of them, or only some (for example 1-5,8)." });
			const r = await choose(this.plugin.app, {
				title: "Download a whole playlist?",
				message: frag,
				input: { label: "Items (optional)", placeholder: count ? `1-${count}` : "1-10" },
				choices: [
					{ id: "cancel", label: "Cancel" },
					{ id: "all", label: count ? `Download ${count} item${count === 1 ? "" : "s"}` : "Download all", cta: true },
				],
			});
			if (r.choice !== "all") return false;
			job.playlist = { confirmed: true, items: r.input.trim() || undefined };
			return true;
		} finally {
			this.queue.setPaused(false);
		}
	}

	private async finished(job: DownloadJob): Promise<void> {
		const title = job.title ?? shortUrl(job.url);
		for (const fn of this.onFinishedAny) {
			try {
				fn(job);
			} catch (e) {
				log.error("Finish hook failed", e);
			}
		}
		if (job.state === "done") {
			for (const fn of this.onDone) {
				try {
					await fn(job);
				} catch (e) {
					log.error("After-download step failed", e);
				}
			}
			log.info(`Download finished: ${title}`, job.files.join("\n"));
			this.doneNotice(job, title);
		} else if (job.state === "failed") {
			this.failedNotice(job, title);
		}
	}

	private doneNotice(job: DownloadJob, title: string): void {
		if (this.plugin.settings.quietDoneNotices) {
			new Notice(`Downloaded: ${title}`, 2500);
			return;
		}
		const frag = createFragment();
		const box = frag.createDiv({ cls: "ytdlp-notice" });
		box.createDiv({ cls: "ytdlp-notice-title", text: `Downloaded: ${title}` });
		const row = box.createDiv({ cls: "ytdlp-offer-row" });
		const n = new Notice(frag, 8000);
		const main = job.files[0];
		if (main) {
			const open = row.createEl("button", { text: "Open", cls: "mod-cta" });
			open.addEventListener("click", (e) => {
				e.stopPropagation();
				n.hide();
				void this.openFile(job, main);
			});
			const reveal = row.createEl("button", { text: "Show in folder" });
			reveal.addEventListener("click", (e) => {
				e.stopPropagation();
				n.hide();
				this.reveal(job, main);
			});
		}
	}

	private failedNotice(job: DownloadJob, title: string): void {
		const frag = createFragment();
		const box = frag.createDiv({ cls: "ytdlp-notice is-error" });
		box.createDiv({ cls: "ytdlp-notice-title", text: `Download failed: ${title}` });
		if (job.error) box.createDiv({ cls: "ytdlp-notice-detail", text: job.error.slice(0, 300) });
		if (job.outdatedHint) box.createDiv({ cls: "ytdlp-notice-detail", text: "This often means yt-dlp is out of date." });
		const row = box.createDiv({ cls: "ytdlp-offer-row" });
		const n = new Notice(frag, 15_000);
		if (job.outdatedHint) {
			const upd = row.createEl("button", { text: "Update now", cls: "mod-cta" });
			upd.addEventListener("click", asyncHandler(async (e) => {
				e.stopPropagation();
				n.hide();
				await this.plugin.toolService.checkForUpdates(true);
				const ok = this.plugin.toolService.updateAvailable("yt-dlp") ? await this.plugin.toolService.update("yt-dlp") : false;
				if (!ok && !this.plugin.toolService.updateAvailable("yt-dlp")) new Notice("yt-dlp is already the newest version on this channel. Try the nightly channel in Settings → Updates.");
				if (ok) this.queue.retry(job.id);
			}));
		}
		const retry = row.createEl("button", { text: "Retry" });
		retry.addEventListener("click", (e) => {
			e.stopPropagation();
			n.hide();
			this.queue.retry(job.id);
		});
		const logBtn = row.createEl("button", { text: "Show log" });
		logBtn.addEventListener("click", (e) => {
			e.stopPropagation();
			n.hide();
			this.plugin.showLog();
		});
	}

	/** Absolute path of a job's file (vault paths are relative). */
	absolutePath(job: DownloadJob, file: string): string {
		if (job.destination.kind === "external" || path.isAbsolute(file)) return file;
		return path.join(this.plugin.vaultBasePath(), ...file.split("/"));
	}

	async openFile(job: DownloadJob, file: string): Promise<void> {
		if (job.destination.kind !== "external") {
			const f = this.plugin.app.vault.getAbstractFileByPath(file);
			if (f instanceof TFile) {
				await this.plugin.app.workspace.getLeaf(true).openFile(f);
				return;
			}
		}
		if (!(await openPath(this.absolutePath(job, file)))) new Notice("Couldn't open the file.");
	}

	reveal(job: DownloadJob, file: string): void {
		showItemInFolder(this.absolutePath(job, file));
	}
}

export function shortUrl(url: string): string {
	try {
		const u = new URL(url);
		return `${u.hostname.replace(/^www\./, "")}${u.pathname.length > 1 ? u.pathname.slice(0, 30) : ""}`;
	} catch {
		return url.slice(0, 40);
	}
}
