/**
 * Detects yt-dlp, ffmpeg, ffprobe, deno and Python: where they are, which version, and where
 * the path came from. Keeps the latest status per tool and notifies listeners on change.
 */

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { MIN_PYTHON_FALLBACK } from "../core/constants.ts";
import { log } from "../core/log.ts";
import type { YtDlpSettings } from "../core/settings.ts";
import {
	describeSource,
	findCandidates,
	resolveExplicit,
	type Candidate,
	type CandidateSource,
	type FsProbe,
	type SearchContext,
	type ToolId,
} from "../core/toolCandidates.ts";
import {
	meetsMinimum,
	parseDenoVersion,
	parseFfmpegVersion,
	parsePythonVersion,
	parseYtDlpVersion,
} from "../core/versions.ts";
import { describeFailure, run, utf8Env } from "../process/run.ts";
import { readRegistryPathDirs } from "./registryPath.ts";

export interface ToolStatus {
	id: ToolId;
	found: boolean;
	checking: boolean;
	path?: string;
	prefixArgs: string[];
	source?: CandidateSource;
	version?: string;
	/** Something the user should know even though a tool was found (e.g. explicit path invalid). */
	warning?: string;
	/** Why nothing usable was found. */
	error?: string;
	/** Python only: below the minimum yt-dlp requires. */
	belowMinimum?: boolean;
	checkedAt?: number;
}

export interface ToolInfo {
	id: ToolId;
	label: string;
	/** What the tool is needed for, shown in settings and the setup dialog. */
	purpose: string;
	versionArgs: string[];
	parseVersion: (out: string) => string | null;
	explicitKey: keyof YtDlpSettings | null;
}

export const TOOL_INFO: Record<ToolId, ToolInfo> = {
	"yt-dlp": {
		id: "yt-dlp",
		label: "yt-dlp",
		purpose: "Required. Downloads the video and audio.",
		versionArgs: ["--version"],
		parseVersion: parseYtDlpVersion,
		explicitKey: "ytDlpPath",
	},
	ffmpeg: {
		id: "ffmpeg",
		label: "ffmpeg",
		purpose: "Needed for merging video and audio, audio conversion, clips, GIFs and embedding subtitles.",
		versionArgs: ["-version"],
		parseVersion: parseFfmpegVersion,
		explicitKey: "ffmpegPath",
	},
	ffprobe: {
		id: "ffprobe",
		label: "ffprobe",
		purpose: "Comes with ffmpeg. Used for audio extraction and thumbnails.",
		versionArgs: ["-version"],
		parseVersion: parseFfmpegVersion,
		explicitKey: null,
	},
	deno: {
		id: "deno",
		label: "deno",
		purpose: "JavaScript runtime yt-dlp needs for full YouTube support.",
		versionArgs: ["--version"],
		parseVersion: parseDenoVersion,
		explicitKey: "denoPath",
	},
	python: {
		id: "python",
		label: "Python",
		purpose: "Optional. Only needed when yt-dlp runs as a pip-installed module.",
		versionArgs: ["--version"],
		parseVersion: parsePythonVersion,
		explicitKey: "pythonPath",
	},
};

/** Order matters: ffprobe is searched next to the ffmpeg that was found. */
export const DETECT_ORDER: ToolId[] = ["yt-dlp", "ffmpeg", "ffprobe", "deno", "python"];

export const nodeFsProbe: FsProbe = {
	isFile(p) {
		try {
			return fs.statSync(p).isFile();
		} catch {
			return false;
		}
	},
	isDir(p) {
		try {
			return fs.statSync(p).isDirectory();
		} catch {
			return false;
		}
	},
	listDir(p) {
		try {
			return fs.readdirSync(p);
		} catch {
			return [];
		}
	},
};

export interface VersionCheck {
	ok: boolean;
	version?: string;
	message: string;
}

/** Run the tool's version command and parse the version. */
export async function checkVersion(id: ToolId, exe: string, prefixArgs: string[] = []): Promise<VersionCheck> {
	const info = TOOL_INFO[id];
	const r = await run(exe, [...prefixArgs, ...info.versionArgs], { timeoutMs: 30_000, env: utf8Env() });
	const out = `${r.stdout}\n${r.stderr}`;
	const version = info.parseVersion(out);
	if (r.code === 0 && version) return { ok: true, version, message: `${info.label} ${version}` };
	if (r.code === 0) return { ok: false, message: `Ran, but the output doesn't look like ${info.label}: ${out.trim().slice(0, 200)}` };
	return { ok: false, message: describeFailure(exe, r) };
}

type Listener = (id: ToolId, status: ToolStatus) => void;

export class ToolManager {
	private statuses = new Map<ToolId, ToolStatus>();
	private listeners = new Set<Listener>();
	private inFlight = new Map<ToolId, Promise<ToolStatus>>();
	private getSettings: () => YtDlpSettings;
	readonly binDir: string;

	constructor(getSettings: () => YtDlpSettings, binDir: string) {
		this.getSettings = getSettings;
		this.binDir = binDir;
		for (const id of DETECT_ORDER) this.statuses.set(id, { id, found: false, checking: false, prefixArgs: [] });
	}

