/**
 * Where the player appears:
 *  - Reading view: a YouTube link alone in its paragraph, or a ![caption](youtube-url) embed.
 *  - Live Preview: the same lines, as a widget (the raw text shows again when the cursor is on it).
 *  - ```yt-dlp-offline``` blocks: the offline copy, video + audio in sync.
 * Only when "Render YouTube links as players" is on (offline blocks always render).
 */

import { RangeSetBuilder, StateField, type EditorState, type Extension } from "@codemirror/state";
import { Decoration, EditorView, WidgetType, type DecorationSet } from "@codemirror/view";
import { MarkdownRenderChild, Notice, TFile, editorInfoField, editorLivePreviewField, requestUrl, type MarkdownPostProcessorContext } from "obsidian";
import { OFFLINE_BLOCK, parseOfflineBlock } from "../core/offlineBlock.ts";
import { findLinks, parseYouTube, youTubeWatchUrl } from "../core/urls.ts";
import type YtDlpPlugin from "../main.ts";
import { MediaPlayer, type PlayerOptions } from "./player.ts";
import { resolveStreams } from "./streams.ts";

const titleCache = new Map<string, string>();

async function videoTitle(url: string): Promise<string | null> {
	if (titleCache.has(url)) return titleCache.get(url)!;
	try {
		const r = await requestUrl({ url: `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url)}`, throw: false });
		const t = r.status === 200 ? (r.json as { title?: string }).title : undefined;
		if (t) titleCache.set(url, t);
		return t ?? null;
	} catch {
		return null;
	}
}

/** A line that is only a YouTube video link (bare, <angle>, [text](url) or ![caption](url)). */
export function playerLink(line: string): { url: string; caption: string } | null {
	const t = line.trim();
	if (!t) return null;
	const links = findLinks(t);
	if (links.length !== 1) return null;
	const l = links[0];
	if (l.start !== 0 || l.end !== t.length) return null;
	if (l.kind === "markdown") return null; // a named link stays a link
	if (!parseYouTube(l.url)?.videoId) return null;
	return { url: l.url, caption: l.text };
}

export interface PlayerContext {
	url: string;
	caption?: string;
	/** For "Save offline": the note and the exact text to replace. */
	notePath?: string;
	line?: number;
	lineText?: string;
}

/** Build a streaming player for a YouTube link. */
export function streamPlayer(plugin: YtDlpPlugin, container: HTMLElement, ctx: PlayerContext): MediaPlayer {
	const yt = parseYouTube(ctx.url)!;
	const watch = youTubeWatchUrl(yt.videoId!);
	const opts: PlayerOptions = {
		plugin,
		title: ctx.caption || "YouTube video",
		poster: `https://i.ytimg.com/vi/${yt.videoId}/hqdefault.jpg`,
		start: yt.start,
		end: yt.end,
		qualities: true,
		load: async (h) => {
			const s = await resolveStreams(plugin, watch, h);
			return { video: s.video, audio: s.audio, heights: s.heights, height: s.height };
		},
		fallback: { label: "Open on YouTube", run: () => window.open(ctx.url) },
		actions: [
			{ icon: "hard-drive-download", label: "Save offline", run: () => void saveOffline(plugin, ctx) },
			{ icon: "external-link", label: "YouTube", run: () => window.open(ctx.url) },
		],
		blocked: () => {
			const hosts = plugin.hosts;
			if (!hosts || !hosts.blockingHostsFor(watch).length) return null;
			return {
				message: "YouTube is blocked in your hosts file, so it can't play here.",
				actions: [
					{ label: "Unblock YouTube", run: () => void hosts.unblockYouTube().then(() => plugin.app.workspace.updateOptions()) },
					{ label: "Open hosts manager", run: () => void plugin.openPanel("hosts") },
				],
			};
		},
	};
	const player = new MediaPlayer(container, opts);
	if (!ctx.caption) {
		void videoTitle(watch).then((t) => {
			if (!t) return;
			const el = player.element.querySelector(".ytdlp-player-title");
			if (el) el.setText(t);
		});
	}
	return player;
}

