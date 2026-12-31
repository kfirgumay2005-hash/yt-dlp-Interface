/**
 * Runs one download job: fetch info (-J), build the arguments, run yt-dlp with live progress,
 * post-process, then move the results from the temp folder into the vault (or the chosen folder).
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { FileSystemAdapter, normalizePath, TFile, type App } from "obsidian";
import { buildDownloadArgs, buildInfoArgs, type BuildInput } from "../core/args.ts";
import { looksLikeOutdatedExtractor } from "../core/github.ts";
import type { Destination, DownloadJob } from "../core/jobs.ts";
import { log } from "../core/log.ts";
import { builtinPreset, DEFAULT_PRESET_ID, type Preset } from "../core/presets.ts";
import { parseLine, ProgressTracker } from "../core/progress.ts";
import { findPreset } from "../core/settings.ts";
import { displayCommand } from "../core/shellwords.ts";
import { sanitizeFolderPath } from "../core/filenames.ts";
import { startProcess, utf8Env, describeFailure } from "../process/run.ts";
import type YtDlpPlugin from "../main.ts";
import { listResults, placeFile, removeDirWithRetries, type ConflictChoice } from "./files.ts";
import { JobCancelled, type RunControl } from "./queue.ts";

/** What -J tells us before downloading. */
export interface MediaInfo {
	type: "video" | "playlist";
	id?: string;
	title?: string;
	channel?: string;
	duration?: number;
	thumbnail?: string;
	webpageUrl?: string;
	/** Playlist entries (flat): url + title. */
	entries: Array<{ url: string; title?: string; duration?: number; id?: string; thumbnail?: string; channel?: string }>;
	playlistCount?: number;
	extractor?: string;
	/** Available heights, for the quality menu. */
	heights: number[];
	subtitles: string[];
	autoSubtitles: string[];
}

export function parseInfo(json: unknown): MediaInfo {
	const j = (json ?? {}) as Record<string, unknown>;
	const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);
	const numv = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
	const thumbs = Array.isArray(j.thumbnails) ? (j.thumbnails as Array<Record<string, unknown>>) : [];
	const bestThumb = str(j.thumbnail) ?? str(thumbs[thumbs.length - 1]?.url);
	const entries = Array.isArray(j.entries)
		? (j.entries as Array<Record<string, unknown>>)
				.filter((e) => e && (str(e.url) || str(e.webpage_url) || str(e.id)))
				.map((e) => {
					const et = Array.isArray(e.thumbnails) ? (e.thumbnails as Array<Record<string, unknown>>) : [];
					const url = str(e.webpage_url) ?? str(e.url) ?? "";
					const id = str(e.id);
					return {
						url: /^https?:/.test(url) ? url : id && /youtube/i.test(str(j.extractor_key) ?? str(j.extractor) ?? "") ? `https://www.youtube.com/watch?v=${id}` : url,
						title: str(e.title),
						duration: numv(e.duration),
						id,
						thumbnail: str(e.thumbnail) ?? str(et[et.length - 1]?.url),
						channel: str(e.channel) ?? str(e.uploader),
					};
				})
		: [];
	const formats = Array.isArray(j.formats) ? (j.formats as Array<Record<string, unknown>>) : [];
	const heights = [...new Set(formats.map((f) => numv(f.height)).filter((h): h is number => !!h))].sort((a, b) => b - a);
	const subKeys = (v: unknown) => (v && typeof v === "object" ? Object.keys(v).filter((k) => k !== "live_chat") : []);
	return {
		type: j._type === "playlist" ? "playlist" : "video",
		id: str(j.id),
		title: str(j.title),
		channel: str(j.channel) ?? str(j.uploader) ?? str(j.playlist_uploader),
		duration: numv(j.duration),
		thumbnail: bestThumb,
		webpageUrl: str(j.webpage_url),
		entries,
		playlistCount: numv(j.playlist_count) ?? (entries.length || undefined),
		extractor: str(j.extractor_key) ?? str(j.extractor),
		heights,
		subtitles: subKeys(j.subtitles),
		autoSubtitles: subKeys(j.automatic_captions),
	};
}

