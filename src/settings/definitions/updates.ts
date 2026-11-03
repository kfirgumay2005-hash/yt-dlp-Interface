import { Notice } from "obsidian";
import { INSTALLABLE } from "../../tools/toolService.ts";
import { TOOL_INFO } from "../../tools/toolManager.ts";
import { dropdown, number, toggle } from "../controls.ts";
import { defineSettings, type SettingDef } from "../registry.ts";
import { asyncHandler } from "../../core/async.ts";

function ago(ts: number): string {
	if (!ts) return "never";
	const m = Math.round((Date.now() - ts) / 60_000);
	if (m < 1) return "just now";
	if (m < 60) return `${m} min ago`;
	const h = Math.round(m / 60);
	if (h < 48) return `${h} h ago`;
	return `${Math.round(h / 24)} days ago`;
}

export const updateSettings: SettingDef[] = [
	...defineSettings([
		{
			id: "updates-check-now",
			category: "updates",
			name: "Check for updates",
			desc: "yt-dlp stops working with some sites when it gets old. Check GitHub for new versions of yt-dlp, ffmpeg and deno now.",
			keywords: ["update", "upgrade", "new version", "latest", "github", "release"],
			className: "ytdlp-updates-row",
			render: ({ plugin, setting, containerEl, refresh }) => {
				const list = containerEl.createDiv({ cls: "ytdlp-updates-list" });
				const paint = () => {
					list.empty();
					list.createDiv({ cls: "ytdlp-muted", text: `Last checked: ${ago(plugin.state.lastUpdateCheck)}` });
					for (const t of INSTALLABLE) {
						const st = plugin.tools.get(t);
						const latest = plugin.state.latest[t];
						const u = plugin.toolService.updateAvailable(t);
						const row = list.createDiv({ cls: "ytdlp-updates-item" });
						row.createSpan({ cls: "ytdlp-updates-name", text: TOOL_INFO[t].label });
						row.createSpan({
							cls: "ytdlp-updates-state",
							text: !st.found
								? "not installed"
								: u
									? `${u.current} → ${u.latest.version} available`
									: `${st.version ?? "?"}${latest ? " (up to date)" : ""}`,
						});
						if (u) {
							const b = row.createEl("button", { text: "Update", cls: "mod-cta" });
							b.addEventListener("click", asyncHandler(async () => {
								b.disabled = true;
								await plugin.toolService.update(t);
								paint();
							}));
						}
						if (latest?.notes && u) {
							const det = row.createEl("details", { cls: "ytdlp-updates-notes" });
							det.createEl("summary", { text: "What's new" });
							det.createDiv({ text: latest.notes });
							det.createEl("a", { text: "Release page", href: latest.htmlUrl });
						}
					}
				};
				paint();
				setting.addButton((b) =>
					b
						.setButtonText("Check now")
						.setCta()
						.onClick(async () => {
							b.setDisabled(true);
							try {
								const { errors } = await plugin.toolService.checkForUpdates(true);
								if (errors.length) new Notice(`Some checks failed: ${errors.join("; ")}`, 8000);
								refresh();
							} finally {
								b.setDisabled(false);
							}
						}),
				);
			},
		},
	]),
	dropdown("ytDlpChannel", {
		category: "updates",
		name: "yt-dlp update channel",
		desc: "Stable: tested releases (recommended). Nightly: daily builds with the newest site fixes. Master: every change, least tested.",
		keywords: ["stable", "nightly", "master", "channel", "beta", "release"],
		options: [
			["stable", "Stable"],
			["nightly", "Nightly"],
			["master", "Master"],
		],
		onChange: async (plugin) => {
			await plugin.toolService.checkForUpdates(true);
		},
		refreshOnChange: true,
	}),
	number("updateCheckIntervalHours", {
		category: "updates",
		name: "Check interval",
		desc: "How often to look for new versions in the background. Results are cached, so GitHub isn't asked on every download.",
		keywords: ["interval", "frequency", "hours", "background", "schedule"],
		min: 1,
		max: 720,
		unit: "hours",
	}),
	toggle("notifyBeforeDownload", {
		category: "updates",
		name: "Notify before every download",
		desc: "When a newer yt-dlp exists, show a small notice when you start a download (Update now / Later / Skip this version). The download still starts.",
		keywords: ["notice", "banner", "remind", "notification", "alert"],
	}),
	toggle("autoUpdateYtDlp", {
		category: "updates",
		name: "Auto-update yt-dlp",
		desc: "Install yt-dlp updates silently before the next download, with a notice afterwards. Only for the plugin's own copy or a pip install.",
		keywords: ["automatic", "silent", "auto update", "background"],
	}),
	toggle("autoUpdateFfmpeg", {
		category: "updates",
		name: "Auto-update ffmpeg",
		desc: "Same, for the plugin's own ffmpeg (a big download, about 200 MB).",
		keywords: ["automatic", "silent", "auto update"],
	}),
	toggle("autoUpdateDeno", {
		category: "updates",
		name: "Auto-update deno",
		desc: "Same, for the plugin's own deno.",
		keywords: ["automatic", "silent", "auto update", "javascript"],
	}),
];