/** Download separate video + audio and replace the link/embed with a yt-dlp-offline block. */
export async function saveOffline(plugin: YtDlpPlugin, ctx: PlayerContext): Promise<void> {
	const height = plugin.settings.offlineQuality;
	const note = ctx.notePath && ctx.lineText ? { path: ctx.notePath, mode: "replace" as const, line: ctx.line, linkText: ctx.lineText.trim() } : undefined;
	const jobs = await plugin.downloads.startDownloads([{ url: ctx.url, overrides: { offline: { height } }, note }]);
	if (jobs.length) new Notice("Saving an offline copy. The link is replaced by the offline player when it's done.", 5000);
}

// ---------------------------------------------------------------- Reading view

class PlayerChild extends MarkdownRenderChild {
	private make: (el: HTMLElement) => MediaPlayer;
	private player: MediaPlayer | null = null;

	constructor(el: HTMLElement, make: (el: HTMLElement) => MediaPlayer) {
		super(el);
		this.make = make;
	}

	override onload(): void {
		this.player = this.make(this.containerEl);
	}

	override onunload(): void {
		this.player?.destroy();
	}
}

function readingProcessor(plugin: YtDlpPlugin) {
	return (el: HTMLElement, ctx: MarkdownPostProcessorContext) => {
		if (!plugin.settings.renderPlayer) return;
		const section = ctx.getSectionInfo(el);
		const lines = section?.text.split("\n");
		const lineFor = (url: string) => {
			if (!section || !lines) return {};
			for (let i = section.lineStart; i <= section.lineEnd; i++) {
				if (lines[i]?.includes(url)) return { line: i, lineText: lines[i] };
			}
			return {};
		};
		// A paragraph that is just one YouTube link.
		for (const p of Array.from(el.querySelectorAll("p"))) {
			const a = p.querySelector("a.external-link");
			if (!a || p.childNodes.length !== 1 || p.firstChild !== a) continue;
			const href = a.getAttribute("href") ?? "";
			if (!parseYouTube(href)?.videoId || (a.textContent?.trim() && a.textContent.trim() !== href)) continue;
			const holder = createDiv({ cls: "ytdlp-player-holder" });
			p.replaceWith(holder);
			ctx.addChild(new PlayerChild(holder, (h) => streamPlayer(plugin, h, { url: href, notePath: ctx.sourcePath, ...lineFor(href) })));
		}
		// ![caption](youtube-url) embeds (Obsidian shows an iframe).
		for (const iframe of Array.from(el.querySelectorAll("iframe"))) {
			const src = iframe.getAttribute("src") ?? "";
			const yt = parseYouTube(src);
			if (!yt?.videoId) continue;
			const holder = createDiv({ cls: "ytdlp-player-holder" });
			const caption = iframe.getAttribute("alt") ?? iframe.closest(".external-embed")?.getAttribute("alt") ?? "";
			(iframe.closest(".external-embed") ?? iframe).replaceWith(holder);
			const url = youTubeWatchUrl(yt.videoId, yt.start);
			const info = lineFor(yt.videoId);
			ctx.addChild(new PlayerChild(holder, (h) => streamPlayer(plugin, h, { url, caption, notePath: ctx.sourcePath, ...info })));
		}
	};
}

// ---------------------------------------------------------------- Live Preview

class PlayerWidget extends WidgetType {
	private plugin: YtDlpPlugin;
	private ctx: PlayerContext;
	private player: MediaPlayer | null = null;

	constructor(plugin: YtDlpPlugin, ctx: PlayerContext) {
		super();
		this.plugin = plugin;
		this.ctx = ctx;
	}

	override eq(other: PlayerWidget): boolean {
		return other.ctx.url === this.ctx.url && other.ctx.line === this.ctx.line && other.ctx.caption === this.ctx.caption;
	}

	override toDOM(): HTMLElement {
		const holder = createDiv({ cls: "ytdlp-player-holder ytdlp-player-lp" });
		this.player = streamPlayer(this.plugin, holder, this.ctx);
		return holder;
	}

