/** All commands (no default hotkeys). Later milestones add theirs through `COMMAND_GROUPS`. */

import { Notice } from "obsidian";
import { extractUrls } from "./core/urls.ts";
import type YtDlpPlugin from "./main.ts";
import { TutorialPicker } from "./ui/tutorialPicker.ts";
import type { DownloadTab } from "./ui/view/downloadTab.ts";

export type CommandGroup = (plugin: YtDlpPlugin) => void;
export const COMMAND_GROUPS: CommandGroup[] = [];

async function clipboardUrls(): Promise<string[]> {
	let text = "";
	try {
		text = await navigator.clipboard.readText();
	} catch {
		new Notice("Couldn't read the clipboard.");
		return [];
	}
	const urls = extractUrls(text);
	if (urls.length === 0) new Notice("No link found in the clipboard.");
	return urls;
}

export function registerCommands(plugin: YtDlpPlugin): void {
	const q = () => plugin.downloads.queue;

	plugin.addCommand({ id: "open-panel", name: "Open the yt-dlp panel", callback: () => void plugin.openPanel() });

	plugin.addCommand({
		id: "download-clipboard",
		name: "Download link from clipboard",
		callback: async () => {
			const urls = await clipboardUrls();
			if (urls.length) await plugin.downloads.startDownloads(urls.map((url) => ({ url })));
		},
	});

	plugin.addCommand({
		id: "download-clipboard-options",
		name: "Download link from clipboard with options…",
		callback: async () => {
			const urls = await clipboardUrls();
			if (!urls.length) return;
			if (plugin.openOptions) {
				plugin.openOptions(urls);
				return;
			}
			const view = await plugin.openPanel("download");
			view?.tab<DownloadTab>("download")?.setLinks(urls.join("\n"));
		},
	});

	plugin.addCommand({
		id: "cancel-current",
		name: "Cancel current download",
		callback: () => {
			const cur = q().current();
			if (!cur) {
				new Notice("Nothing is downloading.");
				return;
			}
			q().cancel(cur.id);
		},
	});

	plugin.addCommand({
		id: "cancel-all",
		name: "Cancel all downloads",
		callback: () => {
			const n = q().cancelAll();
			new Notice(n ? `Cancelled ${n} download${n === 1 ? "" : "s"}.` : "Nothing to cancel.");
		},
	});

	plugin.addCommand({
		id: "retry-failed",
		name: "Retry failed downloads",
		callback: () => {
			const n = q().retryFailed();
			new Notice(n ? `Retrying ${n} download${n === 1 ? "" : "s"}.` : "No failed downloads.");
		},
	});

	plugin.addCommand({ id: "check-tool-updates", name: "Check for tool updates", callback: () => void plugin.toolService.checkAndReport() });

	plugin.addCommand({
		id: "update-yt-dlp",
		name: "Update yt-dlp now",
		callback: async () => {
			await plugin.toolService.checkForUpdates(true);
			const st = plugin.tools.get("yt-dlp");
			if (!st.found) {
				await plugin.toolService.install(["yt-dlp"]);
				return;
			}
			if (!plugin.toolService.updateAvailable("yt-dlp")) {
				new Notice(`yt-dlp ${st.version} is the latest version on the ${plugin.settings.ytDlpChannel} channel.`);
				return;
			}
			await plugin.toolService.update("yt-dlp");
		},
	});

	plugin.addCommand({ id: "open-tools-setup", name: "Open tools setup", callback: () => plugin.openSetup() });

	plugin.addCommand({
		id: "check-tools",
		name: "Check tools again",
		callback: async () => {
			await plugin.tools.detectAll();
			const missing = plugin.tools.all().filter((s) => !s.found && s.id !== "python");
			new Notice(missing.length === 0 ? "All tools found." : `Missing: ${missing.map((s) => s.id).join(", ")}`);
		},
	});

	plugin.addCommand({ id: "start-tutorial", name: "Start tutorial…", callback: () => new TutorialPicker(plugin).open() });
	plugin.addCommand({ id: "search-settings", name: "Search settings…", callback: () => void plugin.openSettings({ search: true }) });

	for (const g of COMMAND_GROUPS) g(plugin);
}
