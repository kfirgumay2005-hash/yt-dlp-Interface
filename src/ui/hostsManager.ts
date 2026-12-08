/**
 * The hosts-file manager UI: quick YouTube toggle and its address list, add entry, the entries table (toggle, IP, host,
 * group, delete), preset groups, raw editor and backups. Rendered in the panel's Hosts tab and in
 * Settings → Hosts file.
 */

import { App, Modal, Notice, setIcon } from "obsidian";
import { addHost, hostRows, isHostName, isIp, normalizeHostInput, removeHost, setHostEnabled, validateRaw, wwwCounterpart, type HostRow } from "../core/hosts.ts";
import type { HostGroup } from "../core/settings.ts";
import { DOH_HINT, type HostsController } from "../hosts/hostsController.ts";
import { HostsService } from "../hosts/hostsService.ts";
import type YtDlpPlugin from "../main.ts";
import { confirm } from "./confirmModal.ts";
import { openPath } from "./system.ts";
import { asyncHandler } from "../core/async.ts";

export class HostsManager {
	private plugin: YtDlpPlugin;
	private el: HTMLElement;
	private unsub: (() => void) | null = null;
	private filter = "";
	private groupFilter = "";
	private busy = false;
	private ytListOpen = false;

	constructor(plugin: YtDlpPlugin, el: HTMLElement) {
		this.plugin = plugin;
		this.el = el;
	}

	private get ctl(): HostsController {
		return this.plugin.hosts!;
	}

	mount(): void {
		this.el.addClass("ytdlp-hosts");
		if (!HostsService.supported() || !this.plugin.hosts) {
			this.el.createDiv({ cls: "ytdlp-empty", text: "The hosts-file manager is available on Windows only." });
			return;
		}
		this.unsub = this.ctl.service.subscribe(() => this.paint());
		this.paint();
		void this.ctl.service.read().catch((e) => new Notice((e as Error).message));
	}

	unmount(): void {
		this.unsub?.();
		this.unsub = null;
	}

	private async run(fn: () => Promise<unknown>): Promise<void> {
		if (this.busy) return;
		this.busy = true;
		this.el.addClass("is-busy");
		try {
			await fn();
		} finally {
			this.busy = false;
			this.el.removeClass("is-busy");
			this.paint();
		}
	}

	private paint(): void {
		const el = this.el;
		el.empty();
		const snap = this.ctl.service.snapshot;

		// Quick toggle.
		const top = el.createDiv({ cls: "ytdlp-hosts-top" });
		const ytState = this.ctl.youtubeState();
		const yt = ytState === "blocked";
		const state = top.createDiv({ cls: `ytdlp-hosts-state ${yt ? "is-blocked" : ytState === "partial" ? "is-partial" : ""}` });
		setIcon(state.createSpan({ cls: "ytdlp-btn-icon" }), yt ? "shield-ban" : ytState === "partial" ? "shield-half" : "shield-check");
		state.createSpan({ text: yt ? "YouTube is blocked" : ytState === "partial" ? "YouTube is partly blocked" : "YouTube is not blocked" });
		const toggle = top.createEl("button", { cls: "mod-cta", text: yt ? "Unblock YouTube" : "Block YouTube" });
		toggle.dataset.ytdlpHostsToggle = "true";
		toggle.addEventListener("click", () => void this.run(() => (yt ? this.ctl.unblockYouTube() : this.ctl.blockYouTube())));
		const reload = top.createEl("button", { cls: "clickable-icon", attr: { "aria-label": "Read the hosts file again" } });
		setIcon(reload, "refresh-cw");
		reload.addEventListener("click", () => void this.ctl.service.read());
		this.paintYouTubeHosts(el);
		const doh = el.createEl("details", { cls: "ytdlp-hosts-doh" });
		doh.createEl("summary", { text: "Still opens in the browser?" });
		doh.createDiv({ text: DOH_HINT });
		if (snap && !snap.exists) el.createDiv({ cls: "ytdlp-banner is-warning", text: "There is no hosts file yet. It will be created with Windows' default content when you add the first entry." });

		this.paintAdd(el);
		this.paintTable(el);
		this.paintGroups(el);

		// Raw editor + backups.
		const tools = el.createDiv({ cls: "ytdlp-hosts-tools" });
		const raw = tools.createEl("button", { text: "Edit the raw file…" });
		raw.addEventListener("click", () => new RawEditorModal(this.plugin.app, this.ctl, snap?.text ?? "").open());
		const backups = tools.createEl("button", { text: "Backups…" });
		backups.addEventListener("click", () => new BackupsModal(this.plugin.app, this.ctl).open());
		const flush = tools.createEl("button", { text: "Flush DNS" });
		flush.addEventListener("click", () => void this.run(() => this.ctl.flushDns()));
		el.createDiv({ cls: "ytdlp-muted", text: `File: ${this.ctl.service.hostsPath}. Every change asks for administrator permission (a Windows prompt) and backs the file up first.` });
		this.paintIcs(el);
	}

