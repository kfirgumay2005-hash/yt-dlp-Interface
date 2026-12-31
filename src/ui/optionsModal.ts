/**
 * "Download with options…": a dialog pre-filled with the defaults where only what differs is
 * changed — preset, quality, container, subtitles, file name, destination, clip range — plus
 * whether to insert into / replace the link in the note. Enter confirms.
 */

import { Modal, Notice, Setting } from "obsidian";
import type { Destination, NoteTarget } from "../core/jobs.ts";
import { canCut, CONTAINERS, HEIGHTS, needsRange, type Container } from "../core/presets.ts";
import { formatDuration, formatTime, parseRange, parseTime, timesFromUrl } from "../core/timecode.ts";
import type { MediaInfo } from "../download/engine.ts";
import type { DownloadRequest } from "../download/service.ts";
import type YtDlpPlugin from "../main.ts";
import { destinationLabel, favoriteDestination, favoriteLabel, pickDestination } from "./destinationPicker.ts";

export interface OptionsContext {
	urls: string[];
	presetId?: string;
	/** Where the link came from (enables "insert into note" / "replace link"). */
	note?: NoteTarget;
	/** Start with "replace the link with the embed" on. */
	replaceLink?: boolean;
	title?: string;
}

export class OptionsModal extends Modal {
	private plugin: YtDlpPlugin;
	private ctx: OptionsContext;
	private presetId: string;
	private maxHeight = 0;
	private container: Container | "" = "";
	private subtitles: boolean;
	private fileName = "";
	private destination: Destination | "default" = "default";
	private clipStart = "";
	private clipEnd = "";
	/** The user typed the times (otherwise they follow the link's t= for clips and GIFs only). */
	private clipTouched = false;
	private gifFps = 15;
	private gifWidth = 480;
	private gifKeep = false;
	private insert: boolean;
	private replace: boolean;
	private infoEl: HTMLElement | null = null;
	private info: MediaInfo | null = null;
	private infoError = "";
	private ac = new AbortController();

	constructor(plugin: YtDlpPlugin, ctx: OptionsContext) {
		super(plugin.app);
		this.plugin = plugin;
		this.ctx = ctx;
		this.presetId = ctx.presetId ?? plugin.settings.defaultPresetId;
		this.subtitles = plugin.settings.subtitlesEnabled;
		this.replace = !!ctx.replaceLink && ctx.note?.mode === "replace";
		this.insert = !!ctx.note && !this.replace && plugin.settings.insertIntoNote;
	}

	/** Use the link's t= / end= for clips and GIFs; other presets start with the whole file. */
	private fillClipTimes(needed: boolean): void {
		if (this.clipTouched) return;
		const t = timesFromUrl(this.ctx.urls[0] ?? "");
		const show = (n: number | null) => (needed && n !== null ? formatTime(n).replace(/^00:/, "") : "");
		this.clipStart = show(t.start);
		this.clipEnd = show(t.end);
	}

	override onOpen(): void {
		this.modalEl.addClass("ytdlp-options-modal");
		this.titleEl.setText(this.ctx.urls.length > 1 ? `Download ${this.ctx.urls.length} links` : "Download with options");
		this.scope.register([], "Enter", (e) => {
			if ((e.target as HTMLElement | null)?.tagName === "TEXTAREA") return true;
			void this.confirm();
			return false;
		});
		this.render();
		void this.loadInfo();
	}

	override onClose(): void {
		this.ac.abort();
		this.contentEl.empty();
	}

	private async loadInfo(): Promise<void> {
		if (this.ctx.urls.length !== 1 || !this.plugin.tools.get("yt-dlp").found) return;
		try {
			const info = await this.plugin.downloads.engine.fetchInfo(this.ctx.urls[0], { signal: this.ac.signal });
			this.info = info;
			this.ctx.title = info.title;
			this.paintInfo();
			const input = this.contentEl.querySelector<HTMLInputElement>(".ytdlp-options-filename input");
			if (input && info.title) input.placeholder = info.title;
		} catch (e) {
			if (this.ac.signal.aborted) return;
			this.infoError = `Couldn't read the link: ${(e as Error).message}`;
			this.paintInfo();
		}
	}

