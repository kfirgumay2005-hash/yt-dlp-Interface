/** Convert tab: add files, choose a format, optionally cut to a time range, convert. */

import * as path from "node:path";
import { FuzzySuggestModal, Notice, setIcon, TFile } from "obsidian";
import { formatById, hasTime, INPUT_EXTENSIONS, isStill, mediaKind, type ConvertFormat, type MediaKind, type Quality } from "../../core/convert.ts";
import { asyncHandler } from "../../core/async.ts";
import { formatDuration, parseRange, parseTime } from "../../core/timecode.ts";
import type { ConvertItem } from "../../convert/convertService.ts";
import type YtDlpPlugin from "../../main.ts";
import { destinationLabel, pickDestination } from "../destinationPicker.ts";
import { openPath, pickFiles, showItemInFolder } from "../system.ts";
import type { PanelTab } from "./view.ts";

const GROUPS: Array<[MediaKind, string]> = [
	["video", "Video"],
	["audio", "Audio"],
	["image", "Image"],
	["subtitle", "Subtitles"],
];

const ICONS: Record<MediaKind, string> = { video: "film", audio: "music", image: "image", subtitle: "captions" };

class VaultFilePicker extends FuzzySuggestModal<TFile> {
	private onPick: (f: TFile) => void;

	constructor(plugin: YtDlpPlugin, onPick: (f: TFile) => void) {
		super(plugin.app);
		this.onPick = onPick;
		this.setPlaceholder("Choose a video, audio, image or subtitle file…");
	}

	override getItems(): TFile[] {
		return this.app.vault.getFiles().filter((f) => mediaKind(f.name)).sort((a, b) => b.stat.mtime - a.stat.mtime);
	}

	override getItemText(f: TFile): string {
		return f.path;
	}

	override onChooseItem(f: TFile): void {
		this.onPick(f);
	}
}

export class ConvertTab implements PanelTab {
	readonly id = "convert" as const;
	readonly title = "Convert";
	readonly icon = "file-cog";
	private plugin: YtDlpPlugin;
	private el: HTMLElement | null = null;
	private listEl: HTMLElement | null = null;
	private unsub: (() => void) | null = null;
	/** What the form was drawn for; progress updates only redraw the list. */
	private drawn = "";

	constructor(plugin: YtDlpPlugin) {
		this.plugin = plugin;
	}

	render(el: HTMLElement): void {
		this.el = el;
		this.paint();
		this.unsub = this.plugin.converter.subscribe(() => {
			if (this.drawn === this.signature()) this.paintList();
			else this.paint();
		});
	}

	destroy(): void {
		this.unsub?.();
		this.unsub = null;
		this.el = this.listEl = null;
	}

	private signature(): string {
		const c = this.plugin.converter;
		return `${c.running}|${c.items.map((i) => i.id).join()}`;
	}

