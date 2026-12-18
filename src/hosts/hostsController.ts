/**
 * Everything around the hosts file inside Obsidian: friendly notices, groups (YouTube and user
 * presets), the "Block YouTube" toggle and its address list, right-click items, and the
 * download pre-flight that offers to unblock a site temporarily and blocks it again afterwards
 * (even after a reload).
 */

import { Menu, Notice } from "obsidian";
import { addHost, hostRows, isBlocked, removeHost, setHostEnabled, wwwCounterpart, YOUTUBE_HOSTS, youtubeBlockState, type HostsFile } from "../core/hosts.ts";
import type { DownloadJob } from "../core/jobs.ts";
import { log } from "../core/log.ts";
import type { HostGroup } from "../core/settings.ts";
import { hostOf, isYouTube } from "../core/urls.ts";
import type YtDlpPlugin from "../main.ts";
import { choose } from "../ui/choiceModal.ts";
import { confirm } from "../ui/confirmModal.ts";
import { MENU_EXTENSIONS } from "../ui/menus.ts";
import { HostsService, UacDeclinedError, VerifyFailedError } from "./hostsService.ts";

export const DOH_HINT =
	"Browsers with “secure DNS” (DNS over HTTPS) or their own DNS cache may ignore the hosts file until restarted. In Chrome/Edge: Settings → Privacy and security → Security → turn off “Use secure DNS”. In Firefox: Settings → Privacy & Security → DNS over HTTPS → Off. Then restart the browser.";

export class HostsController {
	readonly service: HostsService;
	private plugin: YtDlpPlugin;

	constructor(plugin: YtDlpPlugin) {
		this.plugin = plugin;
		this.service = new HostsService({
			getBackupDir: () => plugin.folderPath("hostsBackupFolder"),
			getTempDir: () => plugin.folderPath("tempFolder"),
			getKeep: () => plugin.settings.hostsBackupsKeep,
		});
	}

	get groups(): HostGroup[] {
		return this.plugin.settings.hostGroups;
	}

	youtubeGroup(): HostGroup {
		return this.groups.find((g) => g.name.toLowerCase() === "youtube") ?? { name: "YouTube", hosts: [...YOUTUBE_HOSTS] };
	}

	/** The saved YouTube group, created when it was deleted. */
	private ensureYouTubeGroup(): HostGroup {
		let g = this.groups.find((x) => x.name.toLowerCase() === "youtube");
		if (!g) {
			g = { name: "YouTube", hosts: [...YOUTUBE_HOSTS] };
			this.groups.unshift(g);
		}
		return g;
	}

	/**
	 * Add addresses to the YouTube block button. When YouTube is blocked right now, they are
	 * blocked at once too, so the list always matches what the button does.
	 */
	async addYouTubeHosts(hosts: string[]): Promise<void> {
		const g = this.ensureYouTubeGroup();
		const fresh = hosts.filter((h) => !g.hosts.includes(h));
		if (fresh.length === 0) {
			new Notice(`${hosts.join(", ")} is already in the YouTube list.`);
			return;
		}
		const blockNow = this.youtubeBlocked();
		g.hosts.push(...fresh);
		await this.plugin.saveSettings();
		if (blockNow) await this.change((f) => fresh.reduce((acc, h) => (isBlocked(acc, h) ? acc : addHost(acc, h, this.plugin.settings.hostsDefaultIp, true)), f), `${fresh.join(", ")} blocked`);
		else this.service.notify();
	}

	/** Take an address off the YouTube block button; if it is blocked now, it is unblocked. */
	async removeYouTubeHost(host: string): Promise<void> {
		const g = this.ensureYouTubeGroup();
		g.hosts = g.hosts.filter((h) => h !== host);
		await this.plugin.saveSettings();
		if (this.service.isBlocked(host)) await this.change((f) => setHostEnabled(f, host, false), `${host} unblocked`);
		else this.service.notify();
	}

	/** Put the YouTube list back to the default addresses (doesn't touch the hosts file). */
	async resetYouTubeHosts(): Promise<void> {
		this.ensureYouTubeGroup().hosts = [...YOUTUBE_HOSTS];
		await this.plugin.saveSettings();
		this.service.notify();
	}

