/**
 * Right-click on links (raw URLs, Markdown links, embeds, rendered external links) in Source,
 * Live Preview and Reading view: Download, Download to…, Download with options…, Download audio,
 * Download & replace link with embed, Make GIF / clip…, and (Windows) hosts block/unblock.
 */

import { MarkdownView, Menu, TFile, type Editor, type MenuItem } from "obsidian";
import type { NoteTarget } from "../core/jobs.ts";
import { AUDIO_PRESET_ID } from "../core/presets.ts";
import { findLinks, isHttpUrl, linkAt, matchesSite } from "../core/urls.ts";
import type YtDlpPlugin from "../main.ts";
import { favoriteDestination, favoriteLabel } from "./destinationPicker.ts";
import { OptionsModal } from "./optionsModal.ts";

export interface LinkContext {
	url: string;
	/** Exact link syntax in the note, when known (for "replace link"). */
	linkText?: string;
	notePath?: string;
	line?: number;
}

/** More items other modules add (hosts block/unblock). */
export type MenuExtension = (menu: Menu, ctx: LinkContext, plugin: YtDlpPlugin) => void;
export const MENU_EXTENSIONS: MenuExtension[] = [];

/** Menus already handled (url-menu and editor-menu can both fire for one right-click). */
const handled = new WeakSet<Menu>();

export function sitesList(plugin: YtDlpPlugin): string[] {
	return plugin.settings.videoSites
		.split(/[\n,]/)
		.map((s) => s.trim())
		.filter(Boolean);
}

export function wantsMenu(plugin: YtDlpPlugin, url: string): boolean {
	if (!isHttpUrl(url)) return false;
	return plugin.settings.contextMenuScope === "all" || matchesSite(url, sitesList(plugin));
}

function replaceTarget(ctx: LinkContext): NoteTarget | undefined {
	if (!ctx.notePath) return undefined;
	return { path: ctx.notePath, mode: "replace", line: ctx.line, linkText: ctx.linkText ?? ctx.url };
}

function submenu(item: MenuItem): Menu | null {
	const fn = (item as unknown as { setSubmenu?: () => Menu }).setSubmenu;
	return typeof fn === "function" ? fn.call(item) : null;
}

export function addLinkItems(menu: Menu, plugin: YtDlpPlugin, ctx: LinkContext): void {
	if (handled.has(menu)) return;
	handled.add(menu);
	const dl = plugin.downloads;
	menu.addSeparator();
	menu.addItem((i) =>
		i
			.setTitle("Download")
			.setIcon("download")
			.setSection("ytdlp")
			.onClick(() => void dl.startDownloads([{ url: ctx.url }])),
	);
	menu.addItem((i) => {
		i.setTitle("Download to…").setIcon("folder-down").setSection("ytdlp");
		const sub = submenu(i);
		const favs = plugin.settings.favorites.filter((f) => f.folder);
		if (sub) {
			for (const f of favs) sub.addItem((s) => s.setTitle(favoriteLabel(f)).setIcon("star").onClick(() => void dl.startDownloads([{ url: ctx.url, destination: favoriteDestination(f.folder) }])));
			if (favs.length) sub.addSeparator();
			sub.addItem((s) => s.setTitle("Choose folder…").setIcon("folder-search").onClick(() => void dl.startDownloads([{ url: ctx.url, destination: "ask" }])));
		} else {
			i.onClick(() => void dl.startDownloads([{ url: ctx.url, destination: "ask" }]));
		}
	});
	menu.addItem((i) =>
		i
			.setTitle("Download with options…")
			.setIcon("sliders-horizontal")
			.setSection("ytdlp")
			.onClick(() => new OptionsModal(plugin, { urls: [ctx.url], note: replaceTarget(ctx) }).open()),
	);
	menu.addItem((i) =>
		i
			.setTitle("Download audio")
			.setIcon("music")
			.setSection("ytdlp")
			.onClick(() => void dl.startDownloads([{ url: ctx.url, presetId: plugin.settings.presets.some((p) => p.id === AUDIO_PRESET_ID) ? AUDIO_PRESET_ID : plugin.settings.presets.find((p) => p.kind === "audio")?.id }])),
	);
	if (ctx.notePath) {
		menu.addItem((i) =>
			i
				.setTitle("Download & replace link with embed")
				.setIcon("replace")
				.setSection("ytdlp")
				.onClick(() => void dl.startDownloads([{ url: ctx.url, note: replaceTarget(ctx) }])),
		);
	}
	menu.addItem((i) =>
		i
			.setTitle("Make GIF / clip…")
			.setIcon("scissors")
			.setSection("ytdlp")
			.onClick(() => new OptionsModal(plugin, { urls: [ctx.url], presetId: plugin.settings.presets.find((p) => p.kind === "gif")?.id ?? "gif", note: replaceTarget(ctx) }).open()),
	);
	for (const ext of MENU_EXTENSIONS) ext(menu, ctx, plugin);
}

/** The link under the cursor (or the selection, if it is a URL). */
export function linkUnderCursor(editor: Editor): { url: string; linkText: string; line: number } | null {
	const sel = editor.getSelection().trim();
	if (sel && isHttpUrl(sel)) return { url: sel, linkText: sel, line: editor.getCursor("from").line };
	const cur = editor.getCursor();
	const text = editor.getLine(cur.line);
	const l = linkAt(text, cur.ch);
	if (!l) return null;
	return { url: l.url, linkText: text.slice(l.start, l.end), line: cur.line };
}

/** Find the full link syntax for a URL in a note (for reading-view "replace link"). */
async function linkTextInNote(plugin: YtDlpPlugin, notePath: string, url: string): Promise<{ linkText: string; line: number } | null> {
	const f = plugin.app.vault.getAbstractFileByPath(notePath);
	if (!(f instanceof TFile)) return null;
	const doc = await plugin.app.vault.cachedRead(f);
	const lines = doc.split("\n");
	for (let i = 0; i < lines.length; i++) {
		const hit = findLinks(lines[i]).find((l) => l.url === url);
		if (hit) return { linkText: lines[i].slice(hit.start, hit.end), line: i };
	}
	return null;
}

export function registerMenus(plugin: YtDlpPlugin): void {
	plugin.registerEvent(
		plugin.app.workspace.on("editor-menu", (menu, editor, info) => {
			const link = linkUnderCursor(editor);
			if (!link || !wantsMenu(plugin, link.url)) return;
			addLinkItems(menu, plugin, { url: link.url, linkText: link.linkText, line: link.line, notePath: info.file?.path });
		}),
	);
	plugin.registerEvent(
		plugin.app.workspace.on("url-menu", (menu, url) => {
			if (!wantsMenu(plugin, url)) return;
			const view = plugin.app.workspace.getActiveViewOfType(MarkdownView);
			const notePath = view?.file?.path;
			const ctx: LinkContext = { url, notePath };
			// Look up where the link is so "replace" can find it; done before the click is likely.
			if (notePath) {
				void linkTextInNote(plugin, notePath, url).then((hit) => {
					if (hit) {
						ctx.linkText = hit.linkText;
						ctx.line = hit.line;
					}
				});
			}
			addLinkItems(menu, plugin, ctx);
		}),
	);
}
