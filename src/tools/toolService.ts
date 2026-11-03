/**
 * Everything the UI does with tools: install, update (the right way for whoever manages the
 * tool), check for updates in the background, and the "a newer yt-dlp exists" notice shown when
 * a download starts.
 */

import { Notice } from "obsidian";
import { parseMinPython, releaseNotesExcerpt, repoFor, versionFromTag, type InstallableTool } from "../core/github.ts";
import { log } from "../core/log.ts";
import type { LatestRelease } from "../core/settings.ts";
import type { Manager, ToolId } from "../core/toolCandidates.ts";
import { isNewer } from "../core/versions.ts";
import type YtDlpPlugin from "../main.ts";
import { confirm } from "../ui/confirmModal.ts";
import { runWithProgress, type ProgressOutcome, type TaskStep } from "../ui/installProgressModal.ts";
import { GitHubApi, GitHubError } from "./githubApi.ts";
import { Installer, WINGET_IDS, type InstallProgress } from "./installer.ts";
import { TOOL_INFO } from "./toolManager.ts";

export const INSTALLABLE: InstallableTool[] = ["yt-dlp", "ffmpeg", "deno"];

export interface UpdateInfo {
	tool: InstallableTool;
	current: string;
	latest: LatestRelease;
	manager: Manager;
}

/** How an update is done for a tool, depending on who manages it. */
export interface UpdateMethod {
	/** Can the plugin do it (with a button)? */
	runnable: boolean;
	/** Shown to the user: what will happen, or the command to run themselves. */
	description: string;
	/** Needs the user's confirmation first (it changes a tool the plugin doesn't own). */
	needsConfirm: boolean;
}

export class ToolService {
	private plugin: YtDlpPlugin;
	readonly gh: GitHubApi;
	readonly installer: Installer;
	private checking: Promise<void> | null = null;
	/** Versions already announced this session (one notice per version per session). */
	private announced = new Set<string>();

	constructor(plugin: YtDlpPlugin) {
		this.plugin = plugin;
		this.gh = new GitHubApi({
			get: () => plugin.state.rateLimitedUntil,
			set: (until) => {
				plugin.state.rateLimitedUntil = until;
				void plugin.savePersisted();
			},
		});
		this.installer = new Installer(() => plugin.tools.binDir, this.gh);
	}

	private get tools() {
		return this.plugin.tools;
	}

	// ------------------------------------------------------------------ install

	installStep(tool: InstallableTool, opts: { quiet?: boolean } = {}): TaskStep {
		return {
			title: `Install ${TOOL_INFO[tool].label}`,
			run: async (report, signal) => {
				const rec = await this.installer.install(tool, {
					channel: this.plugin.settings.ytDlpChannel,
					signal,
					onProgress: report,
					proxy: this.plugin.settings.proxy || undefined,
				});
				this.plugin.state.installs[tool] = rec;
				await this.plugin.savePersisted();
				await this.afterChange(tool);
				if (!opts.quiet) log.info(`${tool} ${rec.version} installed into ${this.installer.binDir}`);
				return `${TOOL_INFO[tool].label} ${rec.version} installed`;
			},
		};
	}

	/** Install tools from GitHub into bin/, with a progress dialog. */
	async install(tools: InstallableTool[]): Promise<ProgressOutcome> {
		const title = tools.length === 1 ? `Installing ${TOOL_INFO[tools[0]].label}` : "Installing tools";
		return runWithProgress(this.plugin.app, title, tools.map((t) => this.installStep(t)));
	}

	/** Re-detect after a change; ffmpeg brings ffprobe along. */
	private async afterChange(tool: ToolId): Promise<void> {
		await this.tools.detect(tool);
		if (tool === "ffmpeg") await this.tools.detect("ffprobe");
		if (tool === "python") await this.tools.detect("yt-dlp");
	}

	wingetAvailable(): boolean {
		return process.platform === "win32";
	}

	async installWithWinget(tool: "ffmpeg" | "deno" | "yt-dlp" | "python"): Promise<ProgressOutcome> {
		const id = WINGET_IDS[tool];
		const label = tool === "python" ? "Python" : TOOL_INFO[tool].label;
		const out = await runWithProgress(this.plugin.app, `Installing ${label} with winget`, [
			{
				title: `winget install ${id}`,
				run: async (report, signal) => {
					await this.installer.winget(["install", "--id", id, "-e"], { label: `winget install ${id}`, signal, onProgress: report });
					return `${label} installed with winget`;
				},
			},
		]);
		await this.afterChange(tool);
		if (tool === "ffmpeg") await this.tools.detect("ffprobe");
		if (out.ok && !this.tools.get(tool).found) {
			new Notice(`${label} was installed, but Obsidian can't see it yet. Restart Obsidian, or press Check again in a moment.`, 10_000);
		}
		return out;
	}