	private paintInfo(): void {
		const el = this.infoEl;
		if (!el) return;
		el.empty();
		const urls = this.ctx.urls;
		if (urls.length > 1) {
			const shown = urls.slice(0, 5);
			for (const u of shown) el.createDiv({ cls: "ytdlp-options-url", text: u });
			if (urls.length > shown.length) el.createDiv({ cls: "ytdlp-muted", text: `… and ${urls.length - shown.length} more` });
			return;
		}
		const info = this.info;
		if (!info) {
			el.setText(this.infoError || this.ctx.title || "Reading the link…");
			return;
		}
		if (info.thumbnail) el.createEl("img", { cls: "ytdlp-options-thumb", attr: { src: info.thumbnail, alt: "", referrerpolicy: "no-referrer" } });
		const t = el.createDiv({ cls: "ytdlp-options-info-text" });
		t.createDiv({ cls: "ytdlp-options-title", text: info.title ?? urls[0] });
		const meta = [
			info.channel,
			info.duration ? formatDuration(info.duration) : "",
			info.heights[0] ? `up to ${info.heights[0]}p` : "",
			info.type === "playlist" ? `playlist, ${info.playlistCount ?? "?"} items` : "",
		].filter(Boolean);
		t.createDiv({ cls: "ytdlp-muted", text: meta.join(" · ") });
	}

	private render(): void {
		const c = this.contentEl;
		c.empty();
		const s = this.plugin.settings;
		const preset = this.plugin.downloads.engine.preset(this.presetId);
		this.infoEl = c.createDiv({ cls: "ytdlp-options-info" });
		this.paintInfo();

		new Setting(c).setName("Preset").addDropdown((d) => {
			for (const p of s.presets) d.addOption(p.id, p.name);
			d.setValue(this.presetId).onChange((v) => {
				this.presetId = v;
				this.render();
			});
		});
		const isVideo = preset.kind === "video" || preset.kind === "clip";
		if (isVideo || preset.kind === "gif") {
			new Setting(c).setName("Quality").addDropdown((d) => {
				d.addOption("0", preset.maxHeight ? `Preset (${preset.maxHeight}p)` : "Preset's choice");
				const best = this.info?.heights[0];
				for (const h of HEIGHTS) if (!best || h <= best || h === HEIGHTS[HEIGHTS.length - 1]) d.addOption(String(h), `Up to ${h}p`);
				d.setValue(String(this.maxHeight)).onChange((v) => (this.maxHeight = Number(v)));
			});
		}
		if (isVideo) {
			new Setting(c).setName("Container").addDropdown((d) => {
				d.addOption("", preset.container ? `Preset (${preset.container.toUpperCase()})` : "Preset's choice");
				for (const x of CONTAINERS) d.addOption(x, x.toUpperCase());
				d.setValue(this.container).onChange((v) => (this.container = v as Container | ""));
			});
			new Setting(c).setName("Subtitles").addToggle((t) => t.setValue(this.subtitles).onChange((v) => (this.subtitles = v)));
		}
		if (canCut(preset.kind)) {
			this.fillClipTimes(needsRange(preset.kind));
			this.renderClip(c, preset.kind === "gif", !needsRange(preset.kind));
		}
		if (this.ctx.urls.length === 1 && preset.kind !== "subtitles" && preset.kind !== "thumbnail") {
			const fn = new Setting(c).setName("File name").setDesc("Without extension. Empty = the video's title (or your file name template).");
			fn.settingEl.addClass("ytdlp-options-filename");
			fn.addText((t) => t.setPlaceholder(this.ctx.title ?? "").setValue(this.fileName).onChange((v) => (this.fileName = v)));
		}
		new Setting(c).setName("Save to").addDropdown((d) => {
			d.addOption("default", "Default");
			s.favorites.forEach((f, i) => {
				if (f.folder) d.addOption(`fav:${i}`, `★ ${favoriteLabel(f)}`);
			});
			d.addOption("choose", "Choose folder…");
			if (typeof this.destination === "object") d.addOption("picked", destinationLabel(this.destination));
			d.setValue(typeof this.destination === "object" ? "picked" : "default");
			d.onChange(async (v) => {
				if (v === "choose") {
					const picked = await pickDestination(this.plugin, this.ctx.note?.path ?? "");
					this.destination = picked ?? "default";
					this.render();
				} else if (v.startsWith("fav:")) {
					const f = s.favorites[Number(v.slice(4))];
					this.destination = f ? favoriteDestination(f.folder) : "default";
				} else if (v === "default") this.destination = "default";
			});
		});
		if (this.ctx.note) {
			if (this.ctx.note.mode === "replace") {
				new Setting(c)
					.setName("Replace the link with the embed")
					.setDesc("When done, the link in the note becomes an embed of the file followed by the source link.")
					.addToggle((t) =>
						t.setValue(this.replace).onChange((v) => {
							this.replace = v;
							if (v) this.insert = false;
							this.render();
						}),
					);
			}
			if (!this.replace) {
				new Setting(c)
					.setName("Insert into the note")
					.setDesc("When done, insert an embed of the file into the note.")
					.addToggle((t) => t.setValue(this.insert).onChange((v) => (this.insert = v)));
			}
		}
		const footer = c.createDiv({ cls: "ytdlp-modal-footer" });
		footer.createDiv({ cls: "ytdlp-muted", text: "Enter to download" });
		footer.createDiv({ cls: "ytdlp-spacer" });
		const cancel = footer.createEl("button", { text: "Cancel" });
		cancel.addEventListener("click", () => this.close());
		const ok = footer.createEl("button", { text: "Download", cls: "mod-cta" });
		ok.addEventListener("click", () => void this.confirm());
	}

