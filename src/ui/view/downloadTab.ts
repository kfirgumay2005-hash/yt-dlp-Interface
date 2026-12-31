/** Download tab: paste links, pick preset/quality/container/subtitles/destination, Download. */

import { Notice, setIcon } from "obsidian";
import type { Destination, NoteTarget } from "../../core/jobs.ts";
import { canCut, CONTAINERS, HEIGHTS, needsRange, type Container } from "../../core/presets.ts";
import { parseRange, parseTime, timesFromUrl, formatTime } from "../../core/timecode.ts";
import { extractUrls } from "../../core/urls.ts";
import type { DownloadRequest } from "../../download/service.ts";
import type YtDlpPlugin from "../../main.ts";
import { destinationLabel, favoriteDestination, favoriteLabel, pickDestination, setDefaultDestination } from "../destinationPicker.ts";
import type { PanelTab, YtDlpView } from "./view.ts";
import { asyncHandler } from "../../core/async.ts";

/** Panel form state, kept on the plugin so it survives switching tabs. */
export interface PanelForm {
	links: string;
	mode: "videos" | "series";
	presetId: string;
	maxHeight: number | null;
	container: Container | null;
	subtitles: boolean | null;
	destination: string;
	insertIntoNote: boolean | null;
	clipStart: string;
	clipEnd: string;
	/** The times came from a t= in the link, not from the user. */
	clipAuto: boolean;
	gifFps: number;
	gifWidth: number;
	gifKeepSource: boolean;
	seriesName: string;
	seriesSeason: number;
	seriesStart: number;
}

export function defaultForm(plugin: YtDlpPlugin): PanelForm {
	return {
		links: "",
		mode: "videos",
		presetId: plugin.settings.defaultPresetId,
		maxHeight: null,
		container: null,
		subtitles: null,
		destination: "default",
		insertIntoNote: null,
		clipStart: "",
		clipEnd: "",
		clipAuto: false,
		gifFps: 15,
		gifWidth: 480,
		gifKeepSource: false,
		seriesName: "",
		seriesSeason: 1,
		seriesStart: 1,
	};
}

/** Extra sections other milestones add to the form (series fields, clip fields…). */
export type FormSection = (ctx: { plugin: YtDlpPlugin; form: PanelForm; el: HTMLElement; rerender: () => void }) => void;
export const FORM_SECTIONS: FormSection[] = [];

/** Banners at the top of the tab (update available, hosts block…). Return true when shown. */
export type Banner = (ctx: { plugin: YtDlpPlugin; el: HTMLElement; links: string[]; rerender: () => void }) => void;
export const BANNERS: Banner[] = [];

/** Turn the form into download requests. Exported for the series milestone and tests. */
export type RequestBuilder = (plugin: YtDlpPlugin, form: PanelForm, urls: string[], base: Omit<DownloadRequest, "url">) => Promise<DownloadRequest[] | string | null>;
export let buildRequests: RequestBuilder = async (_plugin, _form, urls, base) => urls.map((url) => ({ ...base, url }));
export function setRequestBuilder(b: RequestBuilder): void {
	buildRequests = b;
}

export class DownloadTab implements PanelTab {
	readonly id = "download" as const;
	readonly title = "Download";
	readonly icon = "download";
	private plugin: YtDlpPlugin;
	private view: YtDlpView;
	private el: HTMLElement | null = null;
	private cleanups: Array<() => void> = [];

	constructor(plugin: YtDlpPlugin, view: YtDlpView) {
		this.plugin = plugin;
		this.view = view;
	}

	private get form(): PanelForm {
		return this.plugin.panelForm;
	}

	render(el: HTMLElement): void {
		this.el = el;
		this.paint();
		const unsub = this.plugin.tools.subscribe(() => this.paintBanners());
		this.cleanups.push(unsub);
	}

	destroy(): void {
		for (const c of this.cleanups.splice(0)) c();
		this.el = null;
	}

	/** Fill the links box (used by Search "Download with options…" and commands). */
	setLinks(text: string): void {
		this.form.links = text;
		this.paint();
	}

	private bannersEl: HTMLElement | null = null;

	private paintBanners(): void {
		const el = this.bannersEl;
		if (!el) return;
		el.empty();
		const links = extractUrls(this.form.links);
		for (const b of BANNERS) b({ plugin: this.plugin, el, links, rerender: () => this.paintBanners() });
	}