	override destroy(): void {
		this.player?.destroy();
		this.player = null;
	}

	override ignoreEvent(): boolean {
		return true;
	}
}

function buildDecorations(plugin: YtDlpPlugin, state: EditorState): DecorationSet {
	const b = new RangeSetBuilder<Decoration>();
	if (!plugin.settings.renderPlayer) return b.finish();
	// Live Preview only; Source mode keeps the plain text.
	if (!state.field(editorLivePreviewField, false)) return b.finish();
	const info = state.field(editorInfoField, false);
	const notePath = info?.file?.path;
	const sel = state.selection.main;
	let inCode = false;
	for (let n = 1; n <= state.doc.lines; n++) {
		const line = state.doc.line(n);
		if (/^\s*(```|~~~)/.test(line.text)) {
			inCode = !inCode;
			continue;
		}
		if (inCode) continue;
		const link = playerLink(line.text);
		if (!link) continue;
		// Show the raw text while the cursor is on the line, so it can be edited.
		if (sel.from <= line.to && sel.to >= line.from) continue;
		b.add(
			line.from,
			line.to,
			Decoration.replace({ widget: new PlayerWidget(plugin, { url: link.url, caption: link.caption, notePath, line: n - 1, lineText: line.text }), block: true }),
		);
	}
	return b.finish();
}

export function livePreviewExtension(plugin: YtDlpPlugin): Extension {
	const field = StateField.define<DecorationSet>({
		create: (state) => buildDecorations(plugin, state),
		update: (deco, tr) => (tr.docChanged || tr.selection || tr.reconfigured ? buildDecorations(plugin, tr.state) : deco),
		provide: (f) => EditorView.decorations.from(f),
	});
	return [field];
}

// ---------------------------------------------------------------- yt-dlp-offline blocks

function offlineProcessor(plugin: YtDlpPlugin) {
	return (src: string, el: HTMLElement, ctx: MarkdownPostProcessorContext) => {
		const b = parseOfflineBlock(src);
		const vault = plugin.app.vault;
		const resolve = (p: string) => {
			if (!p) return null;
			const direct = vault.getAbstractFileByPath(p);
			if (direct instanceof TFile) return direct;
			const linked = plugin.app.metadataCache.getFirstLinkpathDest(p, ctx.sourcePath);
			return linked instanceof TFile ? linked : null;
		};
		const video = resolve(b.video);
		const audio = resolve(b.audio);
		const holder = el.createDiv({ cls: "ytdlp-player-holder ytdlp-offline" });
		if (!video) {
			const msg = holder.createDiv({ cls: "ytdlp-banner is-warning" });
			msg.setText(`Offline copy not found: ${b.video || "(no video file)"}.`);
			if (b.source) {
				const a = msg.createEl("a", { text: " Open the source", href: b.source });
				a.addClass("external-link");
			}
			return;
		}
		const yt = b.source ? parseYouTube(b.source) : null;
		ctx.addChild(
			new PlayerChild(holder, (h) =>
				new MediaPlayer(h, {
					plugin,
					title: b.title || video.basename.replace(/\.video$/, ""),
					poster: yt?.videoId ? `https://i.ytimg.com/vi/${yt.videoId}/hqdefault.jpg` : undefined,
					start: b.start,
					end: b.end,
					load: async () => ({ video: vault.getResourcePath(video), audio: audio ? vault.getResourcePath(audio) : undefined }),
					actions: b.source ? [{ icon: "external-link", label: "Source", run: () => window.open(b.source) }] : [],
				}),
			),
		);
		holder.createDiv({ cls: "ytdlp-muted ytdlp-offline-label", text: "Offline copy" });
	};
}

export function registerPlayer(plugin: YtDlpPlugin): void {
	plugin.registerMarkdownPostProcessor(readingProcessor(plugin));
	plugin.registerEditorExtension(livePreviewExtension(plugin));
	plugin.registerMarkdownCodeBlockProcessor(OFFLINE_BLOCK, offlineProcessor(plugin));
}
