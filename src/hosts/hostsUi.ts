/** Hosts tab, commands, the Download-tab warning banner and the settings category (Windows). */

import { Notice } from "obsidian";
import { setHostEnabled } from "../core/hosts.ts";
import type YtDlpPlugin from "../main.ts";
import { BackupsModal, HostsManager } from "../ui/hostsManager.ts";
import { BANNERS } from "../ui/view/downloadTab.ts";
import { registerTab, type PanelTab } from "../ui/view/view.ts";
import { hostOf } from "../core/urls.ts";
import { HostsService } from "./hostsService.ts";
import { asyncHandler } from "../core/async.ts";

class HostsTab implements PanelTab {
	readonly id = "hosts" as const;
	readonly title = "Hosts";
	readonly icon = "shield";
	private plugin: YtDlpPlugin;
	private manager: HostsManager | null = null;

	constructor(plugin: YtDlpPlugin) {
		this.plugin = plugin;
	}

	render(el: HTMLElement): void {
		this.manager = new HostsManager(this.plugin, el.createDiv());
		this.manager.mount();
	}

	destroy(): void {
		this.manager?.unmount();
		this.manager = null;
	}
}

let registered = false;
export function registerHostsUi(): void {
	if (registered) return;
	registered = true;
	registerTab("hosts", (p) => new HostsTab(p), () => HostsService.supported());
	BANNERS.push(({ plugin, el, links, rerender }) => {
		const ctl = plugin.hosts;
		if (!ctl || links.length === 0) return;
		const blocked = [...new Set(links.flatMap((u) => ctl.blockingHostsFor(u)))];
		if (blocked.length === 0) return;
		const site = (hostOf(links.find((u) => ctl.blockingHostsFor(u).length)!) ?? blocked[0]).replace(/^www\./, "");
		const b = el.createDiv({ cls: "ytdlp-banner is-warning" });
		b.dataset.ytdlpBanner = "hosts";
		b.createDiv({ cls: "ytdlp-banner-text", text: `${site} is blocked in your hosts file. When you download, you can unblock it just for the download.` });
		const row = b.createDiv({ cls: "ytdlp-banner-actions" });
		const un = row.createEl("button", { text: "Unblock now" });
		un.addEventListener("click", asyncHandler(async () => {
			un.disabled = true;
			await ctl.change((f) => blocked.reduce((acc, h) => setHostEnabled(acc, h, false), f), `${site} unblocked`);
			rerender();
		}));
	});
}

export function registerHostsCommands(plugin: YtDlpPlugin): void {
	if (!HostsService.supported()) return;
	const ctl = () => plugin.hosts!;
	plugin.addCommand({ id: "block-youtube", name: "Block YouTube", callback: () => void ctl().blockYouTube() });
	plugin.addCommand({ id: "unblock-youtube", name: "Unblock YouTube", callback: () => void ctl().unblockYouTube() });
	plugin.addCommand({ id: "toggle-youtube-block", name: "Toggle YouTube block", callback: () => void ctl().toggleYouTube() });
	plugin.addCommand({ id: "open-hosts-manager", name: "Open hosts manager", callback: () => void plugin.openPanel("hosts") });
	plugin.addCommand({ id: "flush-dns", name: "Flush DNS cache", callback: () => void ctl().flushDns() });
	plugin.addCommand({
		id: "reset-hosts-ics",
		name: "Reset hosts.ics…",
		callback: async () => {
			await ctl().service.read().catch(() => {});
			await ctl().resetIcs();
		},
	});
	plugin.addCommand({
		id: "restore-hosts-backup",
		name: "Restore hosts backup…",
		callback: async () => {
			const list = await ctl().service.listBackups();
			if (list.length === 0) {
				new Notice("There are no hosts backups yet.");
				return;
			}
			new BackupsModal(plugin.app, ctl()).open();
		},
	});
}
