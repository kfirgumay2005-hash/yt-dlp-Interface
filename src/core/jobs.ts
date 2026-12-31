/** The download job model, shared by the queue, the engine and the UI. Pure (types + helpers). */

import type { AudioFormat, Container } from "./presets.ts";

export type JobState =
	| "queued"
	| "fetching"
	| "downloading"
	| "merging"
	| "postprocessing"
	| "done"
	| "failed"
	| "cancelled"
	| "interrupted";

export const ACTIVE_STATES: readonly JobState[] = ["fetching", "downloading", "merging", "postprocessing"];
export const FINISHED_STATES: readonly JobState[] = ["done", "failed", "cancelled", "interrupted"];

export type Destination =
	/** A folder inside the vault ("" = vault root). */
	| { kind: "vault"; folder: string }
	/** Follow Obsidian's "Default location for new attachments", relative to `sourcePath` (a note). */
	| { kind: "attachments"; sourcePath: string }
	/** An absolute folder outside the vault. */
	| { kind: "external"; path: string };

export interface ClipRange {
	/** Seconds. */
	start: number;
	/** Seconds; must be > start. null = until the end. */
	end: number | null;
}

export interface GifOptions {
	fps: number;
	width: number;
	keepSource: boolean;
}

export interface SeriesInfo {
	name: string;
	season: number;
	/** Episode number of this job. */
	episode: number;
	padding: number;
	includeTitle: boolean;
}

export interface NoteTarget {
	/** Vault path of the note. */
	path: string;
	/** "cursor": insert at the given position; "replace": replace the link text found at it. */
	mode: "cursor" | "replace" | "append";
	line?: number;
	ch?: number;
	/** For "replace": the exact link text to replace (e.g. "[x](https://…)" or the bare URL). */
	linkText?: string;
}

export interface JobOverrides {
	container?: Container;
	maxHeight?: number;
	audioFormat?: AudioFormat;
	subtitles?: boolean;
	/** File name without extension; replaces the output template. */
	fileName?: string;
	clip?: ClipRange;
	gif?: GifOptions;
	extraArgs?: string;
	/** "Save offline": separate video and audio files (no ffmpeg), for the yt-dlp-offline block. */
	offline?: { height: number };
}

export interface JobProgress {
	percent: number | null;
	downloadedBytes: number | null;
	totalBytes: number | null;
	speed: number | null;
	eta: number | null;
	fragmentIndex: number | null;
	fragmentCount: number | null;
	/** Which stream of how many (video + audio = 2). */
	part: number;
	parts: number;
	/** Human text for what's happening right now. */
	stage: string;
}

export interface DownloadJob {
	id: string;
	url: string;
	presetId: string;
	overrides: JobOverrides;
	destination: Destination;
	/** Insert an embed into a note when done. */
	note?: NoteTarget;
	series?: SeriesInfo;
	/** Download this playlist (instead of --no-playlist), optionally only these items ("1-5,8"). */
	playlist?: { items?: string; confirmed: boolean };

	state: JobState;
	title?: string;
	channel?: string;
	duration?: number;
	thumbnail?: string;
	progress: JobProgress;
	createdAt: number;
	startedAt?: number;
	finishedAt?: number;
	error?: string;
	/** The error looks like an outdated yt-dlp (suggest updating). */
	outdatedHint?: boolean;
	warnings: string[];
	/** Final files (vault-relative paths, or absolute for external destinations). */
	files: string[];
	/** The exact argument list of the last run (for the log). */
	args?: string[];
	/** Domains temporarily unblocked in the hosts file for this job. */
	unblocked?: string[];
}

export function emptyProgress(): JobProgress {
	return {
		percent: null,
		downloadedBytes: null,
		totalBytes: null,
		speed: null,
		eta: null,
		fragmentIndex: null,
		fragmentCount: null,
		part: 1,
		parts: 1,
		stage: "Waiting",
	};
}

let seq = 0;
export function newJobId(now = Date.now()): string {
	seq = (seq + 1) % 1_000_000;
	return `${now.toString(36)}-${seq.toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;
}

export function isActive(j: Pick<DownloadJob, "state">): boolean {
	return ACTIVE_STATES.includes(j.state);
}

export function isFinished(j: Pick<DownloadJob, "state">): boolean {
	return FINISHED_STATES.includes(j.state);
}

/** What survives a reload: everything except running state, which becomes "interrupted". */
export function restoreJobs(saved: unknown): DownloadJob[] {
	if (!Array.isArray(saved)) return [];
	const out: DownloadJob[] = [];
	for (const raw of saved) {
		if (!raw || typeof raw !== "object") continue;
		const j = raw as DownloadJob;
		if (typeof j.id !== "string" || typeof j.url !== "string" || typeof j.presetId !== "string") continue;
		const job: DownloadJob = {
			...j,
			overrides: j.overrides ?? {},
			destination: j.destination ?? { kind: "vault", folder: "" },
			warnings: Array.isArray(j.warnings) ? j.warnings : [],
			files: Array.isArray(j.files) ? j.files : [],
			progress: { ...emptyProgress(), ...(j.progress ?? {}) },
		};
		if (isActive(job)) {
			job.state = "interrupted";
			job.error = "Interrupted when Obsidian closed or the plugin reloaded. Retry to start again.";
			job.progress = { ...emptyProgress(), stage: "Interrupted" };
		}
		out.push(job);
	}
	return out;
}

export function stateLabel(s: JobState): string {
	switch (s) {
		case "queued":
			return "Queued";
		case "fetching":
			return "Fetching info";
		case "downloading":
			return "Downloading";
		case "merging":
			return "Merging";
		case "postprocessing":
			return "Post-processing";
		case "done":
			return "Done";
		case "failed":
			return "Failed";
		case "cancelled":
			return "Cancelled";
		case "interrupted":
			return "Interrupted — retry";
	}
}
