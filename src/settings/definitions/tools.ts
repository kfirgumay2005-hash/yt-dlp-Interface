import * as fs from "node:fs";
import { Notice, setIcon, debounce } from "obsidian";
import type { SettingKey } from "../../core/settings.ts";
import { describeSource, type ToolId } from "../../core/toolCandidates.ts";
import { MIN_PYTHON_FALLBACK } from "../../core/constants.ts";
import { TOOL_INFO, type ToolStatus } from "../../tools/toolManager.ts";
import type YtDlpPlugin from "../../main.ts";
import { openPath, pickFile, showItemInFolder } from "../../ui/system.ts";
import { defineSettings, type SettingDef, type SettingRenderContext } from "../registry.ts";
import { asyncHandler } from "../../core/async.ts";

function paintStatus(el: HTMLElement, st: ToolStatus): void {
	el.empty();
	const line = el.createDiv({ cls: "ytdlp-tool-status-line" });
	const icon = line.createSpan({ cls: "ytdlp-tool-status-icon" });
	const text = line.createSpan();
	if (st.checking) {
		setIcon(icon, "loader");
		icon.addClass("ytdlp-spin");
		text.setText("Checking…");
		line.addClass("is-checking");
	} else if (st.found) {
		setIcon(icon, st.warning || st.belowMinimum ? "alert-triangle" : "check-circle-2");
		line.addClass(st.warning || st.belowMinimum ? "is-warning" : "is-ok");
		text.setText(`Found${st.version ? ` — version ${st.version}` : ""}`);
	} else if (st.checkedAt) {
		setIcon(icon, "x-circle");
		line.addClass("is-missing");
		text.setText("Missing");
	} else {
		setIcon(icon, "help-circle");
		text.setText("Not checked yet");
	}
	if (st.found && st.path) {
		const p = el.createDiv({ cls: "ytdlp-tool-path" });
		p.createEl("code", { text: st.path });
		if (st.source) p.createSpan({ cls: "ytdlp-tool-source", text: ` (${describeSource(st.source)})` });
	}
	if (st.belowMinimum) {
		el.createDiv({
			cls: "ytdlp-tool-warning",
			text: `Python ${st.version} is older than ${MIN_PYTHON_FALLBACK}, the minimum yt-dlp supports. This only matters if yt-dlp runs as a pip-installed module.`,
		});
	}
	if (st.warning) el.createDiv({ cls: "ytdlp-tool-warning", text: st.warning });
	if (!st.found && st.error && st.checkedAt) {
		const det = el.createEl("details", { cls: "ytdlp-tool-error" });
		det.createEl("summary", { text: "Details" });
		det.createEl("pre", { text: st.error });
	}
}

function button(parent: HTMLElement, text: string, onClick: (b: HTMLButtonElement) => Promise<unknown> | void, opts: { cta?: boolean; tooltip?: string; cls?: string } = {}): HTMLButtonElement {
	const b = parent.createEl("button", { text, cls: opts.cls });
	if (opts.cta) b.addClass("mod-cta");
	if (opts.tooltip) b.setAttr("aria-label", opts.tooltip);
	b.addEventListener("click", asyncHandler(async () => {
		b.disabled = true;
		try {
			await onClick(b);
		} finally {
			b.disabled = false;
		}
	}));
	return b;
}

