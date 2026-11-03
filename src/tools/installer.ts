/**
 * Installs yt-dlp, ffmpeg (+ffprobe) and deno into the plugin's bin/ folder from their GitHub
 * releases. Every download goes to a staging folder, is verified against the release's checksum
 * (mismatch = delete and fail loudly), test-run, and only then moved into place.
 * Also runs the package-manager alternatives (winget, pip, yt-dlp -U) without a shell.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import {
	digestSha256,
	extractSha256,
	planInstall,
	repoFor,
	type InstallableTool,
	type YtDlpChannel,
} from "../core/github.ts";
import { log } from "../core/log.ts";
import type { InstallRecord } from "../core/settings.ts";
import { describeFailure, run, startProcess, utf8Env } from "../process/run.ts";
import { downloadFile, downloadText, formatBytes, DownloadCancelledError } from "./download.ts";
import type { GitHubApi } from "./githubApi.ts";
import { checkVersion, type Command } from "./toolManager.ts";
import { extractByBaseName } from "./zip.ts";
import { stripControlChars } from "../core/filenames.ts";

export type InstallStage = "release" | "download" | "verify" | "extract" | "test" | "install" | "command" | "done";

export interface InstallProgress {
	stage: InstallStage;
	message: string;
	/** 0..1 when known. */
	fraction?: number;
}

export interface InstallOptions {
	channel?: YtDlpChannel;
	signal?: AbortSignal;
	onProgress?: (p: InstallProgress) => void;
	proxy?: string;
}

export class InstallCancelledError extends Error {
	constructor() {
		super("Cancelled");
		this.name = "InstallCancelledError";
	}
}

const STAGING_PREFIX = ".staging-";
const OLD_MARK = ".old-";

async function rmWithRetries(p: string, tries = 5): Promise<void> {
	for (let i = 0; i < tries; i++) {
		try {
			await fs.promises.rm(p, { recursive: true, force: true });
			return;
		} catch {
			await new Promise((r) => window.setTimeout(r, 300 * (i + 1)));
		}
	}
	log.warn(`Couldn't remove ${p} (it may be in use); it will be cleaned up later.`);
}

async function findFile(root: string, baseName: string, depth = 4): Promise<string | null> {
	const entries = await fs.promises.readdir(root, { withFileTypes: true }).catch(() => []);
	for (const e of entries) if (e.isFile() && e.name === baseName) return path.join(root, e.name);
	if (depth <= 0) return null;
	for (const e of entries) {
		if (!e.isDirectory()) continue;
		const hit = await findFile(path.join(root, e.name), baseName, depth - 1);
		if (hit) return hit;
	}
	return null;
}

export class Installer {
	private getBinDir: () => string;
	private gh: GitHubApi;

	constructor(getBinDir: () => string, gh: GitHubApi) {
		this.getBinDir = getBinDir;
		this.gh = gh;
	}

	get binDir(): string {
		return this.getBinDir();
	}

	/** Remove leftovers of interrupted installs and replaced executables. */
	async cleanup(): Promise<void> {
		const entries = await fs.promises.readdir(this.binDir).catch(() => [] as string[]);
		for (const name of entries) {
			if (name.startsWith(STAGING_PREFIX) || name.includes(OLD_MARK)) await rmWithRetries(path.join(this.binDir, name), 1);
		}
	}