	get(id: ToolId): ToolStatus {
		return this.statuses.get(id)!;
	}

	all(): ToolStatus[] {
		return DETECT_ORDER.map((id) => this.get(id));
	}

	/** Seed from the cache saved in data.json so settings show something before detection finishes. */
	seed(id: ToolId, cached: { found: boolean; path?: string; version?: string; source?: string; checkedAt: number }): void {
		this.statuses.set(id, {
			id,
			found: cached.found,
			checking: false,
			path: cached.path,
			version: cached.version,
			source: cached.source as CandidateSource | undefined,
			prefixArgs: id === "python" && cached.path && /[\\/]py\.exe$/i.test(cached.path) ? ["-3"] : [],
			checkedAt: cached.checkedAt,
		});
	}

	subscribe(l: Listener): () => void {
		this.listeners.add(l);
		return () => this.listeners.delete(l);
	}

	private set(status: ToolStatus): void {
		this.statuses.set(status.id, status);
		for (const l of this.listeners) {
			try {
				l(status.id, status);
			} catch (e) {
				log.error("Tool status listener failed", e);
			}
		}
	}

	async detectAll(): Promise<void> {
		for (const id of DETECT_ORDER) await this.detect(id);
	}

	detect(id: ToolId): Promise<ToolStatus> {
		const existing = this.inFlight.get(id);
		if (existing) return existing;
		const p = this.doDetect(id).finally(() => this.inFlight.delete(id));
		this.inFlight.set(id, p);
		return p;
	}

	private async searchContext(): Promise<SearchContext> {
		return {
			platform: process.platform,
			env: process.env,
			homeDir: os.homedir(),
			binDir: this.binDir,
			registryPathDirs: await readRegistryPathDirs(),
			fs: nodeFsProbe,
		};
	}

	private async doDetect(id: ToolId): Promise<ToolStatus> {
		const prev = this.get(id);
		this.set({ ...prev, checking: true });
		const info = TOOL_INFO[id];
		const settings = this.getSettings();
		const ctx = await this.searchContext();

		let explicitValue = info.explicitKey ? String(settings[info.explicitKey] ?? "") : "";
		if (id === "ffprobe") {
			// Look for ffprobe next to the ffmpeg in use first.
			const ff = this.get("ffmpeg");
			explicitValue = ff.found && ff.path ? path.dirname(ff.path) : settings.ffmpegPath;
		}

		const candidates: Candidate[] = findCandidates(id, explicitValue, ctx);
		let warning: string | undefined;
		if (info.explicitKey && explicitValue.trim() && !resolveExplicit(id, explicitValue, ctx)) {
			warning = `The path set in settings doesn't exist or has no ${info.label} in it: ${explicitValue.trim()}`;
		}

		const failures: string[] = [];
		for (const c of candidates) {
			const check = await checkVersion(id, c.path, c.prefixArgs);
			if (!check.ok) {
				failures.push(`${c.path}: ${check.message}`);
				if (c.source === "explicit") warning = `The ${info.label} set in settings didn't run: ${check.message}`;
				log.debug(`${info.label} candidate rejected`, `${c.path}\n${check.message}`);
				continue;
			}
			// ffprobe found next to ffmpeg: report where that ffmpeg came from, not "path set in settings".
			const source = id === "ffprobe" && c.source === "explicit" ? (this.get("ffmpeg").source ?? c.source) : c.source;
			const status: ToolStatus = {
				id,
				found: true,
				checking: false,
				path: c.path,
				prefixArgs: c.prefixArgs,
				source,
				version: check.version,
				checkedAt: Date.now(),
			};
			if (warning) status.warning = `${warning}. Using the one from ${describeSource(source)} instead.`;
			if (id === "python" && check.version && !meetsMinimum(check.version, MIN_PYTHON_FALLBACK)) {
				status.belowMinimum = true;
			}
			log.debug(`Found ${info.label} ${check.version}`, `${c.path} (${describeSource(source)})`);
			this.set(status);
			return status;
		}

		const status: ToolStatus = {
			id,
			found: false,
			checking: false,
			prefixArgs: [],
			checkedAt: Date.now(),
			warning,
			error:
				failures.length > 0
					? `Found ${failures.length} candidate(s), but none ran:\n${failures.join("\n")}`
					: `${info.label} wasn't found in the plugin folder, common install locations or PATH.`,
		};
		log.debug(`${info.label} not found`, status.error);
		this.set(status);
		return status;
	}

	/** Test an arbitrary path for a tool (the "Test" button next to an explicit path). */
	async testPath(id: ToolId, value: string): Promise<VersionCheck> {
		const ctx = await this.searchContext();
		const resolved = resolveExplicit(id, value, ctx);
		if (!resolved) return { ok: false, message: `Nothing found at ${value.trim() || "(empty path)"}` };
		const check = await checkVersion(id, resolved);
		return check.ok ? { ...check, message: `${check.message} — ${resolved}` } : check;
	}
}