export interface EngineHooks {
	/** A plain (non-video) playlist link: ask before downloading every item. */
	confirmPlaylist: (job: DownloadJob, info: MediaInfo) => Promise<boolean>;
	/** A file with that name exists at the destination. */
	onConflict: (fileName: string) => Promise<ConflictChoice>;
}

/** A post-processing step that runs on the files in the temp folder (GIF, subtitles…). */
export type PostProcessor = (ctx: PostContext) => Promise<void>;

export interface PostContext {
	job: DownloadJob;
	preset: Preset;
	tempDir: string;
	/** Absolute paths yt-dlp reported (after_move). May be changed by processors. */
	mainFiles: string[];
	signal: AbortSignal;
	stage: (text: string) => void;
}

export class DownloadEngine {
	private plugin: YtDlpPlugin;
	hooks: EngineHooks;
	postProcessors: PostProcessor[] = [];

	constructor(plugin: YtDlpPlugin, hooks: EngineHooks) {
		this.plugin = plugin;
		this.hooks = hooks;
	}

	private get app(): App {
		return this.plugin.app;
	}

	preset(id: string): Preset {
		return findPreset(this.plugin.settings, id) ?? findPreset(this.plugin.settings, this.plugin.settings.defaultPresetId) ?? builtinPreset(DEFAULT_PRESET_ID)!;
	}

	private ytdlp() {
		const cmd = this.plugin.tools.command("yt-dlp");
		if (!cmd) throw new Error("yt-dlp isn't installed. Open Settings → yt-dlp interface → Tools, or run “Open tools setup”.");
		return cmd;
	}

	private toolPaths(): { ffmpegPath?: string; denoPath?: string } {
		return { ffmpegPath: this.plugin.tools.command("ffmpeg")?.exe, denoPath: this.plugin.tools.command("deno")?.exe };
	}

	/** Run `yt-dlp -J` for a URL. */
	async fetchInfo(url: string, opts: { playlist?: boolean; flat?: boolean; signal?: AbortSignal; corporate?: boolean } = {}): Promise<MediaInfo> {
		const cmd = this.ytdlp();
		const network = this.plugin.networkOptions();
		if (opts.corporate) network.corporateNetwork = true;
		const args = buildInfoArgs(url, { network, ...this.toolPaths() }, { flat: opts.flat ?? true });
		if (!opts.playlist) args.splice(args.indexOf("--"), 0, "--no-playlist");
		else args.splice(args.indexOf("--"), 0, "--yes-playlist");
		log.debug("Fetching info", displayCommand(cmd.exe, [...cmd.prefixArgs, ...args]));
		const p = startProcess(cmd.exe, [...cmd.prefixArgs, ...args], { env: utf8Env(), signal: opts.signal, timeoutMs: 120_000, maxCapture: 64 * 1024 * 1024 });
		const r = await p.done;
		if (r.cancelled) throw new JobCancelled();
		if (r.code !== 0) {
			const err = (r.stderr.match(/ERROR:.*$/m)?.[0] ?? describeFailure(cmd.exe, r)).replace(/^ERROR:\s*/, "");
			if (!opts.corporate && !network.corporateNetwork && /CERTIFICATE_VERIFY_FAILED/i.test(r.stderr)) {
				log.warn("Certificate error; retrying with the system certificate store (--compat-options no-certifi)");
				return this.fetchInfo(url, { ...opts, corporate: true });
			}
			const e = new Error(err);
			(e as Error & { outdated?: boolean }).outdated = looksLikeOutdatedExtractor(r.stderr);
			throw e;
		}
		try {
			return parseInfo(JSON.parse(r.stdout));
		} catch {
			throw new Error("yt-dlp returned information the plugin couldn't read.");
		}
	}

	private tempDirFor(job: DownloadJob): string {
		return path.join(this.plugin.folderPath("tempFolder"), job.id);
	}

	/** The folder on this computer for an external destination, created if needed. */
	async prepareFolder(folder: string): Promise<string> {
		const local = this.plugin.localPath(folder);
		if (local !== path.normalize(folder)) log.info(`Using ${local} for ${folder} on this computer`);
		try {
			await fs.promises.mkdir(local, { recursive: true });
		} catch (e) {
			throw new Error(`Can't save to “${local}” on this computer. Choose another folder in Settings → yt-dlp interface → Folders. (${(e as Error).message})`);
		}
		return local;
	}