	/** pip-engine helper: `python -m pip install -U "yt-dlp[default]"`. */
	async pipInstallYtDlp(): Promise<ProgressOutcome> {
		const py = this.tools.command("python");
		if (!py) {
			new Notice("Python wasn't found. Install Python first.");
			return { ok: false, cancelled: false, messages: ["Python missing"] };
		}
		const pre = this.plugin.settings.ytDlpChannel !== "stable" ? ["--pre"] : [];
		const out = await runWithProgress(this.plugin.app, "Installing yt-dlp with pip", [
			{
				title: "pip install -U yt-dlp[default]",
				run: async (report, signal) => {
					await this.installer.runCommand(py, ["-m", "pip", "install", "-U", ...pre, "yt-dlp[default]"], { label: "pip install yt-dlp", signal, onProgress: report });
					return "yt-dlp installed with pip";
				},
			},
		]);
		await this.tools.detect("yt-dlp");
		return out;
	}

	async installPython(): Promise<void> {
		if (process.platform === "win32") {
			await this.installWithWinget("python");
			return;
		}
		window.open("https://www.python.org/downloads/");
	}

	// ------------------------------------------------------------------ updates

	/** Fetch the latest releases (respecting the check interval unless forced). */
	async checkForUpdates(force = false): Promise<{ errors: string[] }> {
		const st = this.plugin.state;
		const intervalMs = this.plugin.settings.updateCheckIntervalHours * 3600_000;
		if (!force && Date.now() - st.lastUpdateCheck < intervalMs) return { errors: [] };
		if (this.checking) {
			await this.checking;
			return { errors: [] };
		}
		const errors: string[] = [];
		const run = (async () => {
			const channel = this.plugin.settings.ytDlpChannel;
			for (const tool of INSTALLABLE) {
				try {
					const rel = await this.gh.latestRelease(repoFor(tool, channel), force ? 0 : 60_000);
					const assetName = tool === "ffmpeg" ? rel.assets.find((a) => /win64-gpl\.zip$|linux64-gpl\.tar\.xz$/.test(a.name)) : undefined;
					st.latest[tool] = {
						tag: rel.tag_name,
						version: tool === "ffmpeg" ? (assetName?.updated_at ?? rel.published_at).slice(0, 10) : versionFromTag(rel.tag_name),
						publishedAt: rel.published_at,
						assetUpdatedAt: assetName?.updated_at,
						htmlUrl: rel.html_url,
						notes: releaseNotesExcerpt(rel.body),
						channel: tool === "yt-dlp" ? channel : undefined,
						checkedAt: Date.now(),
					};
					if (tool === "yt-dlp") {
						const min = parseMinPython(rel.body);
						if (min) st.pythonMin = min;
					}
				} catch (e) {
					const msg = e instanceof GitHubError ? e.message : String((e as Error)?.message ?? e);
					errors.push(`${tool}: ${msg}`);
					log.debug(`Update check for ${tool} failed`, msg);
					if (e instanceof GitHubError && (e.kind === "rate-limited" || e.kind === "offline")) break;
				}
			}
			if (errors.length === 0 || Object.keys(st.latest).length > 0) st.lastUpdateCheck = Date.now();
			await this.plugin.savePersisted();
		})();
		this.checking = run;
		try {
			await run;
		} finally {
			this.checking = null;
		}
		return { errors };
	}

	/** Is a newer version than the one in use available? */
	updateAvailable(tool: InstallableTool): UpdateInfo | null {
		const st = this.tools.get(tool);
		const latest = this.plugin.state.latest[tool];
		if (!st.found || !st.version || !latest) return null;
		const manager = st.manager ?? "system";
		if (tool === "yt-dlp" && latest.channel && latest.channel !== this.plugin.settings.ytDlpChannel) return null;
		if (tool === "ffmpeg") {
			// Only the plugin's own ffmpeg can be compared with the "latest" builds.
			const rec = this.plugin.state.installs.ffmpeg;
			if (manager !== "plugin" || !rec || !latest.assetUpdatedAt) return null;
			return latest.assetUpdatedAt > rec.assetUpdatedAt ? { tool, current: rec.version, latest, manager } : null;
		}
		return isNewer(latest.version, st.version) ? { tool, current: st.version, latest, manager } : null;
	}

