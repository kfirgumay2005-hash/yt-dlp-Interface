/**
 * Series mode for the Download tab: series name, season and starting episode. Every pasted line
 * becomes the next episode ("Name S01E00001.ext", optionally followed by " - <title>"), saved in
 * <series folder>/<Name>/. A playlist link expands to all its items (or a range of them).
 */

import * as path from "node:path";
import { Notice } from "obsidian";
import { sanitizeFileName, sanitizeFolderPath } from "../../core/filenames.ts";
import type { Destination } from "../../core/jobs.ts";
import { parseItemRange } from "../../core/range.ts";
import { isYouTube, parseYouTube } from "../../core/urls.ts";
import type { DownloadRequest } from "../../download/service.ts";
import type YtDlpPlugin from "../../main.ts";
import { choose } from "../choiceModal.ts";
import { FORM_SECTIONS, setRequestBuilder, type PanelForm } from "./downloadTab.ts";

/** Pure: episode numbering for a list of URLs (exported for tests). */
export function numberEpisodes(urls: string[], start: number): Array<{ url: string; episode: number }> {
	return urls.map((url, i) => ({ url, episode: start + i }));
}

/** Folder for a series: <base>/<Name>. */
export function seriesDestination(base: Destination | "default" | "ask", seriesFolder: string, name: string): Destination {
	const safe = sanitizeFileName(name || "Series", "Series");
	if (base !== "default" && base !== "ask") {
		if (base.kind === "external") return { kind: "external", path: path.join(base.path, safe) };
		if (base.kind === "vault") return { kind: "vault", folder: [sanitizeFolderPath(base.folder), safe].filter(Boolean).join("/") };
	}
	return { kind: "vault", folder: [sanitizeFolderPath(seriesFolder), safe].filter(Boolean).join("/") };
}

function looksLikePlaylist(url: string): boolean {
	const yt = parseYouTube(url);
	if (yt) return !yt.videoId && (yt.kind === "playlist" || yt.kind === "channel");
	return /[?&]list=|\/playlist|\/sets\/|\/album\//i.test(url);
}

/** Expand playlist links into their items (asking for a range), keeping the order of the lines. */
async function expand(plugin: YtDlpPlugin, urls: string[]): Promise<Array<{ url: string; title?: string; thumbnail?: string; duration?: number }> | null> {
	const out: Array<{ url: string; title?: string; thumbnail?: string; duration?: number }> = [];
	for (const url of urls) {
		if (!looksLikePlaylist(url) && !(isYouTube(url) && parseYouTube(url)?.playlistId && !parseYouTube(url)?.videoId)) {
			out.push({ url });
			continue;
		}
		new Notice("Reading the playlist…", 2000);
		let info;
		try {
			info = await plugin.downloads.engine.fetchInfo(url, { playlist: true });
		} catch (e) {
			new Notice(`Couldn't read the playlist: ${(e as Error).message}`);
			return null;
		}
		if (info.type !== "playlist" || info.entries.length === 0) {
			out.push({ url, title: info.title });
			continue;
		}
		const n = info.entries.length;
		const r = await choose(plugin.app, {
			title: "Playlist as episodes",
			message: `“${info.title ?? "Playlist"}” has ${n} item${n === 1 ? "" : "s"}. They become episodes in playlist order. Which items?`,
			input: { label: "Items (empty = all)", placeholder: `1-${n}` },
			choices: [
				{ id: "cancel", label: "Cancel" },
				{ id: "ok", label: "Add episodes", cta: true },
			],
		});
		if (r.choice !== "ok") return null;
		let items: number[];
		try {
			items = parseItemRange(r.input, n);
		} catch (e) {
			new Notice((e as Error).message);
			return null;
		}
		for (const i of items) {
			const e = info.entries[i - 1];
			out.push({ url: e.url, title: e.title, thumbnail: e.thumbnail, duration: e.duration });
		}
	}
	return out;
}

export function registerSeriesMode(): void {
	FORM_SECTIONS.push(({ plugin, form, el }) => {
		if (form.mode !== "series") return;
		const box = el.createDiv({ cls: "ytdlp-series-fields" });
		box.dataset.ytdlpSeriesFields = "true";
		const grid = box.createDiv({ cls: "ytdlp-form-grid" });
		const field = (label: string, cls = "") => {
			const f = grid.createDiv({ cls: `ytdlp-field ${cls}` });
			f.createEl("label", { text: label });
			return f;
		};
		const name = field("Series name", "ytdlp-field-preset").createEl("input", { type: "text", attr: { placeholder: "My series" } });
		name.value = form.seriesName;
		name.addEventListener("input", () => (form.seriesName = name.value));
		const num = (label: string, key: "seriesSeason" | "seriesStart", min: number) => {
			const i = field(label).createEl("input", { type: "number", attr: { min: String(min) } });
			i.value = String(form[key]);
			i.addEventListener("input", () => {
				const n = Math.floor(Number(i.value));
				if (Number.isFinite(n) && n >= min) form[key] = n;
				preview();
			});
		};
		num("Season", "seriesSeason", 0);
		num("First episode", "seriesStart", 0);
		const prev = box.createDiv({ cls: "ytdlp-muted" });
		const preview = () => {
			const pad = (n: number, w: number) => String(n).padStart(w, "0");
			const s = plugin.settings;
			prev.setText(
				`Files: ${sanitizeFileName(form.seriesName || "Name")} S${pad(form.seriesSeason, 2)}E${pad(form.seriesStart, s.episodePadding)}${s.seriesIncludeTitle ? " - <title>" : ""}.ext, in ${[s.seriesFolder, sanitizeFileName(form.seriesName || "Name")].filter(Boolean).join("/")}/ — one episode per line, in order. Playlists expand to all their items.`,
			);
		};
		name.addEventListener("input", preview);
		preview();
	});

	setRequestBuilder(async (plugin, form: PanelForm, urls, base) => {
		if (form.mode !== "series") return urls.map((url) => ({ ...base, url }));
		if (!form.seriesName.trim()) return "Give the series a name first.";
		return seriesRequests(plugin, form, urls, base);
	});
}

/** Build series requests (with playlist expansion). Returns null when cancelled. */
export async function seriesRequests(plugin: YtDlpPlugin, form: PanelForm, urls: string[], base: Omit<DownloadRequest, "url">): Promise<DownloadRequest[] | null> {
	const items = await expand(plugin, urls);
	if (!items) return null;
	const s = plugin.settings;
	const dest = seriesDestination(base.destination ?? "default", s.seriesFolder, form.seriesName);
	return numberEpisodes(
		items.map((i) => i.url),
		form.seriesStart,
	).map(({ url, episode }, idx) => ({
		...base,
		url,
		destination: dest,
		title: items[idx].title,
		thumbnail: items[idx].thumbnail,
		duration: items[idx].duration,
		series: { name: form.seriesName.trim(), season: form.seriesSeason, episode, padding: s.episodePadding, includeTitle: s.seriesIncludeTitle },
	}));
}