	/** The addresses the YouTube button blocks: remove any, add more, or go back to the defaults. */
	private paintYouTubeHosts(el: HTMLElement): void {
		const hosts = this.ctl.youtubeGroup().hosts;
		const box = el.createEl("details", { cls: "ytdlp-hosts-yt-list" });
		box.dataset.ytdlpHostsYtList = "true";
		box.open = this.ytListOpen;
		box.addEventListener("toggle", () => (this.ytListOpen = box.open));
		box.createEl("summary", { text: `Addresses this button blocks (${hosts.length})` });
		const list = box.createDiv({ cls: "ytdlp-hosts-yt-items" });
		if (hosts.length === 0) list.createDiv({ cls: "ytdlp-empty", text: "No addresses. Add one below." });
		for (const h of hosts) {
			const row = list.createDiv({ cls: "ytdlp-hosts-yt-item" });
			const blocked = this.ctl.service.isBlocked(h);
			row.createSpan({ cls: `ytdlp-hosts-yt-dot${blocked ? " is-blocked" : ""}`, attr: { "aria-label": blocked ? "Blocked now" : "Not blocked now" } });
			row.createSpan({ cls: "ytdlp-mono ytdlp-hosts-yt-host", text: h });
			const del = row.createEl("button", { cls: "clickable-icon", attr: { "aria-label": `Remove ${h} from the YouTube button${blocked ? " (it is unblocked)" : ""}` } });
			setIcon(del, "x");
			del.disabled = this.busy;
			del.addEventListener("click", () => void this.run(() => this.ctl.removeYouTubeHost(h)));
		}
		const form = box.createEl("form", { cls: "ytdlp-hosts-yt-add" });
		const input = form.createEl("input", { type: "text", attr: { placeholder: "Add an address, e.g. music.youtube.com", "aria-label": "Address to add" } });
		form.createEl("button", { text: "Add", attr: { type: "submit" } });
		const reset = form.createEl("button", { text: "Defaults", attr: { type: "button", "aria-label": "Go back to the default YouTube addresses" } });
		const err = box.createDiv({ cls: "ytdlp-setting-error" });
		form.addEventListener("submit", (e) => {
			e.preventDefault();
			const h = normalizeHostInput(input.value);
			if (!isHostName(h)) return void err.setText(`“${input.value}” isn't a valid site name.`);
			void this.run(() => this.ctl.addYouTubeHosts([h]));
		});
		reset.addEventListener("click", () => void this.run(() => this.ctl.resetYouTubeHosts()));
	}

