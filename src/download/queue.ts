/**
 * The global download queue: runs up to N jobs at once, cancel / retry / remove, and notifies
 * listeners of every change. No Obsidian imports, so it is tested with a fake runner.
 */

import { emptyProgress, isActive, isFinished, type DownloadJob } from "../core/jobs.ts";
import { log } from "../core/log.ts";

export class JobCancelled extends Error {
	constructor() {
		super("Cancelled");
		this.name = "JobCancelled";
	}
}

export interface RunControl {
	signal: AbortSignal;
	/** Tell listeners the job changed (progress, state…). Throttling is the caller's business. */
	changed: () => void;
}

export type Runner = (job: DownloadJob, ctl: RunControl) => Promise<void>;

export type QueueListener = (job: DownloadJob | null) => void;

export interface QueueOptions {
	runner: Runner;
	concurrency: () => number;
	/** Called (debounced by the caller if needed) whenever the persisted queue should be saved. */
	persist: () => void;
	/** Called when a job reaches done / failed / cancelled. */
	onFinished?: (job: DownloadJob) => void;
}

export class DownloadQueue {
	jobs: DownloadJob[] = [];
	private running = new Map<string, AbortController>();
	private listeners = new Set<QueueListener>();
	private opts: QueueOptions;
	private paused = false;

	constructor(opts: QueueOptions, restored: DownloadJob[] = []) {
		this.opts = opts;
		this.jobs = restored;
	}

	subscribe(l: QueueListener): () => void {
		this.listeners.add(l);
		return () => this.listeners.delete(l);
	}

	private emit(job: DownloadJob | null): void {
		for (const l of this.listeners) {
			try {
				l(job);
			} catch (e) {
				log.error("Queue listener failed", e);
			}
		}
	}

	get(id: string): DownloadJob | undefined {
		return this.jobs.find((j) => j.id === id);
	}

	activeCount(): number {
		return this.running.size;
	}

	queuedCount(): number {
		return this.jobs.filter((j) => j.state === "queued").length;
	}

	add(jobs: DownloadJob | DownloadJob[]): void {
		for (const j of Array.isArray(jobs) ? jobs : [jobs]) this.jobs.push(j);
		this.opts.persist();
		this.emit(null);
		this.pump();
	}

	/** Hold new starts (used while a confirmation or a setup dialog is open). */
	setPaused(p: boolean): void {
		this.paused = p;
		if (!p) this.pump();
	}

	pump(): void {
		if (this.paused) return;
		while (this.running.size < Math.max(1, this.opts.concurrency())) {
			const next = this.jobs.find((j) => j.state === "queued" && !this.running.has(j.id));
			if (!next) break;
			void this.start(next);
		}
	}

	private async start(job: DownloadJob): Promise<void> {
		const ac = new AbortController();
		this.running.set(job.id, ac);
		job.state = "fetching";
		job.startedAt = Date.now();
		job.error = undefined;
		job.outdatedHint = undefined;
		job.progress = { ...emptyProgress(), stage: "Starting" };
		this.opts.persist();
		this.emit(job);
		try {
			await this.opts.runner(job, { signal: ac.signal, changed: () => this.emit(job) });
			if (ac.signal.aborted) throw new JobCancelled();
			job.state = "done";
			job.progress = { ...job.progress, percent: 100, stage: "Done", speed: null, eta: null };
		} catch (e) {
			if (this.shuttingDown) {
				// Leave the job "active" in the saved queue; it is restored as "interrupted".
				this.running.delete(job.id);
				return;
			}
			if (ac.signal.aborted || e instanceof JobCancelled) {
				job.state = "cancelled";
				job.progress = { ...job.progress, stage: "Cancelled", speed: null, eta: null };
			} else {
				job.state = "failed";
				job.error = (e as Error)?.message ?? String(e);
				job.progress = { ...job.progress, stage: "Failed", speed: null, eta: null };
			}
		} finally {
			if (!this.shuttingDown) {
				job.finishedAt = Date.now();
				this.running.delete(job.id);
				this.opts.persist();
				this.emit(job);
				try {
					this.opts.onFinished?.(job);
				} catch (e) {
					log.error("onFinished failed", e);
				}
				this.pump();
			}
		}
	}

	cancel(id: string): void {
		const job = this.get(id);
		if (!job) return;
		const ac = this.running.get(id);
		if (ac) {
			ac.abort();
			job.progress = { ...job.progress, stage: "Cancelling…" };
			this.emit(job);
			return;
		}
		if (job.state === "queued") {
			job.state = "cancelled";
			job.finishedAt = Date.now();
			job.progress = { ...job.progress, stage: "Cancelled" };
			this.opts.persist();
			this.emit(job);
		}
	}

	cancelAll(): number {
		let n = 0;
		for (const j of this.jobs) {
			if (j.state === "queued" || isActive(j)) {
				this.cancel(j.id);
				n++;
			}
		}
		return n;
	}

	retry(id: string): void {
		const job = this.get(id);
		if (!job || !isFinished(job) || this.running.has(id)) return;
		job.state = "queued";
		job.error = undefined;
		job.outdatedHint = undefined;
		job.warnings = [];
		job.files = [];
		job.finishedAt = undefined;
		job.progress = emptyProgress();
		this.opts.persist();
		this.emit(job);
		this.pump();
	}

	retryFailed(): number {
		const failed = this.jobs.filter((j) => j.state === "failed" || j.state === "interrupted");
		for (const j of failed) this.retry(j.id);
		return failed.length;
	}

	remove(id: string): void {
		if (this.running.has(id)) this.cancel(id);
		const i = this.jobs.findIndex((j) => j.id === id);
		if (i < 0) return;
		if (isActive(this.jobs[i])) return; // removed once the cancel finishes
		this.jobs.splice(i, 1);
		this.opts.persist();
		this.emit(null);
	}

	clearFinished(): number {
		const before = this.jobs.length;
		this.jobs = this.jobs.filter((j) => !isFinished(j) || j.state === "failed" || j.state === "interrupted");
		const n = before - this.jobs.length;
		if (n) {
			this.opts.persist();
			this.emit(null);
		}
		return n;
	}

	/** The current download (for the status bar): the active job with the most progress. */
	current(): DownloadJob | undefined {
		return this.jobs.filter((j) => isActive(j)).sort((a, b) => (b.progress.percent ?? 0) - (a.progress.percent ?? 0))[0];
	}

	/** Stop everything (plugin unload): running jobs are killed and will show as interrupted. */
	shutdown(): void {
		this.shuttingDown = true;
		for (const ac of this.running.values()) ac.abort();
	}

	private shuttingDown = false;
}