	updateMethod(tool: InstallableTool): UpdateMethod {
		const st = this.tools.get(tool);
		const manager = st.manager ?? "system";
		const winId = WINGET_IDS[tool];
		switch (manager) {
			case "plugin":
				return { runnable: true, needsConfirm: false, description: "Downloads the newest release into the plugin folder." };
			case "pip":
				return { runnable: true, needsConfirm: false, description: 'Runs python -m pip install -U "yt-dlp[default]".' };
			case "winget":
				return { runnable: true, needsConfirm: true, description: `Runs winget upgrade --id ${winId} -e.` };
			case "homebrew":
				return { runnable: false, needsConfirm: false, description: `Installed with Homebrew. Update it in a terminal: brew upgrade ${tool}` };
			case "scoop":
				return { runnable: false, needsConfirm: false, description: `Installed with scoop. Update it in a terminal: scoop update ${tool}` };
			case "chocolatey":
				return { runnable: false, needsConfirm: false, description: `Installed with Chocolatey. Update it in an administrator terminal: choco upgrade ${tool}` };
			default:
				if (tool === "yt-dlp") {
					return { runnable: true, needsConfirm: true, description: `Runs yt-dlp's own updater on your copy at ${st.path} (yt-dlp --update-to ${this.plugin.settings.ytDlpChannel}).` };
				}
				if (tool === "deno") return { runnable: true, needsConfirm: true, description: `Runs deno upgrade on your copy at ${st.path}.` };
				return { runnable: false, needsConfirm: false, description: `This ffmpeg (${st.path}) isn't managed by the plugin. Update it the way you installed it, or press Install to use the plugin's own copy instead.` };
		}
	}

	/** Update a tool the right way for whoever manages it. */
	async update(tool: InstallableTool, opts: { quiet?: boolean } = {}): Promise<boolean> {
		const st = this.tools.get(tool);
		if (!st.found) return (await this.install([tool])).ok;
		const method = this.updateMethod(tool);
		if (!method.runnable) {
			new Notice(method.description, 12_000);
			return false;
		}
		if (method.needsConfirm && !opts.quiet) {
			const ok = await confirm(this.plugin.app, {
				title: `Update ${TOOL_INFO[tool].label}?`,
				message: `This ${TOOL_INFO[tool].label} wasn't installed by the plugin. ${method.description}`,
				confirmText: "Update",
			});
			if (!ok) return false;
		}
		const steps = [this.updateStep(tool)];
		if (opts.quiet) {
			try {
				await steps[0].run(() => {}, new AbortController().signal);
				return true;
			} catch (e) {
				log.error(`Automatic update of ${tool} failed`, e);
				return false;
			}
		}
		return (await runWithProgress(this.plugin.app, `Updating ${TOOL_INFO[tool].label}`, steps)).ok;
	}

	private updateStep(tool: InstallableTool): TaskStep {
		const st = this.tools.get(tool);
		const manager = st.manager ?? "system";
		if (manager === "plugin") return this.installStep(tool);
		return {
			title: `Update ${TOOL_INFO[tool].label}`,
			run: async (report: (p: InstallProgress) => void, signal: AbortSignal) => {
				const cmd = this.tools.command(tool);
				if (manager === "pip") {
					const py = this.tools.command("python");
					if (!py) throw new Error("Python wasn't found.");
					const pre = this.plugin.settings.ytDlpChannel !== "stable" ? ["--pre"] : [];
					await this.installer.runCommand(py, ["-m", "pip", "install", "-U", ...pre, "yt-dlp[default]"], { label: "pip install -U yt-dlp", signal, onProgress: report });
				} else if (manager === "winget") {
					await this.installer.winget(["upgrade", "--id", WINGET_IDS[tool], "-e"], { label: `winget upgrade ${WINGET_IDS[tool]}`, signal, onProgress: report });
				} else if (tool === "yt-dlp" && cmd) {
					await this.installer.runCommand(cmd, ["--update-to", this.plugin.settings.ytDlpChannel], { label: "yt-dlp self-update", signal, onProgress: report });
				} else if (tool === "deno" && cmd) {
					await this.installer.runCommand(cmd, ["upgrade"], { label: "deno upgrade", signal, onProgress: report });
				} else {
					throw new Error(this.updateMethod(tool).description);
				}
				await this.afterChange(tool);
				const now = this.tools.get(tool);
				return `${TOOL_INFO[tool].label} ${now.version ?? ""} ready`;
			},
		};
	}

