/**
 * After a download: insert an embed into the note (at the cursor, or in place of the link the
 * download came from), and optionally create a note for the download.
 */

import * as path from "node:path";
import { MarkdownView, Notice, normalizePath, TFile, TFolder } from "obsidian";
import { sanitizeFileName, sanitizeFolderPath, uniqueFileName } from "../core/filenames.ts";
import type { DownloadJob } from "../core/jobs.ts";
import { log } from "../core/log.ts";
import { renderOfflineBlock, splitOfflineFiles } from "../core/offlineBlock.ts";
import { appendBlock, insertAt, isoDate, linkSafeVars, renderTemplate, replaceNearest, type TemplateVars } from "../core/templates.ts";
import { formatDuration } from "../core/timecode.ts";
import type YtDlpPlugin from "../main.ts";

const EMBEDDABLE = /\.(mp4|m4v|webm|mkv|mov|ogv|mp3|m4a|wav|flac|ogg|opus|aac|gif|png|jpe?g|webp|avif|svg|pdf)$/i;

export class NoteIntegration {
	private plugin: YtDlpPlugin;

	constructor(plugin: YtDlpPlugin) {
		this.plugin = plugin;
	}

	/** The main (first) file of a job as a TFile, when it is in the vault. */
	private mainFile(job: DownloadJob): TFile | null {
		if (job.destination.kind === "external") return null;
		const main = job.files.find((f) => EMBEDDABLE.test(f)) ?? job.files[0];
		const f = main ? this.plugin.app.vault.getAbstractFileByPath(main) : null;
		return f instanceof TFile ? f : null;
	}

	/** Template variables for a job, with links generated for `sourcePath`. */
	vars(job: DownloadJob, sourcePath: string): TemplateVars {
		const fm = this.plugin.app.fileManager;
		const file = this.mainFile(job);
		let embed = "";
		let link = "";
		let filePath = job.files[0] ?? "";
		if (file) {
			const md = fm.generateMarkdownLink(file, sourcePath);
			link = md;
			embed = EMBEDDABLE.test(file.path) ? (md.startsWith("!") ? md : `!${md}`) : md;
			filePath = file.path;
		} else if (job.files[0]) {
			// Outside the vault: a file:// link (can't be embedded).
			const abs = this.plugin.downloads.absolutePath(job, job.files[0]);
			const url = `file:///${abs.replace(/\\/g, "/").replace(/^\/+/, "").split("/").map(encodeURIComponent).join("/").replace(/^([A-Za-z])%3A/, "$1:")}`;
			link = `[${path.basename(abs)}](${url})`;
			embed = link;
			filePath = abs;
		}
		return {
			embed,
			link,
			title: job.title ?? path.basename(filePath).replace(/\.[^.]+$/, ""),
			url: job.url,
			channel: job.channel ?? "",
			date: isoDate(),
			duration: formatDuration(job.duration),
			file: file ? file.path.replace(/\.md$/, "") : filePath,
			preset: this.plugin.downloads.engine.preset(job.presetId).name,
		};
	}

	/** Run after every finished download. */
	async afterDownload(job: DownloadJob): Promise<void> {
		if (job.note) await this.insertIntoNote(job);
		if (this.plugin.settings.createNotePerDownload) await this.createNote(job);
	}

	private async insertIntoNote(job: DownloadJob): Promise<void> {
		const target = job.note!;
		const note = this.plugin.app.vault.getAbstractFileByPath(target.path);
		if (!(note instanceof TFile)) {
			new Notice(`The note ${target.path} no longer exists, so the download wasn't inserted.`);
			return;
		}
		const v = linkSafeVars(this.vars(job, note.path));
		const s = this.plugin.settings;
		let text = renderTemplate(target.mode === "replace" ? s.replaceTemplate : s.insertTemplate, v);
		if (job.overrides.offline) {
			const { video, audio } = splitOfflineFiles(job.files);
			if (!video) {
				new Notice("The offline copy has no video file, so the note wasn't changed.");
				return;
			}
			text = renderOfflineBlock({ title: job.title ?? "", video, audio: audio ?? "", source: job.url });
		}
		const transform = (doc: string): string => {
			if (target.mode === "replace" && target.linkText) {
				const replaced = replaceNearest(doc, target.linkText, text, target.line ?? 0);
				if (replaced !== null) return replaced;
				new Notice("The link was edited in the meantime, so the embed was added at the end of the note.");
				return appendBlock(doc, text);
			}
			if (target.mode === "cursor" && target.line !== undefined) return insertAt(doc, target.line, target.ch ?? 0, text);
			return appendBlock(doc, text);
		};
		// Prefer the open editor (keeps undo history and the cursor); otherwise edit the file.
		const view = this.plugin.app.workspace
			.getLeavesOfType("markdown")
			.map((l) => l.view)
			.find((v): v is MarkdownView => v instanceof MarkdownView && v.file?.path === note.path);
		try {
			if (view && view.getMode() === "source") {
				const ed = view.editor;
				const before = ed.getValue();
				const after = transform(before);
				if (after !== before) applyMinimalChange(ed, before, after);
			} else {
				await this.plugin.app.vault.process(note, transform);
			}
			log.info(`Inserted into ${note.path}`, text);
		} catch (e) {
			log.error("Couldn't insert the download into the note", e);
			new Notice("Couldn't insert the download into the note. See the log.");
		}
	}

	async createNote(job: DownloadJob): Promise<TFile | null> {
		const s = this.plugin.settings;
		const vault = this.plugin.app.vault;
		const folder = sanitizeFolderPath(s.noteFolder);
		if (folder && !(vault.getAbstractFileByPath(folder) instanceof TFolder)) {
			await vault.createFolder(folder).catch(() => {});
		}
		const base = sanitizeFileName(job.title ?? "Download", "Download");
		const name = uniqueFileName(`${base}.md`, (n) => !!vault.getAbstractFileByPath(normalizePath(folder ? `${folder}/${n}` : n)));
		const notePath = normalizePath(folder ? `${folder}/${name}` : name);
		const v = this.vars(job, notePath);
		const body = renderTemplate(s.noteTemplate, { ...linkSafeVars(v), title_yaml: v.title, channel_yaml: v.channel });
		try {
			const f = await vault.create(notePath, body);
			log.info(`Created note ${notePath}`);
			return f;
		} catch (e) {
			log.error("Couldn't create the note for the download", e);
			return null;
		}
	}
}

/** Replace only the changed middle part, so the editor keeps scroll position and undo works. */
function applyMinimalChange(ed: MarkdownView["editor"], before: string, after: string): void {
	let start = 0;
	while (start < before.length && start < after.length && before[start] === after[start]) start++;
	let endB = before.length;
	let endA = after.length;
	while (endB > start && endA > start && before[endB - 1] === after[endA - 1]) {
		endB--;
		endA--;
	}
	ed.replaceRange(after.slice(start, endA), ed.offsetToPos(start), ed.offsetToPos(endB));
}