	groupOf(host: string): string {
		return this.groups.find((g) => g.hosts.includes(host))?.name ?? "";
	}

	/** State of the YouTube block button (see youtubeBlockState). */
	youtubeState(): "blocked" | "partial" | "open" {
		const snap = this.service.snapshot;
		return snap ? youtubeBlockState(snap.file, this.youtubeGroup().hosts) : "open";
	}

	/** True when YouTube's main addresses are blocked. */
	youtubeBlocked(): boolean {
		return this.youtubeState() === "blocked";
	}

	async init(): Promise<void> {
		if (!HostsService.supported()) return;
		try {
			await this.service.read();
		} catch (e) {
			log.warn("Couldn't read the hosts file", e);
		}
		await this.autoClearIcs("at startup");
		MENU_EXTENSIONS.push((menu, ctx) => this.menuItems(menu, ctx.url));
		this.plugin.downloads.preflights.push((jobs) => this.preflight(jobs));
		this.plugin.downloads.onFinishedAny.push((job) => void this.maybeReblock(job));
		// A temporary unblock from before a reload: block again now.
		if (this.plugin.state.pendingReblock) {
			const pending = this.plugin.state.pendingReblock;
			const stillRunning = this.plugin.downloads.queue.jobs.some((j) => pending.jobIds.includes(j.id) && (j.state === "queued" || j.state === "fetching" || j.state === "downloading"));
			if (!stillRunning) await this.reblock("after Obsidian restarted");
		}
	}

	/** Run a change with clear notices for every outcome. */
	async change(mutate: (f: HostsFile) => HostsFile, label: string, opts: { quiet?: boolean } = {}): Promise<boolean> {
		try {
			const changed = await this.service.apply(mutate, label);
			if (!changed) {
				if (!opts.quiet) new Notice("The hosts file already had that.");
			} else if (!opts.quiet) this.doneNotice(label);
			await this.autoClearIcs("after a block or unblock");
			return true;
		} catch (e) {
			this.errorNotice(e);
			return false;
		}
	}

	/** Flush the DNS cache; asks for admin rights when Windows requires them. */
	async flushDns(): Promise<void> {
		try {
			const r = await this.service.flushDns();
			new Notice(r === "flushed-as-admin" ? "DNS cache flushed (with administrator permission — this PC requires it)." : "DNS cache flushed.");
		} catch (e) {
			if (e instanceof UacDeclinedError) new Notice("The administrator prompt was declined, so the DNS cache was not flushed.", 6000);
			else new Notice(`Couldn't flush the DNS cache: ${(e as Error)?.message ?? e}`, 10_000);
			log.warn("Flush DNS failed", e);
		}
	}

	/** Confirm, then erase everything in hosts.ics. */
	async resetIcs(): Promise<void> {
		const ics = this.service.ics;
		if (!ics?.exists || ics.size === 0) {
			new Notice(ics?.exists ? "hosts.ics is already empty." : "There is no hosts.ics on this PC, so there is nothing to reset.");
			return;
		}
		const found = ics?.youtubeBlocked.length ? ` It currently blocks ${ics.youtubeBlocked.join(", ")}.` : "";
		const ok = await confirm(this.plugin.app, {
			title: "Reset hosts.ics?",
			message: `This erases all content of ${this.service.icsPath} (${ics?.entries ?? 0} active entries).${found} Windows reads this file like the hosts file, so blocks written there stay in effect after YouTube is unblocked here. A copy is saved in the backups folder first. Windows' Internet Connection Sharing (mobile hotspot) writes this file and recreates its own entries when needed. Windows will ask for administrator permission.`,
			confirmText: "Erase hosts.ics",
			destructive: true,
		});
		if (!ok) return;
		try {
			const changed = await this.service.resetIcs();
			new Notice(changed ? "hosts.ics was erased and the DNS cache flushed. Restart your browser if a site still looks blocked." : "hosts.ics is already empty.", 8000);
		} catch (e) {
			this.errorNotice(e);
		}
	}