	/** Check now and report (the "Check for updates" buttons and command). */
	async checkAndReport(): Promise<void> {
		const { errors } = await this.checkForUpdates(true);
		const updates = INSTALLABLE.map((t) => this.updateAvailable(t)).filter((u): u is UpdateInfo => !!u);
		if (errors.length > 0 && updates.length === 0) {
			new Notice(`Couldn't check for updates: ${errors[0]}`, 8000);
			return;
		}
		if (updates.length === 0) {
			new Notice("All tools are up to date.");
			return;
		}
		for (const u of updates) this.showUpdateNotice(u, true);
	}

	/**
	 * Called whenever a download starts: auto-update in the background when enabled, otherwise
	 * show a non-blocking notice when a newer yt-dlp exists. Never blocks the download for long.
	 */
	async beforeDownload(): Promise<void> {
		try {
			await Promise.race([this.checkForUpdates(false), new Promise((r) => window.setTimeout(r, 4000))]);
		} catch (e) {
			log.debug("Update check before download failed", e);
		}
		const s = this.plugin.settings;
		const auto: Record<InstallableTool, boolean> = { "yt-dlp": s.autoUpdateYtDlp, ffmpeg: s.autoUpdateFfmpeg, deno: s.autoUpdateDeno };
		for (const tool of INSTALLABLE) {
			const u = this.updateAvailable(tool);
			if (!u) continue;
			const silentOk = u.manager === "plugin" || u.manager === "pip";
			if (auto[tool] && silentOk) {
				const ok = await this.update(tool, { quiet: true });
				if (ok) new Notice(`${TOOL_INFO[tool].label} was updated to ${this.tools.get(tool).version ?? u.latest.version}.`);
				continue;
			}
			if (tool === "yt-dlp" && s.notifyBeforeDownload) this.showUpdateNotice(u, false);
		}
	}

	/** "yt-dlp X is available (you have Y). Update now / Later / Skip this version" */
	showUpdateNotice(u: UpdateInfo, explicit: boolean): void {
		const key = `${u.tool}@${u.latest.version}`;
		if (!explicit) {
			if (this.plugin.state.skippedVersions[u.tool] === u.latest.version) return;
			if (this.announced.has(key)) return;
		}
		this.announced.add(key);
		const label = TOOL_INFO[u.tool].label;
		const frag = document.createDocumentFragment();
		const box = frag.createDiv({ cls: "ytdlp-update-notice" });
		box.createDiv({ cls: "ytdlp-update-notice-title", text: `${label} ${u.latest.version} is available (you have ${u.current}).` });
		if (u.latest.notes) {
			const det = box.createEl("details");
			det.createEl("summary", { text: "What's new" });
			det.createEl("div", { cls: "ytdlp-update-notes", text: u.latest.notes });
			const a = det.createEl("a", { text: "Release page", href: u.latest.htmlUrl });
			a.addEventListener("click", (e) => e.stopPropagation());
		}
		const row = box.createDiv({ cls: "ytdlp-offer-row" });
		const notice = new Notice(frag, explicit ? 0 : 20_000);
		const btn = (text: string, cta: boolean, fn: () => void) => {
			const b = row.createEl("button", { text, cls: cta ? "mod-cta" : "" });
			b.addEventListener("click", (e) => {
				e.stopPropagation();
				notice.hide();
				fn();
			});
		};
		btn("Update now", true, () => void this.update(u.tool));
		btn("Later", false, () => {});
		btn("Skip this version", false, () => {
			this.plugin.state.skippedVersions[u.tool] = u.latest.version;
			void this.plugin.savePersisted();
		});
	}

	/** Background check on startup and every half hour (each actual check respects the interval). */
	startBackgroundChecks(): void {
		const tick = () => {
			void this.checkForUpdates(false).catch((e) => log.debug("Background update check failed", e));
		};
		window.setTimeout(tick, 15_000);
		this.plugin.registerInterval(window.setInterval(tick, 30 * 60_000));
	}
}
