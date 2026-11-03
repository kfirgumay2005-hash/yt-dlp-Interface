/** Commands that work on the note in the editor. */

import { MarkdownView, Notice, type Editor, type MarkdownFileInfo } from "obsidian";
import { findLinks, isHttpUrl, matchesSite } from "./core/urls.ts";
import type YtDlpPlugin from "./main.ts";
import { LinkChecklistModal } from "./ui/linkChecklistModal.ts";
import { linkUnderCursor, sitesList } from "./ui/menus.ts";
import { OptionsModal } from "./ui/optionsModal.ts";

function noteOf(ctx: MarkdownView | MarkdownFileInfo): string | undefined {
	return ctx.file?.path;
}

export function registerNoteCommands(plugin: YtDlpPlugin): void {
	plugin.addCommand({
		id: "download-link-under-cursor",
		name: "Download link under cursor",
		editorCheckCallback: (checking: boolean, editor: Editor) => {
			const link = linkUnderCursor(editor);
			if (checking) return !!link;
			if (!link) return false;
			void plugin.downloads.startDownloads([{ url: link.url }]);
			return true;
		},
	});

	plugin.addCommand({
		id: "download-link-under-cursor-options",
		name: "Download link under cursor with options…",
		editorCheckCallback: (checking: boolean, editor: Editor, ctx: MarkdownView | MarkdownFileInfo) => {
			const link = linkUnderCursor(editor);
			if (checking) return !!link;
			if (!link) return false;
			const notePath = noteOf(ctx);
			new OptionsModal(plugin, {
				urls: [link.url],
				note: notePath ? { path: notePath, mode: "replace", line: link.line, linkText: link.linkText } : undefined,
			}).open();
			return true;
		},
	});

	plugin.addCommand({
		id: "make-gif-under-cursor",
		name: "Make GIF from link under cursor",
		editorCheckCallback: (checking: boolean, editor: Editor, ctx: MarkdownView | MarkdownFileInfo) => {
			const link = linkUnderCursor(editor);
			if (checking) return !!link;
			if (!link) return false;
			const notePath = noteOf(ctx);
			new OptionsModal(plugin, {
				urls: [link.url],
				presetId: plugin.settings.presets.find((p) => p.kind === "gif")?.id,
				note: notePath ? { path: notePath, mode: "replace", line: link.line, linkText: link.linkText } : undefined,
			}).open();
			return true;
		},
	});

	plugin.addCommand({
		id: "download-all-links",
		name: "Download all links in this note…",
		editorCheckCallback: (checking: boolean, editor: Editor, ctx: MarkdownView | MarkdownFileInfo) => {
			const lines = editor.getValue().split("\n");
			const links = lines.flatMap((text, line) => findLinks(text).map((l) => ({ ...l, line }))).filter((l) => isHttpUrl(l.url));
			const unique = links.filter((l, i) => links.findIndex((x) => x.url === l.url) === i);
			if (checking) return unique.length > 0;
			if (unique.length === 0) {
				new Notice("This note has no links.");
				return false;
			}
			const sites = sitesList(plugin);
			new LinkChecklistModal(plugin, noteOf(ctx) ?? "", unique, (url) => matchesSite(url, sites)).open();
			return true;
		},
	});
}