	private paint(): void {
		const el = this.el;
		if (!el) return;
		el.empty();
		const form = this.form;
		const s = this.plugin.settings;
		const preset = this.plugin.downloads.engine.preset(form.presetId);
		if (preset.id !== form.presetId) form.presetId = preset.id;

		this.bannersEl = el.createDiv({ cls: "ytdlp-banners" });
		this.paintBanners();

		// Links.
		const linksWrap = el.createDiv({ cls: "ytdlp-field ytdlp-links" });
		const linksHead = linksWrap.createDiv({ cls: "ytdlp-field-head" });
		linksHead.createEl("label", { text: "Links", attr: { for: "ytdlp-links-input" } });
		const paste = linksHead.createEl("button", { cls: "ytdlp-small-btn", text: "Paste from clipboard", attr: { type: "button" } });
		setIcon(paste.createSpan({ cls: "ytdlp-btn-icon" }), "clipboard-paste");
		const ta = linksWrap.createEl("textarea", {
			cls: "ytdlp-links-input",
			attr: { id: "ytdlp-links-input", rows: "4", placeholder: "One link per line: videos, playlists, channels — YouTube or any site yt-dlp supports.", spellcheck: "false" },
		});
		ta.value = form.links;
		const count = linksWrap.createDiv({ cls: "ytdlp-muted ytdlp-links-count" });
		const updateCount = () => {
			const n = extractUrls(ta.value).length;
			count.setText(n === 0 ? "" : `${n} link${n === 1 ? "" : "s"}`);
		};
		updateCount();
		ta.addEventListener("input", () => {
			form.links = ta.value;
			updateCount();
			this.paintBanners();
			this.maybeFillClipStart();
		});
		ta.addEventListener("keydown", (e) => {
			if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
				e.preventDefault();
				void this.submit();
			}
		});
		paste.addEventListener("click", asyncHandler(async () => {
			const text = await navigator.clipboard.readText();
			const urls = extractUrls(text);
			if (urls.length === 0) {
				new Notice("No link found in the clipboard.");
				return;
			}
			const existing = form.links.trim();
			form.links = (existing ? `${existing}\n` : "") + urls.join("\n");
			ta.value = form.links;
			updateCount();
			this.paintBanners();
			this.maybeFillClipStart();
		}));

		// Mode.
		const modeRow = el.createDiv({ cls: "ytdlp-segmented", attr: { role: "radiogroup", "aria-label": "Mode" } });
		modeRow.dataset.ytdlpMode = form.mode;
		for (const [m, label] of [
			["videos", "Videos"],
			["series", "Series"],
		] as const) {
			const b = modeRow.createEl("button", { text: label, cls: form.mode === m ? "is-active" : "", attr: { type: "button", role: "radio", "aria-checked": String(form.mode === m) } });
			b.dataset.ytdlpModeOption = m;
			b.addEventListener("click", () => {
				form.mode = m;
				this.paint();
			});
		}

		const grid = el.createDiv({ cls: "ytdlp-form-grid" });
		const field = (label: string, cls = "") => {
			const f = grid.createDiv({ cls: `ytdlp-field ${cls}` });
			f.createEl("label", { text: label });
			return f;
		};

		// Preset.
		const presetSel = field("Preset", "ytdlp-field-preset").createEl("select", { cls: "dropdown" });
		for (const p of s.presets) presetSel.createEl("option", { value: p.id, text: p.name });
		presetSel.value = form.presetId;
		presetSel.addEventListener("change", () => {
			form.presetId = presetSel.value;
			// A t= time in a link only means "cut here" for clips and GIFs.
			if (form.clipAuto && !needsRange(this.plugin.downloads.engine.preset(form.presetId).kind)) {
				form.clipStart = form.clipEnd = "";
				form.clipAuto = false;
			}
			this.maybeFillClipStart();
			this.paint();
		});

		const isVideo = preset.kind === "video" || preset.kind === "clip";
		if (isVideo || preset.kind === "gif") {
			const q = field("Quality").createEl("select", { cls: "dropdown" });
			q.createEl("option", { value: "", text: preset.maxHeight ? `Preset (${preset.maxHeight}p)` : "Preset's choice" });
			for (const h of HEIGHTS) q.createEl("option", { value: String(h), text: `Up to ${h}p` });
			q.value = form.maxHeight ? String(form.maxHeight) : "";
			q.addEventListener("change", () => (form.maxHeight = q.value ? Number(q.value) : null));
		}
		if (isVideo) {
			const c = field("Container").createEl("select", { cls: "dropdown" });
			c.createEl("option", { value: "", text: preset.container ? `Preset (${preset.container.toUpperCase()})` : "Preset's choice" });
			for (const x of CONTAINERS) c.createEl("option", { value: x, text: x.toUpperCase() });
			c.value = form.container ?? "";
			c.addEventListener("change", () => (form.container = (c.value || null) as Container | null));
		}