	async install(tool: InstallableTool, opts: InstallOptions = {}): Promise<InstallRecord> {
		const progress = (p: InstallProgress) => opts.onProgress?.(p);
		const checkCancel = () => {
			if (opts.signal?.aborted) throw new InstallCancelledError();
		};
		const channel = opts.channel ?? "stable";
		const repo = repoFor(tool, channel);

		progress({ stage: "release", message: `Looking up the latest ${tool} release…` });
		const release = await this.gh.latestRelease(repo);
		checkCancel();
		const plan = planInstall(tool, release, process.platform, process.arch);
		if (typeof plan === "string") throw new Error(plan);
		log.info(`Installing ${tool} ${plan.version} (${plan.asset.name}) from ${repo}`);

		await fs.promises.mkdir(this.binDir, { recursive: true });
		const staging = path.join(this.binDir, `${STAGING_PREFIX}${tool}-${Date.now()}`);
		await fs.promises.mkdir(staging, { recursive: true });
		try {
			// 1. Expected checksum (before downloading the big file).
			progress({ stage: "verify", message: "Getting the checksum…" });
			let expected: string | null = null;
			const digest = digestSha256(plan.asset);
			if (plan.checksum.kind === "list" || plan.checksum.kind === "single") {
				const names = plan.checksum.kind === "list" ? [plan.checksum.assetName] : plan.checksum.assetNames;
				for (const n of names) {
					const a = release.assets.find((x) => x.name === n);
					if (!a) continue;
					const text = await downloadText(a.browser_download_url, { signal: opts.signal, proxy: opts.proxy });
					expected = extractSha256(text, plan.asset.name);
					if (expected) break;
				}
				if (!expected) throw new Error(`The checksum file of ${tool} ${plan.version} doesn't list ${plan.asset.name}. Not installing an unverified file.`);
				if (digest && digest !== expected) throw new Error(`The checksums published for ${plan.asset.name} disagree. Not installing.`);
			} else if (plan.checksum.kind === "digest") {
				expected = digest;
			} else {
				throw new Error(`No checksum is published for ${plan.asset.name}. Not installing an unverified file.`);
			}
			checkCancel();

			// 2. Download.
			const archive = path.join(staging, plan.asset.name);
			const total = plan.asset.size || null;
			progress({ stage: "download", message: `Downloading ${plan.asset.name}…`, fraction: 0 });
			const result = await downloadFile(plan.asset.browser_download_url, archive, {
				signal: opts.signal,
				proxy: opts.proxy,
				timeoutMs: 120_000,
				onProgress: (p) => {
					const t = p.total ?? total;
					const pct = t ? p.received / t : undefined;
					progress({
						stage: "download",
						message: `Downloading ${plan.asset.name}: ${formatBytes(p.received)}${t ? ` of ${formatBytes(t)}` : ""}${p.speed ? ` at ${formatBytes(p.speed)}/s` : ""}`,
						fraction: pct,
					});
				},
			});

			// 3. Verify.
			progress({ stage: "verify", message: "Verifying the checksum…" });
			if (result.sha256.toLowerCase() !== expected) {
				await fs.promises.rm(archive, { force: true });
				throw new Error(
					`Checksum mismatch for ${plan.asset.name}: expected ${expected}, got ${result.sha256}. The download was deleted. Try again; if it keeps happening, something on your network is changing the file.`,
				);
			}
			checkCancel();

			// 4. Extract.
			const staged = new Map<string, string>();
			if (plan.archive === "none") {
				const final = path.join(staging, `final-${plan.files[0].finalName}`);
				await fs.promises.rename(archive, final);
				staged.set(plan.files[0].finalName, final);
			} else {
				progress({ stage: "extract", message: "Extracting…" });
				if (plan.archive === "zip") {
					const wanted = new Map(plan.files.map((f) => [f.entryBaseName, path.join(staging, `final-${f.finalName}`)] as const));
					const found = await extractByBaseName(archive, wanted, opts.signal);
					for (const f of plan.files) if (found.includes(f.entryBaseName)) staged.set(f.finalName, wanted.get(f.entryBaseName)!);
				} else {
					const out = path.join(staging, "x");
					await fs.promises.mkdir(out);
					const r = await run("tar", ["-xJf", archive, "-C", out], { signal: opts.signal, timeoutMs: 10 * 60_000 });
					if (r.code !== 0) throw new Error(`Couldn't extract ${plan.asset.name}: ${describeFailure("tar", r)}`);
					for (const f of plan.files) {
						const hit = await findFile(out, f.entryBaseName);
						if (hit) staged.set(f.finalName, hit);
					}
				}
				await fs.promises.rm(archive, { force: true });
				const missing = plan.files.filter((f) => !staged.has(f.finalName));
				if (missing.length > 0) throw new Error(`The archive doesn't contain ${missing.map((m) => m.entryBaseName).join(", ")}.`);
			}
			checkCancel();

			// 5. Make executable, drop macOS quarantine, test-run.
			for (const p of staged.values()) {
				if (process.platform !== "win32") await fs.promises.chmod(p, 0o755);
				if (process.platform === "darwin") await run("xattr", ["-d", "com.apple.quarantine", p], { timeoutMs: 10_000 });
			}
			progress({ stage: "test", message: "Testing…" });
			const mainName = plan.files[0].finalName;
			const test = await checkVersion(tool, staged.get(mainName)!);
			if (!test.ok) throw new Error(`The downloaded ${tool} doesn't run: ${test.message}`);
			checkCancel();

			// 6. Move into place. A running executable on Windows can be renamed but not overwritten.
			progress({ stage: "install", message: "Installing…" });
			for (const [finalName, src] of staged) {
				const dest = path.join(this.binDir, finalName);
				if (fs.existsSync(dest)) {
					const old = `${dest}${OLD_MARK}${Date.now()}`;
					await fs.promises.rename(dest, old);
					await fs.promises.rm(old, { force: true }).catch(() => {});
				}
				await fs.promises.rename(src, dest);
			}
			progress({ stage: "done", message: `${tool} ${test.version ?? plan.version} installed.`, fraction: 1 });
			return {
				version: test.version ?? plan.version,
				tag: release.tag_name,
				assetName: plan.asset.name,
				assetUpdatedAt: plan.asset.updated_at,
				installedAt: Date.now(),
				channel: tool === "yt-dlp" ? channel : undefined,
			};
		} catch (e) {
			if (e instanceof DownloadCancelledError || opts.signal?.aborted) throw new InstallCancelledError();
			throw e;
		} finally {
			await rmWithRetries(staging);
		}
	}

