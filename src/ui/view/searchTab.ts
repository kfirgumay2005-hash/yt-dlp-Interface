/**
 * Search tab: YouTube search through yt-dlp. Results show thumbnail, title, channel and duration,
 * with Download, Download with options…, Insert link into note and Open on YouTube; "Load more";
 * results can be dragged into a note (drops a Markdown link).
 */

import { MarkdownView, Notice, setIcon } from "obsidian";
import { escapeLinkText } from "../../core/templates.ts";
import { formatDuration } from "../../core/timecode.ts";
import { SEARCH_ORDERS, searchYouTube, type SearchOrder, type SearchResult } from "../../download/search.ts";
import type YtDlpPlugin from "../../main.ts";
import { OptionsModal } from "../optionsModal.ts";
import type { PanelTab } from "./view.ts";

/** Search state kept on the plugin so it survives switching tabs. */
interface SearchState {
	query: string;
	order: SearchOrder;
	results: SearchResult[];
	error: string;
	exhausted: boolean;
}

const states = new WeakMap<YtDlpPlugin, SearchState>();

export class SearchTab implements PanelTab {
	readonly id = "search" as const;
	readonly title = "Search";
	readonly icon = "search";
	private plugin: YtDlpPlugin;
	private listEl: HTMLElement | null = null;
	private moreEl: HTMLElement | null = null;
	private ac: AbortController | null = null;
	private busy = false;

	constructor(plugin: YtDlpPlugin) {
		this.plugin = plugin;
		if (!states.has(plugin)) states.set(plugin, { query: "", order: "relevance", results: [], error: "", exhausted: false });
	}

	private get st(): SearchState {
		return states.get(this.plugin)!;
	}

	render(el: HTMLElement): void {
		const form = el.createEl("form", { cls: "ytdlp-search-form" });
		const input = form.createEl("input", { type: "search", cls: "ytdlp-search-input", attr: { placeholder: "Search YouTube…", "aria-label": "Search YouTube" } });
		input.value = this.st.query;
		const order = form.createEl("select", { cls: "dropdown", attr: { "aria-label": "Order" } });
		for (const [v, label] of SEARCH_ORDERS) order.createEl("option", { value: v, text: label });
		order.value = this.st.order;
		const go = form.createEl("button", { cls: "mod-cta", attr: { type: "submit", "aria-label": "Search" } });
		setIcon(go, "search");
		form.addEventListener("submit", (e) => {
			e.preventDefault();
			this.st.query = input.value.trim();
			this.st.order = order.value as SearchOrder;
			void this.search(true);
		});
		this.listEl = el.createDiv({ cls: "ytdlp-card-list ytdlp-search-results" });
		this.moreEl = el.createDiv({ cls: "ytdlp-search-more" });
		this.paint();
		window.setTimeout(() => input.focus(), 50);
	}

	destroy(): void {
		this.ac?.abort();
		this.listEl = this.moreEl = null;
	}

	private async search(fresh: boolean): Promise<void> {
		const st = this.st;
		if (!st.query) return;
		if (!this.plugin.tools.get("yt-dlp").found) {
			const ok = await this.plugin.ensureTools(["yt-dlp"], "Search needs yt-dlp.");
			if (!ok) return;
		}
		this.ac?.abort();
		this.ac = new AbortController();
		if (fresh) {
			st.results = [];
			st.exhausted = false;
		}
		st.error = "";
		this.busy = true;
		this.paint();
		const n = this.plugin.settings.searchResults;
		try {
			const got = await searchYouTube(this.plugin, st.query, st.order, st.results.length + 1, n, this.ac.signal);
			const seen = new Set(st.results.map((r) => r.url));
			const added = got.filter((r) => !seen.has(r.url));
			st.results.push(...added);
			if (got.length < n || added.length === 0) st.exhausted = true;
		} catch (e) {
			st.error = (e as Error).message;
		} finally {
			this.busy = false;
			this.paint();
		}
	}