		// Destination.
		const destField = field("Save to", "ytdlp-field-destination");
		const destSel = destField.createEl("select", { cls: "dropdown" });
		destSel.createEl("option", { value: "default", text: `Default (${this.describeDefault()})` });
		s.favorites.forEach((f, i) => {
			if (f.folder) destSel.createEl("option", { value: `fav:${i}`, text: `★ ${favoriteLabel(f)}` });
		});
		destSel.createEl("option", { value: "ask", text: "Choose…" });
		if (form.destination.startsWith("picked:")) destSel.createEl("option", { value: form.destination, text: this.describePicked(form.destination) });
		destSel.value = [...destSel.options].some((o) => o.value === form.destination) ? form.destination : "default";
		destSel.addEventListener("change", asyncHandler(async () => {
			if (destSel.value === "ask") {
				const d = await pickDestination(this.plugin, this.plugin.app.workspace.getActiveFile()?.path ?? "");
				form.destination = d ? `picked:${JSON.stringify(d)}` : "default";
				this.paint();
				return;
			}
			form.destination = destSel.value;
			this.paint();
		}));
		const chosen = this.destination();
		if (typeof chosen === "object") {
			const def = destField.createEl("button", { cls: "ytdlp-small-btn ytdlp-set-default", text: "Always save here", attr: { type: "button" } });
			def.addEventListener("click", asyncHandler(async () => {
				await setDefaultDestination(this.plugin, chosen);
				form.destination = "default";
				this.paint();
			}));
		}

		// Toggles.
		const toggles = el.createDiv({ cls: "ytdlp-toggles" });
		const toggle = (label: string, value: boolean, onChange: (v: boolean) => void, disabled = false) => {
			const l = toggles.createEl("label", { cls: "ytdlp-check" });
			const cb = l.createEl("input", { type: "checkbox" });
			cb.checked = value;
			cb.disabled = disabled;
			cb.addEventListener("change", () => onChange(cb.checked));
			l.appendText(label);
			return l;
		};
		if (isVideo) toggle("Subtitles", form.subtitles ?? s.subtitlesEnabled, (v) => (form.subtitles = v));
		const ins = toggle("Insert into active note", form.insertIntoNote ?? s.insertIntoNote, (v) => (form.insertIntoNote = v));
		ins.dataset.ytdlpInsertToggle = "true";

		// Clip / GIF fields.
		if (canCut(preset.kind)) this.paintClipFields(el, preset.kind === "gif", !needsRange(preset.kind));

		for (const section of FORM_SECTIONS) section({ plugin: this.plugin, form, el, rerender: () => this.paint() });

