/** Log tab: timestamped diagnostics and each job's exact arguments. Session-only, capped. */

import { Notice, setIcon } from "obsidian";
import { formatLogEntry, log, type LogEntry, type LogLevel } from "../../core/log.ts";
import type YtDlpPlugin from "../../main.ts";
import type { PanelTab } from "./view.ts";
import { asyncHandler } from "../../core/async.ts";

export class LogTab implements PanelTab {
	readonly id = "log" as const;
	readonly title = "Log";
	readonly icon = "scroll-text";
	private plugin: YtDlpPlugin;
	private listEl: HTMLElement | null = null;
	private unsub: (() => void) | null = null;
	private filter: LogLevel | "all" = "all";
	private follow = true;

	constructor(plugin: YtDlpPlugin) {
		this.plugin = plugin;
	}

	render(el: HTMLElement): void {
		const head = el.createDiv({ cls: "ytdlp-log-head" });
		const sel = head.createEl("select", { cls: "dropdown" });
		for (const [v, l] of [
			["all", "All"],
			["info", "Info and above"],
			["warn", "Warnings and errors"],
			["error", "Errors"],
		] as const)
			sel.createEl("option", { value: v, text: l });
		sel.value = this.filter;
		sel.addEventListener("change", () => {
			this.filter = sel.value as LogLevel | "all";
			this.paint();
		});
		head.createDiv({ cls: "ytdlp-spacer" });
		const dbg = head.createEl("label", { cls: "ytdlp-check" });
		const cb = dbg.createEl("input", { type: "checkbox" });
		cb.checked = this.plugin.settings.debugLogging;
		cb.addEventListener("change", asyncHandler(async () => {
			this.plugin.settings.debugLogging = cb.checked;
			log.debugEnabled = cb.checked;
			await this.plugin.saveSettings();
		}));
		dbg.appendText("Debug");
		const btn = (icon: string, label: string, fn: () => void) => {
			const b = head.createEl("button", { cls: "clickable-icon", attr: { "aria-label": label, type: "button" } });
			setIcon(b, icon);
			b.addEventListener("click", fn);
		};
		btn("copy", "Copy log", asyncHandler(async () => {
			await navigator.clipboard.writeText(this.visible().map(formatLogEntry).join("\n"));
			new Notice("Log copied.");
		}));
		btn("trash-2", "Clear log", () => log.clear());
		this.listEl = el.createDiv({ cls: "ytdlp-log-list" });
		this.listEl.addEventListener("scroll", () => {
			const l = this.listEl!;
			this.follow = l.scrollTop + l.clientHeight >= l.scrollHeight - 20;
		});
		this.paint();
		this.unsub = log.subscribe((e) => {
			if (!e) this.paint();
			else if (this.matches(e)) this.append(e);
		});
	}

	destroy(): void {
		this.unsub?.();
		this.unsub = null;
		this.listEl = null;
	}

	private matches(e: LogEntry): boolean {
		const order: LogLevel[] = ["debug", "info", "warn", "error"];
		return this.filter === "all" || order.indexOf(e.level) >= order.indexOf(this.filter);
	}

	private visible(): LogEntry[] {
		return log.getEntries().filter((e) => this.matches(e));
	}

	private paint(): void {
		const l = this.listEl;
		if (!l) return;
		l.empty();
		const entries = this.visible();
		if (entries.length === 0) l.createDiv({ cls: "ytdlp-empty", text: "Nothing logged yet." });
		for (const e of entries.slice(-500)) this.append(e, false);
		l.scrollTop = l.scrollHeight;
	}

	private append(e: LogEntry, scroll = true): void {
		const l = this.listEl;
		if (!l) return;
		l.querySelector(".ytdlp-empty")?.remove();
		const row = l.createDiv({ cls: `ytdlp-log-entry is-${e.level}` });
		const d = new Date(e.time);
		const pad = (n: number) => String(n).padStart(2, "0");
		row.createSpan({ cls: "ytdlp-log-time", text: `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}` });
		row.createSpan({ cls: "ytdlp-log-msg", text: e.message });
		if (e.detail) {
			const det = row.createEl("details");
			det.createEl("summary", { text: "Details" });
			det.createEl("pre", { text: e.detail });
		}
		while (l.childElementCount > 600) l.firstElementChild?.remove();
		if (scroll && this.follow) l.scrollTop = l.scrollHeight;
	}
}