/** Install / Update / Reinstall / Check for updates (+ winget and pip alternatives). */
function paintActions(el: HTMLElement, plugin: YtDlpPlugin, id: ToolId, statusEl: HTMLElement): void {
	el.empty();
	const st = plugin.tools.get(id);
	const svc = plugin.toolService;
	if (id === "ffprobe") return;
	if (id === "python") {
		if (!st.found || st.belowMinimum) {
			button(el, "Install Python", () => svc.installPython(), {
				cta: plugin.settings.engine === "pip",
				tooltip: process.platform === "win32" ? "winget install --id Python.Python.3.13 -e" : "Opens python.org",
			});
		}
		if (plugin.settings.engine === "pip" && st.found) button(el, "Install/upgrade yt-dlp with pip", () => svc.pipInstallYtDlp());
		return;
	}
	const tool = id;
	if (id === "yt-dlp" && plugin.settings.engine === "pip") {
		button(el, st.found ? "Upgrade with pip" : "Install with pip", () => svc.pipInstallYtDlp(), { cta: !st.found });
		return;
	}
	if (!st.found) {
		button(el, "Install", () => svc.install([tool]), { cta: true, tooltip: "Download from GitHub into the plugin folder (checksum verified)" });
		if (svc.wingetAvailable() && (id === "ffmpeg" || id === "deno")) button(el, "Install with winget", () => svc.installWithWinget(id));
		return;
	}
	const upd = svc.updateAvailable(tool);
	if (upd) {
		const b = button(el, `Update to ${upd.latest.version}`, () => svc.update(tool), { cta: true, tooltip: svc.updateMethod(tool).description });
		b.addClass("ytdlp-btn-update");
		const note = statusEl.createDiv({ cls: "ytdlp-tool-update" });
		note.setText(`Update available: ${upd.latest.version}. `);
		const link = note.createEl("a", { text: "What's new", href: upd.latest.htmlUrl });
		if (upd.latest.notes) link.setAttr("aria-label", upd.latest.notes.slice(0, 300));
	}
	button(el, "Check for updates", async () => {
		await svc.checkForUpdates(true);
		const u = svc.updateAvailable(tool);
		const latest = plugin.state.latest[tool];
		if (u) svc.showUpdateNotice(u, true);
		else if (latest) new Notice(`${TOOL_INFO[id].label} is up to date (latest: ${latest.version}).`);
		else new Notice("Couldn't check for updates. See the log for details.");
		paintActions(el, plugin, id, statusEl);
	});
	if (st.manager === "plugin") {
		button(el, "Reinstall", () => svc.install([tool]), { tooltip: "Download the latest release again" });
	} else if (!upd) {
		button(el, "Install plugin copy", () => svc.install([tool]), { tooltip: "Download the latest release into the plugin folder and use that instead" });
	}
}

function toolStatusDef(id: ToolId, keywords: string[]): Omit<SettingDef, "keywords" | "keys"> & { keywords: string[] } {
	const info = TOOL_INFO[id];
	return {
		id: `tool-${id}`,
		category: "tools",
		name: info.label,
		desc: info.purpose,
		keywords: ["tool", "status", "version", "installed", "found", "missing", ...keywords],
		className: "ytdlp-tool-row",
		render: ({ plugin, setting, onCleanup }: SettingRenderContext) => {
			const statusEl = setting.descEl.createDiv({ cls: "ytdlp-tool-status" });
			const actionsEl = setting.controlEl.createDiv({ cls: "ytdlp-tool-actions" });
			const paint = () => {
				paintStatus(statusEl, plugin.tools.get(id));
				paintActions(actionsEl, plugin, id, statusEl);
			};
			paint();
			onCleanup(
				plugin.tools.subscribe((tid) => {
					if (tid === id) paint();
				}),
			);
			setting.addExtraButton((b) =>
				b
					.setIcon("folder-open")
					.setTooltip("Open folder")
					.onClick(async () => {
						const st = plugin.tools.get(id);
						if (st.found && st.path) {
							showItemInFolder(st.path);
							return;
						}
						fs.mkdirSync(plugin.tools.binDir, { recursive: true });
						if (!(await openPath(plugin.tools.binDir))) new Notice(`Couldn't open ${plugin.tools.binDir}`);
					}),
			);
			setting.addButton((b) => {
				b.setButtonText("Check again");
				b.buttonEl.addClass("ytdlp-btn-recheck");
				b.onClick(async () => {
					b.setDisabled(true);
					try {
						await plugin.tools.detect(id);
						if (id === "ffmpeg") await plugin.tools.detect("ffprobe");
					} finally {
						b.setDisabled(false);
					}
				});
			});
		},
	};
}

/** A string setting's value ("" for anything else). */
function stringSetting(v: unknown): string {
	return typeof v === "string" ? v : "";
}