		// Download button.
		const actions = el.createDiv({ cls: "ytdlp-actions" });
		const btn = actions.createEl("button", { cls: "mod-cta ytdlp-download-btn", attr: { type: "button" } });
		setIcon(btn.createSpan({ cls: "ytdlp-btn-icon" }), "download");
		btn.createSpan({ text: "Download" });
		btn.dataset.ytdlpDownload = "true";
		btn.addEventListener("click", () => void this.submit());
		actions.createDiv({ cls: "ytdlp-muted ytdlp-hint", text: "Ctrl+Enter in the links box also starts the download." });
	}

	private paintClipFields(el: HTMLElement, gif: boolean, optional: boolean): void {
		const form = this.form;
		const box = el.createDiv({ cls: "ytdlp-clip-fields" });
		box.dataset.ytdlpClipFields = "true";
		const row = box.createDiv({ cls: "ytdlp-form-grid" });
		const time = (label: string, key: "clipStart" | "clipEnd", ph: string) => {
			const f = row.createDiv({ cls: "ytdlp-field" });
			f.createEl("label", { text: label });
			const i = f.createEl("input", { type: "text", attr: { placeholder: ph } });
			i.value = form[key];
			i.addEventListener("input", () => {
				form[key] = i.value;
				form.clipAuto = false;
				i.toggleClass("is-invalid", !!i.value.trim() && parseTime(i.value) === null);
			});
		};
		time(optional ? "Cut from (optional)" : "Start", "clipStart", optional ? "Beginning" : "0:08");
		time(optional ? "Cut to (optional)" : "End", "clipEnd", optional ? "End" : "0:12");
		if (gif) {
			const num = (label: string, key: "gifFps" | "gifWidth", min: number, max: number) => {
				const f = row.createDiv({ cls: "ytdlp-field" });
				f.createEl("label", { text: label });
				const i = f.createEl("input", { type: "number", attr: { min: String(min), max: String(max) } });
				i.value = String(form[key]);
				i.addEventListener("input", () => {
					const n = Number(i.value);
					if (Number.isFinite(n) && n >= min && n <= max) form[key] = n;
				});
			};
			num("FPS", "gifFps", 1, 50);
			num("Width (px)", "gifWidth", 64, 1920);
			const l = box.createEl("label", { cls: "ytdlp-check" });
			const cb = l.createEl("input", { type: "checkbox" });
			cb.checked = form.gifKeepSource;
			cb.addEventListener("change", () => (form.gifKeepSource = cb.checked));
			l.appendText("Keep source clip");
		}
		box.createDiv({ cls: "ytdlp-muted", text: optional ? "Times like 8, 0:08 or 00:00:08. Leave empty to download everything." : "Times like 8, 0:08 or 00:00:08. A t= time in the link is used as the start." });
	}

	/** Use a t= timestamp from the first link as the default clip start. */
	private maybeFillClipStart(): void {
		const form = this.form;
		if (form.clipStart.trim() || !needsRange(this.plugin.downloads.engine.preset(form.presetId).kind)) return;
		const first = extractUrls(form.links)[0];
		if (!first) return;
		const { start, end } = timesFromUrl(first);
		if (start !== null) {
			form.clipStart = formatTime(start).replace(/^00:/, "");
			if (end !== null && !form.clipEnd) form.clipEnd = formatTime(end).replace(/^00:/, "");
			form.clipAuto = true;
			this.paint();
		}
	}

	private describeDefault(): string {
		const s = this.plugin.settings;
		switch (s.destinationMode) {
			case "custom":
				return s.customFolder || "vault root";
			case "favorite":
				return s.favorites[0]?.folder ? favoriteLabel(s.favorites[0]) : "attachment folder";
			case "ask":
				return "ask";
			default:
				return "attachment folder";
		}
	}

	private describePicked(v: string): string {
		try {
			const d = JSON.parse(v.slice("picked:".length)) as Destination;
			return destinationLabel(d);
		} catch {
			return "Chosen folder";
		}
	}

	private destination(): Destination | "default" | "ask" {
		const v = this.form.destination;
		if (v.startsWith("fav:")) {
			const f = this.plugin.settings.favorites[Number(v.slice(4))];
			return f?.folder ? favoriteDestination(f.folder) : "default";
		}
		if (v.startsWith("picked:")) {
			try {
				return JSON.parse(v.slice("picked:".length)) as Destination;
			} catch {
				return "default";
			}
		}
		return v === "ask" ? "ask" : "default";
	}

	/** Where to insert embeds: the note that was active before the panel took focus. */
	private noteTarget(): NoteTarget | undefined {
		const want = this.form.insertIntoNote ?? this.plugin.settings.insertIntoNote;
		if (!want) return undefined;
		const ed = this.plugin.app.workspace.activeEditor;
		const file = ed?.file;
		if (!file) {
			new Notice("No note is open, so nothing will be inserted.");
			return undefined;
		}
		const cur = ed.editor?.getCursor();
		return { path: file.path, mode: cur ? "cursor" : "append", line: cur?.line, ch: cur?.ch };
	}

	async submit(): Promise<void> {
		const form = this.form;
		const urls = extractUrls(form.links);
		if (urls.length === 0) {
			new Notice("Paste at least one link first.");
			return;
		}
		const preset = this.plugin.downloads.engine.preset(form.presetId);
		const overrides: DownloadRequest["overrides"] = {};
		if (form.maxHeight) overrides.maxHeight = form.maxHeight;
		if (form.container) overrides.container = form.container;
		if (form.subtitles !== null && (preset.kind === "video" || preset.kind === "clip")) overrides.subtitles = form.subtitles;
		if (canCut(preset.kind)) {
			const { range, error } = parseRange(form.clipStart, form.clipEnd);
			if (error || (!range && needsRange(preset.kind))) {
				new Notice(error ?? "Enter a start or an end time for the clip.");
				return;
			}
			if (range) overrides.clip = range;
			if (preset.kind === "gif") overrides.gif = { fps: form.gifFps, width: form.gifWidth, keepSource: form.gifKeepSource };
		}
		const base: Omit<DownloadRequest, "url"> = { presetId: preset.id, overrides, destination: this.destination(), note: this.noteTarget() };
		const requests = await buildRequests(this.plugin, form, urls, base);
		if (requests === null) return;
		if (typeof requests === "string") {
			new Notice(requests);
			return;
		}
		const jobs = await this.plugin.downloads.startDownloads(requests);
		if (jobs.length > 0) {
			form.links = "";
			form.clipStart = "";
			form.clipEnd = "";
			form.clipAuto = false;
			if (form.mode === "series") form.seriesStart += jobs.length;
			this.view.show("queue");
		}
	}
}