	/** hosts.ics: a second file Windows reads; blocks there survive unblocking in the hosts file. */
	private paintIcs(el: HTMLElement): void {
		const ics = this.ctl.service.ics;
		const box = el.createDiv({ cls: "ytdlp-hosts-ics" });
		box.dataset.ytdlpHostsIcs = "true";
		if (ics?.youtubeBlocked.length) {
			box.createDiv({
				cls: "ytdlp-banner is-warning",
				text: `hosts.ics also blocks ${ics.youtubeBlocked.join(", ")}. Unblocking here doesn't remove that — reset hosts.ics below.`,
			});
		}
		const row = box.createDiv({ cls: "ytdlp-hosts-ics-row" });
		const info = row.createDiv({ cls: "ytdlp-hosts-ics-info" });
		info.createDiv({ cls: "ytdlp-hosts-ics-title", text: "Reset hosts.ics" });
		info.createDiv({
			cls: "ytdlp-muted",
			text: "Already unblocked YouTube but the warning or the block still appears? Windows also reads hosts.ics, next to the hosts file, and blocks written there stay. This erases all content of hosts.ics (a copy goes to the backups folder first).",
		});
		info.createDiv({
			cls: "ytdlp-muted",
			text: !ics || !ics.exists ? "hosts.ics doesn't exist on this PC — nothing to reset." : ics.size === 0 ? "hosts.ics is empty." : `hosts.ics: ${ics.entries} active ${ics.entries === 1 ? "entry" : "entries"}.`,
		});
		const btn = row.createEl("button", { text: "Reset hosts.ics…", cls: ics?.youtubeBlocked.length ? "mod-warning" : "" });
		btn.dataset.ytdlpHostsIcsReset = "true";
		btn.disabled = !ics?.exists || ics.size === 0;
		btn.addEventListener("click", () => void this.run(() => this.ctl.resetIcs()));
	}

	private paintAdd(el: HTMLElement): void {
		const form = el.createEl("form", { cls: "ytdlp-hosts-add" });
		form.dataset.ytdlpHostsAdd = "true";
		const host = form.createEl("input", { type: "text", attr: { placeholder: "Site, e.g. youtube.com or a pasted link", "aria-label": "Host" } });
		const ip = form.createEl("input", { type: "text", cls: "ytdlp-hosts-ip", attr: { "aria-label": "IP address" } });
		ip.value = this.plugin.settings.hostsDefaultIp;
		const group = form.createEl("input", { type: "text", cls: "ytdlp-hosts-group", attr: { placeholder: "Group (optional)", list: "ytdlp-host-groups", "aria-label": "Group" } });
		const dl = form.createEl("datalist", { attr: { id: "ytdlp-host-groups" } });
		for (const g of this.ctl.groups) dl.createEl("option", { value: g.name });
		const both = form.createEl("label", { cls: "ytdlp-check" });
		const bothCb = both.createEl("input", { type: "checkbox" });
		bothCb.checked = true;
		both.appendText("Also with/without www.");
		const add = form.createEl("button", { text: "Add", cls: "mod-cta", attr: { type: "submit" } });
		const err = form.createDiv({ cls: "ytdlp-setting-error" });
		form.addEventListener("submit", (e) => {
			e.preventDefault();
			const h = normalizeHostInput(host.value);
			const addr = ip.value.trim() || "127.0.0.1";
			if (!isHostName(h)) return void err.setText(`“${host.value}” isn't a valid site name.`);
			if (!isIp(addr)) return void err.setText(`“${addr}” isn't an IP address.`);
			err.setText("");
			const hosts = [h, ...(bothCb.checked && wwwCounterpart(h) ? [wwwCounterpart(h)!] : [])];
			const snap = this.ctl.service.snapshot;
			const existing = snap ? hostRows(snap.file).filter((r) => hosts.includes(r.host)) : [];
			void this.run(async () => {
				if (existing.length && existing.every((r) => r.enabled)) {
					new Notice(`${h} is already in the hosts file and active.`);
					return;
				}
				if (existing.length) {
					const ok = await confirm(this.plugin.app, { title: "Already there", message: `${h} is already in the hosts file but turned off. Turn it on?`, confirmText: "Turn on" });
					if (!ok) return;
				}
				if (group.value.trim()) this.addToGroup(group.value.trim(), hosts);
				await this.ctl.change((f) => hosts.reduce((acc, x) => addHost(acc, x, addr, true), f), `${h} added`);
				host.value = "";
			});
		});
		add.disabled = this.busy;
	}

	private addToGroup(name: string, hosts: string[]): void {
		const groups = this.plugin.settings.hostGroups;
		let g = groups.find((x) => x.name.toLowerCase() === name.toLowerCase());
		if (!g) {
			g = { name, hosts: [] };
			groups.push(g);
		}
		for (const h of hosts) if (!g.hosts.includes(h)) g.hosts.push(h);
		void this.plugin.saveSettings();
	}