	/**
	 * "Keep hosts.ics empty": when it's on and hosts.ics has content, erase it without asking
	 * (a copy goes to the backups folder; Windows asks for administrator permission).
	 */
	async autoClearIcs(why: string): Promise<void> {
		if (!this.plugin.settings.hostsAutoClearIcs || !HostsService.supported()) return;
		try {
			await this.service.read().catch(() => {});
			const ics = this.service.ics;
			if (!ics?.exists || ics.size === 0) return;
			log.info(`Keep hosts.ics empty: erasing it (${why})`);
			if (await this.service.resetIcs()) new Notice(`hosts.ics had content and was erased (${why}). A copy is in the backups folder.`, 6000);
		} catch (e) {
			if (e instanceof UacDeclinedError) new Notice("The administrator prompt was declined, so hosts.ics was not erased.", 6000);
			else new Notice(`Couldn't erase hosts.ics: ${(e as Error)?.message ?? e}`, 10_000);
			log.warn("Auto-clearing hosts.ics failed", e);
		}
	}

	/** Copy the hosts file's text to the clipboard. */
	async copyHostsText(text?: string): Promise<void> {
		try {
			const t = text ?? (await this.service.read()).text;
			await navigator.clipboard.writeText(t);
			new Notice("Hosts file copied to the clipboard.");
		} catch (e) {
			new Notice(`Couldn't copy the hosts file: ${(e as Error)?.message ?? e}`);
		}
	}

	doneNotice(label: string): void {
		const frag = createFragment();
		const box = frag.createDiv({ cls: "ytdlp-notice" });
		box.createDiv({ cls: "ytdlp-notice-title", text: `Hosts file updated: ${label}` });
		box.createDiv({ cls: "ytdlp-notice-detail", text: "DNS cache flushed. If a browser still behaves the old way, restart it (secure DNS can bypass the hosts file)." });
		new Notice(frag, 6000);
	}

	errorNotice(e: unknown): void {
		if (e instanceof UacDeclinedError) new Notice(e.message, 6000);
		else if (e instanceof VerifyFailedError) new Notice(e.message, 0);
		else new Notice(`Couldn't update the hosts file: ${(e as Error)?.message ?? e}`, 10_000);
		log.warn("Hosts update failed", e);
	}

	// ---------------------------------------------------------------- group operations

	addGroup(group: HostGroup, ip = this.plugin.settings.hostsDefaultIp): Promise<boolean> {
		return this.change((f) => group.hosts.reduce((acc, h) => addHost(acc, h, ip, true), f), `${group.name} blocked`);
	}

	setGroupEnabled(group: HostGroup, enabled: boolean): Promise<boolean> {
		return this.change(
			(f) => {
				let out = f;
				for (const h of group.hosts) {
					const present = hostRows(out).some((r) => r.host === h);
					out = present ? setHostEnabled(out, h, enabled) : enabled ? addHost(out, h, this.plugin.settings.hostsDefaultIp, true) : out;
				}
				return out;
			},
			`${group.name} ${enabled ? "blocked" : "unblocked"}`,
		);
	}

	removeGroupEntries(group: HostGroup): Promise<boolean> {
		return this.change((f) => group.hosts.reduce((acc, h) => removeHost(acc, h), f), `${group.name} entries removed`);
	}

	blockYouTube(): Promise<boolean> {
		return this.setGroupEnabled(this.youtubeGroup(), true);
	}

	unblockYouTube(): Promise<boolean> {
		return this.setGroupEnabled(this.youtubeGroup(), false);
	}

	async toggleYouTube(): Promise<void> {
		if (!this.service.snapshot) await this.service.read();
		await (this.youtubeBlocked() ? this.unblockYouTube() : this.blockYouTube());
	}

	// ---------------------------------------------------------------- menu

	private menuItems(menu: Menu, url: string): void {
		if (!HostsService.supported()) return;
		const host = hostOf(url);
		if (!host) return;
		const blocked = this.service.isBlocked(host);
		const hosts = [host, wwwCounterpart(host)].filter((h): h is string => !!h);
		menu.addItem((i) =>
			i
				.setTitle(blocked ? `Unblock ${host}` : `Block ${host} in hosts`)
				.setIcon(blocked ? "shield-off" : "shield-ban")
				.setSection("ytdlp")
				.onClick(() =>
					void this.change(
						(f) => hosts.reduce((acc, h) => (blocked ? setHostEnabled(acc, h, false) : addHost(acc, h, this.plugin.settings.hostsDefaultIp, true)), f),
						`${host} ${blocked ? "unblocked" : "blocked"}`,
					),
				),
		);
	}