	/** The queue's runner. */
	async run(job: DownloadJob, ctl: RunControl): Promise<void> {
		// Settings and queued jobs may come from another computer: check the folder before downloading.
		if (job.destination.kind === "external") job.destination = { kind: "external", path: await this.prepareFolder(job.destination.path) };
		const preset = this.preset(job.presetId);
		const cmd = this.ytdlp();
		// 1. Info.
		if (!job.playlist || !job.title) {
			job.state = "fetching";
			job.progress.stage = "Fetching info";
			ctl.changed();
			try {
				const info = await this.fetchInfo(job.url, { playlist: !!job.playlist, signal: ctl.signal });
				job.title = job.title ?? info.title;
				job.channel = job.channel ?? info.channel;
				job.duration = job.duration ?? info.duration;
				job.thumbnail = job.thumbnail ?? info.thumbnail ?? info.entries[0]?.thumbnail;
				if (info.type === "playlist" && !job.playlist) {
					const ok = await this.hooks.confirmPlaylist(job, info);
					if (!ok) throw new JobCancelled();
					job.playlist = { confirmed: true };
				}
				ctl.changed();
			} catch (e) {
				if (e instanceof JobCancelled || ctl.signal.aborted) throw new JobCancelled();
				job.outdatedHint = !!(e as Error & { outdated?: boolean }).outdated;
				throw e;
			}
		}

		// 2. Download into a private temp folder.
		const tempDir = this.tempDirFor(job);
		await removeDirWithRetries(tempDir, 2);
		await fs.promises.mkdir(tempDir, { recursive: true });
		try {
			const tracker = await this.runYtDlp(job, preset, cmd, tempDir, ctl, false);

			// 3. Post-processing (GIF, subtitles cleanup/embedding…).
			const post: PostContext = {
				job,
				preset,
				tempDir,
				mainFiles: tracker.files.filter((f) => fs.existsSync(f)),
				signal: ctl.signal,
				stage: (text) => {
					job.state = "postprocessing";
					job.progress = { ...job.progress, stage: text, speed: null, eta: null };
					ctl.changed();
				},
			};
			for (const pp of this.postProcessors) {
				if (ctl.signal.aborted) throw new JobCancelled();
				await pp(post);
			}

			// 4. Move results into place.
			job.state = "postprocessing";
			job.progress = { ...job.progress, stage: "Saving", speed: null, eta: null };
			ctl.changed();
			const results = await listResults(tempDir);
			if (results.length === 0) throw new Error(job.warnings.length ? `Nothing was downloaded. ${job.warnings.slice(-1)[0]}` : "Nothing was downloaded.");
			// Main files first so the embed points at the video, not a subtitle.
			const mainSet = new Set(post.mainFiles.map((f) => path.resolve(f)));
			results.sort((a, b) => Number(mainSet.has(path.resolve(b))) - Number(mainSet.has(path.resolve(a))));
			job.files = await this.placeResults(job.destination, results);
			if (job.files.length === 0) throw new Error("All files were skipped.");
		} finally {
			void removeDirWithRetries(tempDir).then((ok) => {
				if (!ok) log.warn(`Couldn't remove the temp folder ${tempDir}`);
			});
		}
	}