	private paintTable(el: HTMLElement): void {
		const snap = this.ctl.service.snapshot;
		const rows = snap ? hostRows(snap.file) : [];
		const head = el.createDiv({ cls: "ytdlp-hosts-table-head" });
		head.createEl("h4", { text: `Entries (${rows.filter((r) => !r.protected).length})` });
		const f = head.createEl("input", { type: "search", attr: { placeholder: "Filter…", "aria-label": "Filter entries" } });
		f.value = this.filter;
		f.addEventListener("input", () => {
			this.filter = f.value;
			this.paintRows(body, rows);
		});
		const g = head.createEl("select", { cls: "dropdown", attr: { "aria-label": "Group" } });
		g.createEl("option", { value: "", text: "All groups" });
		for (const grp of this.ctl.groups) g.createEl("option", { value: grp.name, text: grp.name });
		g.value = this.groupFilter;
		g.addEventListener("change", () => {
			this.groupFilter = g.value;
			this.paintRows(body, rows);
		});
		const table = el.createDiv({ cls: "ytdlp-hosts-table", attr: { role: "table" } });
		table.dataset.ytdlpHostsTable = "true";
		const hr = table.createDiv({ cls: "ytdlp-hosts-row is-head", attr: { role: "row" } });
		for (const t of ["On", "IP", "Site", "Group", ""]) hr.createDiv({ text: t, attr: { role: "columnheader" } });
		const body = table.createDiv();
		this.paintRows(body, rows);
	}

	private paintRows(body: HTMLElement, rows: HostRow[]): void {
		body.empty();
		const q = this.filter.trim().toLowerCase();
		const shown = rows.filter((r) => (!q || r.host.includes(q) || r.ip.includes(q)) && (!this.groupFilter || this.ctl.groupOf(r.host) === this.groupFilter));
		if (shown.length === 0) body.createDiv({ cls: "ytdlp-empty", text: rows.length ? "No entries match." : "No entries yet." });
		for (const r of shown) {
			const row = body.createDiv({ cls: `ytdlp-hosts-row${r.enabled ? "" : " is-off"}${r.protected ? " is-protected" : ""}`, attr: { role: "row" } });
			const c1 = row.createDiv();
			if (r.protected) {
				const lock = c1.createSpan({ cls: "ytdlp-btn-icon", attr: { "aria-label": "System entry — not changed by the plugin" } });
				setIcon(lock, "lock");
			} else {
				const cb = c1.createEl("input", { type: "checkbox", attr: { "aria-label": r.enabled ? `Turn off ${r.host}` : `Turn on ${r.host}` } });
				cb.checked = r.enabled;
				cb.disabled = this.busy;
				cb.addEventListener("change", () => void this.run(() => this.ctl.change((f) => setHostEnabled(f, r.host, cb.checked), `${r.host} ${cb.checked ? "on" : "off"}`)));
			}
			row.createDiv({ cls: "ytdlp-mono", text: r.ip });
			row.createDiv({ cls: "ytdlp-hosts-host", text: r.host });
			row.createDiv({ cls: "ytdlp-muted", text: this.ctl.groupOf(r.host) });
			const c5 = row.createDiv();
			if (!r.protected) {
				const del = c5.createEl("button", { cls: "clickable-icon", attr: { "aria-label": `Delete ${r.host}` } });
				setIcon(del, "trash-2");
				del.disabled = this.busy;
				del.addEventListener("click", () => void this.run(() => this.ctl.change((f) => removeHost(f, r.host), `${r.host} removed`)));
			}
		}
	}