	// ---------------------------------------------------------------- downloads

	/** Hosts in the file that block this job's site (for YouTube: the whole YouTube group). */
	blockingHostsFor(url: string): string[] {
		const snap = this.service.snapshot;
		const host = hostOf(url);
		if (!snap || !host) return [];
		const related = new Set<string>([host, wwwCounterpart(host) ?? host]);
		if (isYouTube(url)) for (const h of this.youtubeGroup().hosts) related.add(h);
		return [...related].filter((h) => isBlocked(snap.file, h));
	}

	private async preflight(jobs: DownloadJob[]): Promise<boolean> {
		if (!HostsService.supported()) return true;
		try {
			await this.service.read();
		} catch {
			return true;
		}
		const blocked = [...new Set(jobs.flatMap((j) => this.blockingHostsFor(j.url)))];
		if (blocked.length === 0) return true;
		const pending = this.plugin.state.pendingReblock;
		// Already temporarily unblocked for other downloads? (should not happen, but be safe)
		const site = hostOf(jobs.find((j) => this.blockingHostsFor(j.url).length)!.url)!.replace(/^www\./, "");
		const mode = this.plugin.settings.hostsTempUnblock;
		let choice: "temporary" | "unblock" | "cancel" | "continue" | null;
		if (mode === "temporary") choice = "temporary";
		else if (mode === "never") choice = "continue";
		else {
			const r = await choose(this.plugin.app, {
				title: `${site} is blocked`,
				message: `${site} is blocked in your hosts file, so yt-dlp can't reach it either. Unblock it just for this download (it's blocked again when the download finishes), unblock it for good, or cancel.`,
				choices: [
					{ id: "cancel", label: "Cancel" },
					{ id: "unblock", label: "Unblock" },
					{ id: "temporary", label: "Unblock temporarily", cta: true },
				],
			});
			choice = r.choice;
		}
		if (choice === "continue") return true;
		if (choice === null || choice === "cancel") return false;
		const ok = await this.change((f) => blocked.reduce((acc, h) => setHostEnabled(acc, h, false), f), `${site} unblocked${choice === "temporary" ? " for this download" : ""}`, { quiet: true });
		if (!ok) return false;
		if (choice === "temporary") {
			this.plugin.state.pendingReblock = {
				hosts: [...new Set([...(pending?.hosts ?? []), ...blocked])],
				jobIds: [...(pending?.jobIds ?? []), ...jobs.map((j) => j.id)],
			};
			await this.plugin.savePersisted();
			new Notice(`${site} is unblocked until the download finishes.`, 5000);
		} else {
			new Notice(`${site} unblocked.`, 4000);
		}
		return true;
	}

	/** When the last job of a temporary unblock finishes, block again. */
	private async maybeReblock(job: DownloadJob): Promise<void> {
		const pending = this.plugin.state.pendingReblock;
		if (!pending || !pending.jobIds.includes(job.id)) return;
		const open = this.plugin.downloads.queue.jobs.some((j) => pending.jobIds.includes(j.id) && !["done", "failed", "cancelled", "interrupted"].includes(j.state));
		if (open) return;
		await this.reblock("downloads finished");
	}

	private async reblock(why: string): Promise<void> {
		const pending = this.plugin.state.pendingReblock;
		if (!pending) return;
		const ok = await this.change((f) => pending.hosts.reduce((acc, h) => setHostEnabled(acc, h, true), f), `blocked again (${why})`, { quiet: true });
		if (ok) {
			this.plugin.state.pendingReblock = null;
			await this.plugin.savePersisted();
			new Notice(`${pending.hosts[0]?.replace(/^www\./, "") ?? "The site"} is blocked again in the hosts file.`, 5000);
		} else {
			new Notice("The site couldn't be blocked again automatically. Use “Block YouTube” or the Hosts tab.", 10_000);
		}
	}
}