function explicitPathDef(id: ToolId, key: SettingKey, name: string, desc: string, keywords: string[]) {
	const info = TOOL_INFO[id];
	const exeFilter = process.platform === "win32" ? [{ name: "Programs", extensions: ["exe"] }] : undefined;
	return {
		id: key,
		category: "tools" as const,
		name,
		desc,
		keys: [key],
		keywords: ["path", "location", "executable", "browse", "custom", "own", ...keywords],
		className: "ytdlp-path-row",
		render: ({ plugin, setting, containerEl, onCleanup }: SettingRenderContext) => {
			const resultEl = containerEl.createDiv({ cls: "ytdlp-path-test-result" });
			let textInput: HTMLInputElement | null = null;
			const redetect = debounce(
				async () => {
					await plugin.tools.detect(id);
					if (id === "ffmpeg") await plugin.tools.detect("ffprobe");
				},
				800,
				true,
			);
			const commit = async (value: string) => {
				(plugin.settings as unknown as Record<string, unknown>)[key] = value.trim();
				await plugin.saveSettings();
				resultEl.empty();
				redetect();
			};
			onCleanup(() => redetect.cancel());
			setting.addText((t) => {
				textInput = t.inputEl;
				t.inputEl.addClass("ytdlp-path-input");
				t.setPlaceholder(process.platform === "win32" ? `C:\\path\\to\\${info.label.toLowerCase()}.exe` : `/path/to/${info.label.toLowerCase()}`)
					.setValue(stringSetting(plugin.settings[key]))
					.onChange((v) => void commit(v));
			});
			setting.addButton((b) =>
				b.setButtonText("Browse…").onClick(async () => {
					const picked = await pickFile({ title: `Choose ${info.label}`, filters: exeFilter });
					if (!picked) return;
					if (textInput) textInput.value = picked;
					await commit(picked);
				}),
			);
			setting.addButton((b) => {
				b.setButtonText("Test");
				b.buttonEl.addClass("ytdlp-btn-test");
				b.onClick(async () => {
					const value = textInput?.value ?? "";
					resultEl.empty();
					if (!value.trim()) {
						resultEl.setText("Enter a path first. Leave it empty to let the plugin find the tool by itself.");
						return;
					}
					b.setDisabled(true);
					resultEl.setText("Testing…");
					try {
						const r = await plugin.tools.testPath(id, value);
						resultEl.empty();
						resultEl.toggleClass("is-ok", r.ok);
						resultEl.toggleClass("is-error", !r.ok);
						resultEl.setText(r.ok ? `Works: ${r.message}` : `Doesn't work: ${r.message}`);
					} finally {
						b.setDisabled(false);
					}
				});
			});
		},
	};
}

export const toolSettings: SettingDef[] = defineSettings([
	{
		id: "tools-recheck-all",
		category: "tools",
		name: "Check all tools",
		desc: "Search again for yt-dlp, ffmpeg, ffprobe, deno and Python, and read their versions.",
		keywords: ["detect", "scan", "refresh", "rescan", "find"],
		render: ({ plugin, setting }) => {
			setting.addButton((b) =>
				b
					.setButtonText("Check all again")
					.setCta()
					.onClick(async () => {
						b.setDisabled(true);
						try {
							await plugin.tools.detectAll();
							const missing = plugin.tools.all().filter((s) => !s.found && s.id !== "python");
							new Notice(missing.length === 0 ? "All tools found." : `Missing: ${missing.map((s) => TOOL_INFO[s.id].label).join(", ")}`);
						} finally {
							b.setDisabled(false);
						}
					}),
			);
		},
	},
	toolStatusDef("yt-dlp", ["yt-dlp", "youtube-dl", "downloader"]),
	explicitPathDef(
		"yt-dlp",
		"ytDlpPath",
		"yt-dlp executable",
		"Use your own yt-dlp (for example a yt-dlp.exe you already have). Pick the file or the folder that contains it. Leave empty to find it automatically.",
		["yt-dlp.exe", "yt-dlp"],
	),
	{
		id: "engine",
		category: "tools",
		name: "Engine",
		desc: "Standalone binary: the single yt-dlp program (no Python needed, recommended). Pip module: runs python -m yt_dlp, for people who manage yt-dlp with pip.",
		keys: ["engine"],
		keywords: ["pip", "python", "module", "binary", "standalone", "yt_dlp"],
		render: ({ plugin, setting, refresh }) => {
			setting.addDropdown((d) =>
				d
					.addOption("binary", "Standalone binary")
					.addOption("pip", "Pip module (python -m yt_dlp)")
					.setValue(plugin.settings.engine)
					.onChange(async (v) => {
						plugin.settings.engine = v as "binary" | "pip";
						await plugin.saveSettings();
						await plugin.tools.detect("python");
						await plugin.tools.detect("yt-dlp");
						refresh();
					}),
			);
		},
	},
	toolStatusDef("ffmpeg", ["ffmpeg", "merge", "convert", "codec"]),
	explicitPathDef(
		"ffmpeg",
		"ffmpegPath",
		"ffmpeg executable",
		"Use your own ffmpeg. ffprobe is looked for in the same folder. Leave empty to find it automatically.",
		["ffmpeg.exe", "ffprobe"],
	),
	toolStatusDef("ffprobe", ["ffprobe", "probe"]),
	toolStatusDef("deno", ["deno", "javascript", "js", "runtime", "youtube", "challenge"]),
	explicitPathDef("deno", "denoPath", "deno executable", "Use your own deno. Leave empty to find it automatically.", ["deno.exe", "javascript", "runtime"]),
	toolStatusDef("python", ["python", "pip", "py", "module"]),
	explicitPathDef(
		"python",
		"pythonPath",
		"Python executable",
		"Use a specific Python (only needed for running yt-dlp as a pip module). Leave empty to use the newest one found.",
		["python.exe", "py", "pip", "interpreter"],
	),
]);