	private paintGroups(el: HTMLElement): void {
		const box = el.createDiv({ cls: "ytdlp-hosts-groups" });
		box.dataset.ytdlpHostsGroups = "true";
		const head = box.createDiv({ cls: "ytdlp-hosts-table-head" });
		head.createEl("h4", { text: "Preset groups" });
		const add = head.createEl("button", { text: "New group" });
		add.addEventListener("click", () => new GroupModal(this.plugin, null, () => this.paint()).open());
		const snap = this.ctl.service.snapshot;
		for (const g of this.ctl.groups) {
			const row = box.createDiv({ cls: "ytdlp-hosts-group-row" });
			const t = row.createDiv({ cls: "ytdlp-hosts-group-text" });
			t.createDiv({ cls: "ytdlp-preset-name", text: g.name });
			const blocked = snap ? g.hosts.filter((h) => this.ctl.service.isBlocked(h)).length : 0;
			t.createDiv({ cls: "ytdlp-muted", text: `${g.hosts.length} site${g.hosts.length === 1 ? "" : "s"} · ${blocked} blocked — ${g.hosts.join(", ")}` });
			const actions = row.createDiv({ cls: "ytdlp-preset-actions" });
			const btn = (text: string, fn: () => Promise<unknown> | void, cta = false) => {
				const b = actions.createEl("button", { text, cls: cta ? "mod-cta" : "" });
				b.disabled = this.busy;
				b.addEventListener("click", () => void this.run(async () => fn()));
			};
			btn("Block all", () => this.ctl.setGroupEnabled(g, true), blocked < g.hosts.length);
			btn("Unblock all", () => this.ctl.setGroupEnabled(g, false));
			const edit = actions.createEl("button", { cls: "clickable-icon", attr: { "aria-label": `Edit ${g.name}` } });
			setIcon(edit, "pencil");
			edit.addEventListener("click", () => new GroupModal(this.plugin, g, () => this.paint()).open());
			const del = actions.createEl("button", { cls: "clickable-icon", attr: { "aria-label": `Delete group ${g.name}` } });
			setIcon(del, "trash-2");
			del.addEventListener("click", asyncHandler(async () => {
				const ok = await confirm(this.plugin.app, {
					title: `Delete the group “${g.name}”?`,
					message: "The group is removed from the plugin. Its entries stay in the hosts file (delete them in the table if you want).",
					confirmText: "Delete group",
					destructive: true,
				});
				if (!ok) return;
				this.plugin.settings.hostGroups = this.ctl.groups.filter((x) => x !== g);
				await this.plugin.saveSettings();
				this.paint();
			}));
		}
	}
}

class GroupModal extends Modal {
	private plugin: YtDlpPlugin;
	private group: HostGroup | null;
	private onDone: () => void;

	constructor(plugin: YtDlpPlugin, group: HostGroup | null, onDone: () => void) {
		super(plugin.app);
		this.plugin = plugin;
		this.group = group;
		this.onDone = onDone;
	}

	override onOpen(): void {
		this.titleEl.setText(this.group ? `Edit “${this.group.name}”` : "New preset group");
		const c = this.contentEl;
		c.createEl("label", { text: "Name" });
		const name = c.createEl("input", { type: "text", cls: "ytdlp-full-width" });
		name.value = this.group?.name ?? "";
		c.createEl("label", { text: "Sites (one per line; links are fine)" });
		const sites = c.createEl("textarea", { cls: "ytdlp-full-width ytdlp-mono", attr: { rows: "8" } });
		sites.value = (this.group?.hosts ?? []).join("\n");
		const err = c.createDiv({ cls: "ytdlp-setting-error" });
		const footer = c.createDiv({ cls: "ytdlp-modal-footer" });
		footer.createDiv({ cls: "ytdlp-spacer" });
		const cancel = footer.createEl("button", { text: "Cancel" });
		cancel.addEventListener("click", () => this.close());
		const save = footer.createEl("button", { text: "Save", cls: "mod-cta" });
		save.addEventListener("click", asyncHandler(async () => {
			const n = name.value.trim();
			const hosts = [...new Set(sites.value.split(/\r?\n/).map(normalizeHostInput).filter(Boolean))];
			const bad = hosts.filter((h) => !isHostName(h));
			if (!n) return void err.setText("Give the group a name.");
			if (bad.length) return void err.setText(`Not valid: ${bad.join(", ")}`);
			const groups = this.plugin.settings.hostGroups;
			if (groups.some((g) => g !== this.group && g.name.toLowerCase() === n.toLowerCase())) return void err.setText("A group with that name already exists.");
			if (this.group) {
				this.group.name = n;
				this.group.hosts = hosts;
			} else groups.push({ name: n, hosts });
			await this.plugin.saveSettings();
			this.close();
			this.onDone();
		}));
	}