	private paint(): void {
		const el = this.el;
		if (!el) return;
		const c = this.plugin.converter;
		const form = c.form;
		this.drawn = this.signature();
		el.empty();

		const add = el.createDiv({ cls: "ytdlp-convert-add" });
		const addBtn = (icon: string, label: string, fn: () => void) => {
			const b = add.createEl("button", { attr: { type: "button" } });
			setIcon(b.createSpan({ cls: "ytdlp-btn-icon" }), icon);
			b.createSpan({ text: label });
			b.disabled = c.running;
			b.addEventListener("click", fn);
		};
		addBtn("folder-tree", "Add from vault…", () => new VaultFilePicker(this.plugin, (f) => c.add([path.join(this.plugin.vaultBasePath(), ...f.path.split("/"))])).open());
		addBtn("folder-open", "Add from computer…", asyncHandler(async () => {
			const files = await pickFiles({ title: "Choose files to convert", filters: [{ name: "Media files", extensions: [...INPUT_EXTENSIONS] }] });
			if (files.length) c.add(files);
		}));

		this.listEl = el.createDiv({ cls: "ytdlp-card-list ytdlp-convert-list" });
		this.paintList();
		if (c.items.length === 0) return;

		const targets = c.targets();
		if (targets.length === 0) {
			el.createDiv({ cls: "ytdlp-muted", text: "These files have no format in common. Convert videos, sound, images and subtitles separately." });
			return;
		}
		if (!targets.some((t) => t.id === form.target)) form.target = this.suggest(targets).id;
		const target = formatById(form.target)!;

		const grid = el.createDiv({ cls: "ytdlp-form-grid" });
		const field = (label: string, cls = "") => {
			const f = grid.createDiv({ cls: `ytdlp-field ${cls}` });
			f.createEl("label", { text: label });
			return f;
		};
		const select = (parent: HTMLElement) => {
			const s = parent.createEl("select", { cls: "dropdown" });
			s.disabled = c.running;
			return s;
		};
		const input = (parent: HTMLElement, type: string, value: string) => {
			const i = parent.createEl("input", { type });
			i.value = value;
			i.disabled = c.running;
			return i;
		};

		const to = select(field("Convert to", "ytdlp-convert-target"));
		for (const [kind, label] of GROUPS) {
			const list = targets.filter((t) => t.kind === kind);
			if (!list.length) continue;
			const g = to.createEl("optgroup", { attr: { label } });
			for (const t of list) g.createEl("option", { value: t.id, text: t.label });
		}
		to.value = form.target;
		to.addEventListener("change", () => {
			form.target = to.value;
			this.paint();
		});

		if (target.kind !== "subtitle" && target.id !== "gif") {
			const q = select(field("Quality"));
			for (const [v, l] of [
				["high", "Best"],
				["medium", "Medium"],
				["small", "Small file"],
			])
				q.createEl("option", { value: v, text: l });
			q.value = form.quality;
			q.addEventListener("change", () => (form.quality = q.value as Quality));
		}
		if (target.id === "gif" && c.items.some((i) => mediaKind(i.file) === "video")) {
			const num = (label: string, key: "gifFps" | "gifWidth", min: number, max: number) => {
				const i = input(field(label), "number", String(form[key]));
				i.min = String(min);
				i.max = String(max);
				i.addEventListener("input", () => {
					const n = Number(i.value);
					if (Number.isFinite(n) && n >= min && n <= max) form[key] = n;
				});
			};
			num("FPS", "gifFps", 1, 50);
			num("Width (px)", "gifWidth", 64, 1920);
		}

		if (c.items.some((i) => hasTime(i.file))) {
			const still = isStill(target);
			const box = el.createDiv({ cls: "ytdlp-clip-fields ytdlp-convert-cut" });
			const row = box.createDiv({ cls: "ytdlp-form-grid" });
			const time = (label: string, key: "start" | "end", ph: string) => {
				const f = row.createDiv({ cls: "ytdlp-field" });
				f.createEl("label", { text: label });
				const i = input(f, "text", form[key]);
				i.placeholder = ph;
				i.addEventListener("input", () => {
					form[key] = i.value;
					i.toggleClass("is-invalid", !!i.value.trim() && parseTime(i.value) === null);
				});
			};
			time(still ? "Picture at" : "Cut from (optional)", "start", "Beginning");
			if (!still) time("Cut to (optional)", "end", "End");
			box.createDiv({ cls: "ytdlp-muted", text: still ? "The time of the picture to save, like 0:08." : "Times like 8, 0:08 or 00:00:08. Leave empty to keep the whole file. To only cut, keep the same format." });
		}

		const destSel = select(field("Save to", "ytdlp-field-destination"));
		destSel.createEl("option", { value: "source", text: "Same folder as the original" });
		destSel.createEl("option", { value: "default", text: "Where downloads go" });
		destSel.createEl("option", { value: "choose", text: "Choose folder…" });
		if (typeof form.destination === "object") destSel.createEl("option", { value: "picked", text: destinationLabel(form.destination) });
		destSel.value = typeof form.destination === "object" ? "picked" : form.destination;
		destSel.addEventListener("change", asyncHandler(async () => {
			if (destSel.value === "choose") form.destination = (await pickDestination(this.plugin, "", false)) ?? "source";
			else if (destSel.value !== "picked") form.destination = destSel.value as "source" | "default";
			this.paint();
		}));

		const actions = el.createDiv({ cls: "ytdlp-actions" });
		const btn = actions.createEl("button", { cls: `ytdlp-download-btn ytdlp-convert-btn ${c.running ? "" : "mod-cta"}`, attr: { type: "button" } });
		setIcon(btn.createSpan({ cls: "ytdlp-btn-icon" }), c.running ? "x" : "file-cog");
		btn.createSpan({ text: c.running ? "Cancel" : "Convert" });
		btn.addEventListener("click", () => {
			if (c.running) c.cancel();
			else this.submit(target);
		});
		actions.createDiv({ cls: "ytdlp-muted ytdlp-hint", text: "The original files are never changed." });
	}