	private paint(): void {
		const list = this.listEl;
		const more = this.moreEl;
		if (!list || !more) return;
		list.empty();
		more.empty();
		const st = this.st;
		if (st.error) list.createDiv({ cls: "ytdlp-job-error", text: `Search failed: ${st.error}` });
		if (!st.results.length && !this.busy && !st.error) {
			list.createDiv({ cls: "ytdlp-empty", text: st.query ? "No results." : "Search YouTube and download, embed or link the results. Drag a result into a note to insert a link." });
		}
		for (const r of st.results) this.card(list, r);
		if (this.busy) {
			const l = more.createDiv({ cls: "ytdlp-muted ytdlp-loading" });
			setIcon(l.createSpan({ cls: "ytdlp-spin" }), "loader");
			l.appendText(" Searching…");
		} else if (st.results.length && !st.exhausted) {
			const b = more.createEl("button", { text: "Load more" });
			b.addEventListener("click", () => void this.search(false));
		}
	}

	private card(list: HTMLElement, r: SearchResult): void {
		const card = list.createDiv({ cls: "ytdlp-card ytdlp-search-card", attr: { draggable: "true" } });
		const md = `[${escapeLinkText(r.title ?? r.url)}](${r.url})`;
		card.addEventListener("dragstart", (e) => {
			e.dataTransfer?.setData("text/plain", md);
			e.dataTransfer?.setData("text/uri-list", r.url);
		});
		const thumb = card.createDiv({ cls: "ytdlp-job-thumb ytdlp-search-thumb" });
		if (r.thumbnail) thumb.createEl("img", { attr: { src: r.thumbnail, alt: "", loading: "lazy", referrerpolicy: "no-referrer", draggable: "false" } });
		else setIcon(thumb, "film");
		if (r.duration) thumb.createSpan({ cls: "ytdlp-job-duration", text: formatDuration(r.duration) });
		const main = card.createDiv({ cls: "ytdlp-job-main" });
		main.createDiv({ cls: "ytdlp-search-title", text: r.title ?? r.url, attr: { title: r.title ?? r.url } });
		if (r.channel) main.createDiv({ cls: "ytdlp-muted", text: r.channel });
		const actions = main.createDiv({ cls: "ytdlp-search-actions" });
		const btn = (icon: string, label: string, fn: () => void, cta = false) => {
			const b = actions.createEl("button", { cls: `ytdlp-small-btn${cta ? " mod-cta" : ""}`, attr: { "aria-label": label, type: "button" } });
			setIcon(b.createSpan({ cls: "ytdlp-btn-icon" }), icon);
			b.createSpan({ text: label });
			b.addEventListener("click", fn);
		};
		btn("download", "Download", () => void this.plugin.downloads.startDownloads([{ url: r.url, title: r.title, thumbnail: r.thumbnail, duration: r.duration, channel: r.channel }]), true);
		btn("sliders-horizontal", "Options…", () => new OptionsModal(this.plugin, { urls: [r.url], title: r.title }).open());
		btn("link", "Insert link", () => this.insertLink(md));
		btn("hard-drive-download", "Save offline", () => void this.saveOffline(r));
		btn("external-link", "Open", () => window.open(r.url));
	}

	/** Separate video + audio files, inserted as a yt-dlp-offline block at the cursor (if a note is open). */
	private async saveOffline(r: SearchResult): Promise<void> {
		const ed = this.plugin.app.workspace.activeEditor;
		const cur = ed?.editor?.getCursor();
		const note = ed?.file ? { path: ed.file.path, mode: cur ? ("cursor" as const) : ("append" as const), line: cur?.line, ch: cur?.ch } : undefined;
		await this.plugin.downloads.startDownloads([
			{ url: r.url, title: r.title, thumbnail: r.thumbnail, duration: r.duration, channel: r.channel, overrides: { offline: { height: this.plugin.settings.offlineQuality } }, note },
		]);
	}

	private insertLink(md: string): void {
		const ed = this.plugin.app.workspace.activeEditor?.editor ?? this.plugin.app.workspace.getActiveViewOfType(MarkdownView)?.editor;
		if (!ed) {
			new Notice("Open a note first.");
			return;
		}
		ed.replaceSelection(md);
		new Notice("Link inserted.");
	}
}