	private async runYtDlp(
		job: DownloadJob,
		preset: Preset,
		cmd: { exe: string; prefixArgs: string[] },
		tempDir: string,
		ctl: RunControl,
		corporateRetry: boolean,
	): Promise<ProgressTracker> {
		const network = this.plugin.networkOptions();
		if (corporateRetry) network.corporateNetwork = true;
		const input: BuildInput = {
			url: job.url,
			preset,
			overrides: job.overrides,
			series: job.series,
			playlist: job.playlist,
			tempDir,
			...this.toolPaths(),
			platform: process.platform,
			download: this.plugin.downloadOptions(),
			network,
			subtitles: this.plugin.subtitleOptions(),
		};
		const args = buildDownloadArgs(input);
		job.args = [cmd.exe, ...cmd.prefixArgs, ...args];
		log.info(`Download started: ${job.title ?? job.url}`, displayCommand(cmd.exe, [...cmd.prefixArgs, ...args]));

		const tracker = new ProgressTracker();
		job.state = "downloading";
		job.progress = { ...job.progress, stage: "Starting download" };
		ctl.changed();
		let lastEmit = 0;
		const stderrTail: string[] = [];
		const onLine = (line: string, isErr: boolean) => {
			if (isErr) {
				stderrTail.push(line);
				if (stderrTail.length > 60) stderrTail.shift();
			}
			const ev = parseLine(line);
			if (ev.type === "other") {
				if (line.trim()) log.debug(line);
				return;
			}
			if (ev.type === "error") log.warn(`yt-dlp: ${ev.text}`);
			const visible = tracker.apply(ev);
			job.warnings = tracker.warnings.slice(-20);
			if (!visible) return;
			job.state = tracker.state;
			job.progress = { ...tracker.progress, percent: tracker.overallPercent() };
			const now = Date.now();
			if (now - lastEmit > 200 || ev.type !== "progress") {
				lastEmit = now;
				ctl.changed();
			}
		};
		const p = startProcess(cmd.exe, [...cmd.prefixArgs, ...args], {
			env: utf8Env(),
			cwd: tempDir,
			signal: ctl.signal,
			onStdoutLine: (l) => onLine(l, false),
			onStderrLine: (l) => onLine(l, true),
		});
		const r = await p.done;
		if (r.cancelled || ctl.signal.aborted) throw new JobCancelled();
		if (r.spawnError) throw new Error(describeFailure(cmd.exe, r));
		if (r.code !== 0) {
			const all = stderrTail.join("\n");
			if (!corporateRetry && !network.corporateNetwork && /CERTIFICATE_VERIFY_FAILED/i.test(all)) {
				log.warn("Certificate error; retrying with --compat-options no-certifi");
				return this.runYtDlp(job, preset, cmd, tempDir, ctl, true);
			}
			job.outdatedHint = looksLikeOutdatedExtractor(all);
			const msg = tracker.errors.slice(-1)[0] ?? stderrTail.filter((l) => l.trim()).slice(-1)[0] ?? `yt-dlp exited with code ${r.code}`;
			log.error(`Download failed: ${job.title ?? job.url}`, all);
			throw new Error(msg);
		}
		return tracker;
	}

	/** Absolute folder for an external destination, or the vault folder for vault destinations. */
	private vaultBase(): string {
		const a = this.app.vault.adapter;
		if (!(a instanceof FileSystemAdapter)) throw new Error("This vault isn't on the local file system.");
		return a.getBasePath();
	}

	/** Move files to a destination. Returns vault paths, or absolute paths for external folders. */
	async placeResults(dest: Destination, files: string[]): Promise<string[]> {
		const out: string[] = [];
		const onConflict = async (name: string): Promise<ConflictChoice> => (this.plugin.settings.overwrite === "ask" ? this.hooks.onConflict(name) : "rename");
		if (dest.kind === "external") {
			const folder = await this.prepareFolder(dest.path);
			for (const f of files) {
				const placed = await placeFile(f, folder, { onConflict });
				if (placed) out.push(placed);
			}
			return out;
		}
		const base = this.vaultBase();
		for (const f of files) {
			let folder: string;
			if (dest.kind === "attachments") {
				// Obsidian decides the folder (and a free name) from its attachment setting.
				const available = await this.app.fileManager.getAvailablePathForAttachment(path.basename(f), dest.sourcePath || undefined);
				folder = path.posix.dirname(normalizePath(available));
				if (folder === ".") folder = "";
			} else {
				folder = sanitizeFolderPath(dest.folder);
			}
			const placed = await placeFile(f, path.join(base, ...folder.split("/").filter(Boolean)), { onConflict });
			if (!placed) continue;
			const rel = normalizePath(path.relative(base, placed).split(path.sep).join("/"));
			out.push(rel);
		}
		// Wait (briefly) until Obsidian has indexed the new files, so embeds resolve.
		await this.waitForIndex(out);
		return out;
	}

	async waitForIndex(paths: string[], timeoutMs = 4000): Promise<void> {
		const start = Date.now();
		while (Date.now() - start < timeoutMs) {
			if (paths.every((p) => this.app.vault.getAbstractFileByPath(p) instanceof TFile)) return;
			await new Promise((r) => window.setTimeout(r, 150));
		}
	}
}