	/** The most likely wish: sound out of a video, MP4 out of sound, and so on. */
	private suggest(targets: ConvertFormat[]): ConvertFormat {
		const kind = mediaKind(this.plugin.converter.items[0].file);
		const wish = kind === "video" ? "mp3" : kind === "audio" ? "mp4" : kind === "image" ? "png" : "srt";
		return targets.find((t) => t.id === wish) ?? targets[0];
	}

	private submit(target: ConvertFormat): void {
		const c = this.plugin.converter;
		const { range, error } = parseRange(c.form.start, isStill(target) ? "" : c.form.end);
		if (error) {
			new Notice(error);
			return;
		}
		void c.start(target, c.items.some((i) => hasTime(i.file)) ? range : null);
	}

	private paintList(): void {
		const list = this.listEl;
		if (!list) return;
		const c = this.plugin.converter;
		list.empty();
		if (c.items.length === 0) {
			list.createDiv({ cls: "ytdlp-empty", text: "Add files to convert them to another format, or to cut out a part: video, sound, images and subtitles." });
			return;
		}
		for (const it of c.items) this.row(list, it);
	}

	private row(list: HTMLElement, it: ConvertItem): void {
		const card = list.createDiv({ cls: "ytdlp-card ytdlp-job" });
		setIcon(card.createDiv({ cls: "ytdlp-library-icon" }), ICONS[mediaKind(it.file) ?? "video"]);
		const main = card.createDiv({ cls: "ytdlp-job-main" });
		main.createDiv({ cls: "ytdlp-job-title", text: path.basename(it.file), attr: { title: it.file } });
		const length = hasTime(it.file) && it.info?.duration ? formatDuration(it.info.duration) : "";
		const state = it.state === "running" ? `Converting${it.percent === null ? "…" : ` ${Math.round(it.percent)}%`}` : it.state === "done" ? `→ ${it.output?.split(/[\\/]/).pop()}` : it.state === "cancelled" ? "Cancelled" : "";
		main.createDiv({ cls: "ytdlp-job-meta", text: [length, state].filter(Boolean).join(" · ") });
		if (it.state === "running") {
			const bar = main.createDiv({ cls: "ytdlp-progress-bar" });
			const fill = bar.createDiv({ cls: "ytdlp-progress-fill" });
			if (it.percent === null) bar.addClass("is-indeterminate");
			else fill.setCssProps({ "--ytdlp-progress": `${Math.round(it.percent)}%` });
		}
		if (it.error) main.createDiv({ cls: "ytdlp-job-error", text: it.error });
		const actions = card.createDiv({ cls: "ytdlp-job-actions ytdlp-row-actions" });
		const btn = (icon: string, label: string, fn: () => void) => {
			const b = actions.createEl("button", { cls: "clickable-icon", attr: { "aria-label": label, type: "button" } });
			setIcon(b, icon);
			b.addEventListener("click", fn);
		};
		const output = it.output;
		if (it.state === "done" && output) {
			btn("play", "Open", () => void this.open(output, !!it.external));
			btn("folder-open", "Show in system explorer", () => showItemInFolder(this.absolute(output, !!it.external)));
		}
		if (!this.plugin.converter.running) btn("x", "Remove from list", () => this.plugin.converter.remove(it.id));
	}

	private absolute(file: string, external: boolean): string {
		return external ? file : path.join(this.plugin.vaultBasePath(), ...file.split("/"));
	}

	private async open(file: string, external: boolean): Promise<void> {
		const f = external ? null : this.plugin.app.vault.getAbstractFileByPath(file);
		if (f instanceof TFile) await this.plugin.app.workspace.getLeaf(true).openFile(f);
		else if (!(await openPath(this.absolute(file, external)))) new Notice("Couldn't open the file.");
	}
}
