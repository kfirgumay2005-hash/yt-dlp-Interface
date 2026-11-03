/** The update banner shown at the top of the Download tab. */

import { TOOL_INFO } from "../../tools/toolManager.ts";
import { BANNERS } from "./downloadTab.ts";
import { asyncHandler } from "../../core/async.ts";

export function registerUpdateBanner(): void {
	BANNERS.push(({ plugin, el, rerender }) => {
		if (!plugin.settings.notifyBeforeDownload) return;
		const u = plugin.toolService.updateAvailable("yt-dlp");
		if (!u || plugin.state.skippedVersions["yt-dlp"] === u.latest.version) return;
		const b = el.createDiv({ cls: "ytdlp-banner is-info" });
		b.dataset.ytdlpBanner = "update";
		b.createDiv({ cls: "ytdlp-banner-text", text: `${TOOL_INFO["yt-dlp"].label} ${u.latest.version} is available (you have ${u.current}).` });
		const row = b.createDiv({ cls: "ytdlp-banner-actions" });
		const up = row.createEl("button", { text: "Update now", cls: "mod-cta" });
		up.addEventListener("click", asyncHandler(async () => {
			up.disabled = true;
			await plugin.toolService.update("yt-dlp");
			rerender();
		}));
		const later = row.createEl("button", { text: "Later" });
		later.addEventListener("click", () => b.remove());
		const skip = row.createEl("button", { text: "Skip this version" });
		skip.addEventListener("click", asyncHandler(async () => {
			plugin.state.skippedVersions["yt-dlp"] = u.latest.version;
			await plugin.savePersisted();
			rerender();
		}));
		if (u.latest.notes) {
			const det = b.createEl("details");
			det.createEl("summary", { text: "What's new" });
			det.createDiv({ cls: "ytdlp-update-notes", text: u.latest.notes });
			det.createEl("a", { text: "Release page", href: u.latest.htmlUrl });
		}
	});
}