	private renderClip(c: HTMLElement, gif: boolean, optional: boolean): void {
		const row = new Setting(c).setName(optional ? "Cut (optional)" : "Time range").setDesc(optional ? "Only this part, like 0:08 to 0:12. Empty = everything." : "Like 8, 0:08 or 00:00:08. A t= time in the link is used as the start.");
		row.settingEl.addClass("ytdlp-options-clip");
		const time = (ph: string, get: () => string, set: (v: string) => void) =>
			row.addText((t) => {
				t.setPlaceholder(ph).setValue(get()).onChange((v) => {
					set(v);
					this.clipTouched = true;
					t.inputEl.toggleClass("is-invalid", !!v.trim() && parseTime(v) === null);
				});
				t.inputEl.addClass("ytdlp-time-input");
			});
		time("Start", () => this.clipStart, (v) => (this.clipStart = v));
		time("End", () => this.clipEnd, (v) => (this.clipEnd = v));
		if (!gif) return;
		new Setting(c)
			.setName("GIF size")
			.setDesc("Frames per second, and width in pixels.")
			.addText((t) => {
				t.inputEl.type = "number";
				t.inputEl.addClass("ytdlp-number");
				t.setValue(String(this.gifFps)).onChange((v) => (this.gifFps = Math.min(50, Math.max(1, Number(v) || 15))));
			})
			.addText((t) => {
				t.inputEl.type = "number";
				t.inputEl.addClass("ytdlp-number");
				t.setValue(String(this.gifWidth)).onChange((v) => (this.gifWidth = Math.min(1920, Math.max(64, Number(v) || 480))));
			});
		new Setting(c).setName("Keep source clip").setDesc("Also keep the short video the GIF was made from.").addToggle((t) => t.setValue(this.gifKeep).onChange((v) => (this.gifKeep = v)));
	}

	private async confirm(): Promise<void> {
		const preset = this.plugin.downloads.engine.preset(this.presetId);
		const overrides: DownloadRequest["overrides"] = {};
		if (this.maxHeight) overrides.maxHeight = this.maxHeight;
		if (this.container) overrides.container = this.container;
		if (preset.kind === "video" || preset.kind === "clip") overrides.subtitles = this.subtitles;
		if (this.fileName.trim()) overrides.fileName = this.fileName.trim();
		if (canCut(preset.kind)) {
			const { range, error } = parseRange(this.clipStart, this.clipEnd);
			if (error || (!range && needsRange(preset.kind))) {
				new Notice(error ?? "Enter a start or an end time.");
				return;
			}
			if (range) overrides.clip = range;
			if (preset.kind === "gif") overrides.gif = { fps: this.gifFps, width: this.gifWidth, keepSource: this.gifKeep };
		}
		let note: NoteTarget | undefined;
		const src = this.ctx.note;
		if (src) {
			if (this.replace && src.mode === "replace") note = src;
			// From a link: put the embed at the end of the link's line.
			else if (this.insert) note = { path: src.path, mode: src.line !== undefined ? "cursor" : "append", line: src.line, ch: src.mode === "replace" ? Number.MAX_SAFE_INTEGER : src.ch };
		}
		this.close();
		await this.plugin.downloads.startDownloads(
			this.ctx.urls.map((url) => ({
				url,
				presetId: preset.id,
				overrides,
				destination: this.destination,
				note,
				title: this.ctx.urls.length === 1 ? this.ctx.title : undefined,
				thumbnail: this.ctx.urls.length === 1 ? this.info?.thumbnail : undefined,
				duration: this.ctx.urls.length === 1 ? this.info?.duration : undefined,
			})),
		);
	}
}
