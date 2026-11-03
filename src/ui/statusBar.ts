/**
 * Status bar: current download (short title, %, speed) and how many are waiting; click opens the
 * Queue tab, right-click offers Cancel. Plus the ribbon icon badge with the active count.
 */

import { Menu, setIcon } from "obsidian";
import { formatBytes } from "../tools/download.ts";
import type YtDlpPlugin from "../main.ts";

function short(s: string, n = 28): string {
	return s.length > n ? `${s.slice(0, n - 1)}…` : s;
}

export class DownloadStatus {
	private plugin: YtDlpPlugin;
	private el: HTMLElement | null = null;
	private ribbon: HTMLElement | null = null;
	private badge: HTMLElement | null = null;
	private frame = 0;

	constructor(plugin: YtDlpPlugin) {
		this.plugin = plugin;
	}

	mount(): void {
		const p = this.plugin;
		if (p.settings.showRibbon) {
			this.ribbon = p.addRibbonIcon("download", "Open yt-dlp interface", () => void p.openPanel());
			this.ribbon.addClass("ytdlp-ribbon");
			this.badge = this.ribbon.createSpan({ cls: "ytdlp-ribbon-badge" });
		}
		if (p.settings.showStatusBar) {
			this.el = p.addStatusBarItem();
			this.el.addClass("ytdlp-status", "mod-clickable");
			this.el.setAttr("aria-label", "yt-dlp interface downloads");
			p.registerDomEvent(this.el, "click", () => void p.openPanel("queue"));
			p.registerDomEvent(this.el, "contextmenu", (e: MouseEvent) => {
				e.preventDefault();
				const q = p.downloads.queue;
				const cur = q.current();
				const m = new Menu();
				if (cur) m.addItem((i) => i.setTitle(`Cancel “${short(cur.title ?? cur.url, 40)}”`).setIcon("x").onClick(() => q.cancel(cur.id)));
				m.addItem((i) => i.setTitle("Cancel all").setIcon("square").setDisabled(q.activeCount() + q.queuedCount() === 0).onClick(() => q.cancelAll()));
				m.addItem((i) => i.setTitle("Open queue").setIcon("list-video").onClick(() => void p.openPanel("queue")));
				m.showAtMouseEvent(e);
			});
		}
		p.register(p.downloads.queue.subscribe(() => this.schedule()));
		this.paint();
	}

	private schedule(): void {
		if (this.frame) return;
		this.frame = window.requestAnimationFrame(() => {
			this.frame = 0;
			this.paint();
		});
	}

	paint(): void {
		const q = this.plugin.downloads.queue;
		const active = q.activeCount();
		const queued = q.queuedCount();
		if (this.badge) {
			this.badge.setText(active ? String(active) : "");
			this.badge.toggleClass("is-visible", active > 0);
		}
		const el = this.el;
		if (!el) return;
		el.empty();
		const cur = q.current();
		if (!cur && queued === 0) {
			el.addClass("is-idle");
			return;
		}
		el.removeClass("is-idle");
		setIcon(el.createSpan({ cls: "ytdlp-status-icon" }), "download");
		if (cur) {
			const p = cur.progress;
			const bits = [short(cur.title ?? "Downloading")];
			if (p.percent !== null && cur.state === "downloading") bits.push(`${Math.round(p.percent)}%`);
			else bits.push(p.stage.toLowerCase());
			if (p.speed) bits.push(`${formatBytes(p.speed)}/s`);
			el.createSpan({ text: bits.join(" · ") });
		}
		const more = active - (cur ? 1 : 0) + queued;
		if (more > 0) el.createSpan({ cls: "ytdlp-status-more", text: `+${more}` });
	}
}
