/**
 * Command "Fill in video titles in this note": bare YouTube links and links with empty or
 * placeholder text become [Real title](url). Titles come from YouTube's oEmbed endpoint
 * (fast, no tools needed), with yt-dlp as the fallback.
 */

import { Notice, requestUrl, type Editor } from "obsidian";
import { applyTitles, findTitleTargets } from "./core/fillTitles.ts";
import { log } from "./core/log.ts";
import { run, utf8Env } from "./process/run.ts";
import type YtDlpPlugin from "./main.ts";

async function oembedTitle(url: string): Promise<string | null> {
	try {
		const r = await requestUrl({ url: `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url)}`, throw: false });
		if (r.status !== 200) return null;
		const t = (r.json as { title?: unknown })?.title;
		return typeof t === "string" && t.trim() ? t.trim() : null;
	} catch {
		return null;
	}
}

async function ytdlpTitle(plugin: YtDlpPlugin, url: string): Promise<string | null> {
	const cmd = plugin.tools.command("yt-dlp");
	if (!cmd) return null;
	const r = await run(cmd.exe, [...cmd.prefixArgs, "--skip-download", "--no-playlist", "--no-warnings", "--print", "%(title)s", "--", url], { env: utf8Env(), timeoutMs: 60_000 });
	const t = r.stdout.trim().split(/\r?\n/)[0];
	return r.code === 0 && t ? t : null;
}

export async function fillTitles(plugin: YtDlpPlugin, editor: Editor): Promise<void> {
	const doc = editor.getValue();
	const targets = findTitleTargets(doc);
	if (targets.length === 0) {
		new Notice("No YouTube links without a title in this note.");
		return;
	}
	const urls = [...new Set(targets.map((t) => t.url))];
	const notice = new Notice(`Looking up ${urls.length} title${urls.length === 1 ? "" : "s"}…`, 0);
	const titles = new Map<string, string>();
	let next = 0;
	const worker = async () => {
		while (next < urls.length) {
			const url = urls[next++];
			const t = (await oembedTitle(url)) ?? (await ytdlpTitle(plugin, url));
			if (t) titles.set(url, t);
			else log.warn(`No title found for ${url}`);
		}
	};
	await Promise.all(Array.from({ length: Math.min(4, urls.length) }, worker));
	notice.hide();
	// The note may have changed while we waited: recompute on the current text.
	const current = editor.getValue();
	const now = findTitleTargets(current).filter((t) => titles.has(t.url));
	if (now.length === 0) {
		new Notice("Couldn't find the titles (offline, or the videos are private).");
		return;
	}
	// Replace each link in place, last first, so offsets stay valid and undo works per change.
	for (const t of [...now].sort((a, b) => b.start - a.start)) {
		const one = applyTitles(current.slice(t.start, t.end), [{ start: 0, end: t.end - t.start, url: t.url }], titles).doc;
		editor.replaceRange(one, editor.offsetToPos(t.start), editor.offsetToPos(t.end));
	}
	const changed = now.length;
	const missed = targets.length - changed;
	new Notice(`Filled in ${changed} title${changed === 1 ? "" : "s"}${missed > 0 ? `; ${missed} couldn't be found` : ""}.`);
}

export function registerFillTitles(plugin: YtDlpPlugin): void {
	plugin.addCommand({
		id: "fill-video-titles",
		name: "Fill in video titles in this note",
		editorCallback: (editor) => void fillTitles(plugin, editor),
	});
}