	/** Run a command (winget, pip, yt-dlp -U), streaming its output. */
	async runCommand(cmd: Command, args: string[], opts: InstallOptions & { label: string; timeoutMs?: number }): Promise<void> {
		log.info(`Running ${opts.label}`, [cmd.exe, ...cmd.prefixArgs, ...args].join(" "));
		opts.onProgress?.({ stage: "command", message: `${opts.label}…` });
		const tail: string[] = [];
		const onLine = (l: string) => {
			const line = stripControlChars(l, "\t\n").trim();
			if (!line || /^[-\\|/ ]+$/.test(line)) return;
			tail.push(line);
			if (tail.length > 30) tail.shift();
			log.debug(`${opts.label}: ${line}`);
			opts.onProgress?.({ stage: "command", message: line });
		};
		const p = startProcess(cmd.exe, [...cmd.prefixArgs, ...args], {
			env: utf8Env(),
			signal: opts.signal,
			timeoutMs: opts.timeoutMs ?? 30 * 60_000,
			onStdoutLine: onLine,
			onStderrLine: onLine,
		});
		const r = await p.done;
		if (r.cancelled) throw new InstallCancelledError();
		if (r.spawnError?.code === "ENOENT") throw new Error(`${cmd.exe} isn't available on this computer.`);
		if (r.code !== 0) {
			log.error(`${opts.label} failed`, tail.join("\n"));
			throw new Error(`${opts.label} failed (exit code ${r.code}). ${tail.slice(-3).join(" ")}`.trim());
		}
		opts.onProgress?.({ stage: "done", message: `${opts.label} finished.`, fraction: 1 });
	}

	winget(args: string[], opts: InstallOptions & { label: string }): Promise<void> {
		return this.runCommand({ exe: "winget", prefixArgs: [] }, [...args, "--accept-source-agreements", "--accept-package-agreements", "--disable-interactivity"], opts);
	}
}

export const WINGET_IDS: Record<string, string> = {
	ffmpeg: "Gyan.FFmpeg",
	deno: "DenoLand.Deno",
	"yt-dlp": "yt-dlp.yt-dlp",
	python: "Python.Python.3.13",
};