	override onClose(): void {
		this.contentEl.empty();
	}
}

class RawEditorModal extends Modal {
	private ctl: HostsController;
	private text: string;

	constructor(app: App, ctl: HostsController, text: string) {
		super(app);
		this.ctl = ctl;
		this.text = text;
	}

	override onOpen(): void {
		this.modalEl.addClass("ytdlp-raw-hosts-modal");
		this.titleEl.setText("Hosts file");
		const c = this.contentEl;
		c.createDiv({ cls: "ytdlp-muted", text: "Edit by hand. Lines starting with # are comments (a commented “IP site” line is a turned-off entry). The file is checked before saving, and backed up first." });
		const ta = c.createEl("textarea", { cls: "ytdlp-raw-hosts ytdlp-mono", attr: { spellcheck: "false" } });
		ta.value = this.text;
		const problems = c.createDiv({ cls: "ytdlp-raw-problems" });
		const check = () => {
			const p = validateRaw(ta.value);
			problems.empty();
			for (const x of p.slice(0, 20)) problems.createDiv({ cls: "ytdlp-setting-error", text: `Line ${x.line}: ${x.problem}` });
			return p;
		};
		ta.addEventListener("input", () => check());
		const footer = c.createDiv({ cls: "ytdlp-modal-footer" });
		footer.createDiv({ cls: "ytdlp-spacer" });
		const cancel = footer.createEl("button", { text: "Cancel" });
		cancel.addEventListener("click", () => this.close());
		const save = footer.createEl("button", { text: "Save", cls: "mod-cta" });
		save.addEventListener("click", asyncHandler(async () => {
			if (check().length) {
				new Notice("Fix the lines marked in red first.");
				return;
			}
			save.disabled = true;
			try {
				const text = ta.value.replace(/\r?\n/g, this.text.includes("\r\n") || !this.text ? "\r\n" : "\n");
				const changed = await this.ctl.service.replaceAll(text, "edited by hand");
				if (changed) this.ctl.doneNotice("edited by hand");
				this.close();
			} catch (e) {
				this.ctl.errorNotice(e);
			} finally {
				save.disabled = false;
			}
		}));
	}

	override onClose(): void {
		this.contentEl.empty();
	}
}

export class BackupsModal extends Modal {
	private ctl: HostsController;

	constructor(app: App, ctl: HostsController) {
		super(app);
		this.ctl = ctl;
	}

	override async onOpen(): Promise<void> {
		this.titleEl.setText("Hosts file backups");
		const c = this.contentEl;
		const list = await this.ctl.service.listBackups();
		if (list.length === 0) c.createDiv({ cls: "ytdlp-empty", text: "No backups yet. One is made before every change." });
		const box = c.createDiv({ cls: "ytdlp-card-list" });
		for (const b of list) {
			const row = box.createDiv({ cls: "ytdlp-card ytdlp-backup-row" });
			const t = row.createDiv({ cls: "ytdlp-job-main" });
			t.createDiv({ text: b.date.toLocaleString() });
			t.createDiv({ cls: "ytdlp-muted", text: `${b.name} · ${b.size} bytes` });
			const view = row.createEl("button", { text: "Open" });
			view.addEventListener("click", () => void openPath(b.path));
			const restore = row.createEl("button", { text: "Restore", cls: "mod-cta" });
			restore.addEventListener("click", asyncHandler(async () => {
				const ok = await confirm(this.app, { title: "Restore this backup?", message: `The hosts file goes back to how it was on ${b.date.toLocaleString()}. The current file is backed up first.`, confirmText: "Restore" });
				if (!ok) return;
				try {
					if (await this.ctl.service.restore(b)) this.ctl.doneNotice(`restored ${b.name}`);
					this.close();
				} catch (e) {
					this.ctl.errorNotice(e);
				}
			}));
		}
		const footer = c.createDiv({ cls: "ytdlp-modal-footer" });
		const folder = footer.createEl("button", { text: "Open backups folder" });
		folder.addEventListener("click", () => void openPath(this.ctl.service.backupDir));
	}

	override onClose(): void {
		this.contentEl.empty();
	}
}
