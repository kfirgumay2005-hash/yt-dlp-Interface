/** Edit one preset: structured fields, raw extra arguments and a live preview of the command. */

import { Modal, Notice, Setting } from "obsidian";
import { buildDownloadArgs } from "../core/args.ts";
import { AUDIO_FORMATS, CONTAINERS, HEIGHTS, type Preset, type PresetKind } from "../core/presets.ts";
import { displayCommand, forbiddenArgs, splitArgs } from "../core/shellwords.ts";
import type YtDlpPlugin from "../main.ts";

const KINDS: Array<[PresetKind, string]> = [
	["video", "Video"],
	["audio", "Audio only"],
	["clip", "Clip (time range)"],
	["gif", "GIF"],
	["subtitles", "Subtitles only"],
	["thumbnail", "Thumbnail only"],
];

export class PresetModal extends Modal {
	private plugin: YtDlpPlugin;
	private draft: Preset;
	private onSave: (p: Preset) => void;
	private previewEl!: HTMLElement;
	private errorEl!: HTMLElement;

	constructor(plugin: YtDlpPlugin, preset: Preset, onSave: (p: Preset) => void) {
		super(plugin.app);
		this.plugin = plugin;
		this.draft = structuredClone(preset);
		this.onSave = onSave;
	}

	override onOpen(): void {
		this.modalEl.addClass("ytdlp-preset-modal");
		this.titleEl.setText(this.draft.builtIn ? `Edit built-in preset` : "Edit preset");
		this.render();
	}

	private render(): void {
		const c = this.contentEl;
		c.empty();
		const d = this.draft;
		new Setting(c).setName("Name").addText((t) => t.setValue(d.name).onChange((v) => ((d.name = v), this.preview())));
		new Setting(c).setName("Description").addText((t) => t.setValue(d.description).onChange((v) => (d.description = v)));
		new Setting(c).setName("Type").addDropdown((dd) => {
			for (const [k, l] of KINDS) dd.addOption(k, l);
			dd.setValue(d.kind).onChange((v) => {
				d.kind = v as PresetKind;
				this.render();
			});
		});
		if (d.kind === "video" || d.kind === "clip" || d.kind === "gif" || d.kind === "audio") {
			new Setting(c)
				.setName("Format (-f)")
				.setDesc("yt-dlp format selector, e.g. bv*+ba/b or ba. Empty = yt-dlp's default.")
				.addText((t) => {
					t.inputEl.addClass("ytdlp-mono");
					t.setValue(d.format).onChange((v) => ((d.format = v.trim()), this.preview()));
				});
		}
		if (d.kind === "video" || d.kind === "clip") {
			new Setting(c)
				.setName("Sort (-S)")
				.setDesc("Format sorting, e.g. vcodec:h264,res,acodec:m4a.")
				.addText((t) => {
					t.inputEl.addClass("ytdlp-mono");
					t.setValue(d.formatSort).onChange((v) => ((d.formatSort = v.trim()), this.preview()));
				});
			new Setting(c).setName("Container").addDropdown((dd) => {
				dd.addOption("", "Any (yt-dlp decides)");
				for (const x of CONTAINERS) dd.addOption(x, x.toUpperCase());
				dd.setValue(d.container).onChange((v) => ((d.container = v as Preset["container"]), this.preview()));
			});
		}
		if (d.kind !== "audio" && d.kind !== "subtitles" && d.kind !== "thumbnail") {
			new Setting(c).setName("Max height").addDropdown((dd) => {
				dd.addOption("0", "No limit");
				for (const h of HEIGHTS) dd.addOption(String(h), `${h}p`);
				dd.setValue(String(d.maxHeight)).onChange((v) => ((d.maxHeight = Number(v)), this.preview()));
			});
		}
		if (d.kind === "audio") {
			new Setting(c).setName("Audio format").addDropdown((dd) => {
				dd.addOption("", "Best (no conversion)");
				for (const x of AUDIO_FORMATS) dd.addOption(x, x.toUpperCase());
				dd.setValue(d.audioFormat).onChange((v) => ((d.audioFormat = v as Preset["audioFormat"]), this.preview()));
			});
			new Setting(c)
				.setName("Audio quality")
				.setDesc("0 (best) to 10 (worst) for variable bitrate, or a bitrate like 192K. Empty = yt-dlp's default.")
				.addText((t) => t.setValue(d.audioQuality).onChange((v) => ((d.audioQuality = v.trim()), this.preview())));
		}
		new Setting(c)
			.setName("Extra arguments")
			.setDesc("Any other yt-dlp options, written like on a command line. Example: --sponsorblock-remove sponsor")
			.addTextArea((t) => {
				t.inputEl.addClass("ytdlp-mono");
				t.inputEl.rows = 3;
				t.setValue(d.extraArgs).onChange((v) => ((d.extraArgs = v), this.preview()));
			});
		c.createEl("div", { cls: "ytdlp-preview-label", text: "Command preview" });
		this.previewEl = c.createEl("pre", { cls: "ytdlp-command-preview" });
		this.errorEl = c.createDiv({ cls: "ytdlp-setting-error" });
		this.preview();
		const footer = c.createDiv({ cls: "ytdlp-modal-footer" });
		footer.createDiv({ cls: "ytdlp-spacer" });
		const cancel = footer.createEl("button", { text: "Cancel" });
		cancel.addEventListener("click", () => this.close());
		const save = footer.createEl("button", { text: "Save", cls: "mod-cta" });
		save.addEventListener("click", () => {
			const problem = this.validate();
			if (problem) {
				new Notice(problem);
				return;
			}
			this.onSave(this.draft);
			this.close();
		});
	}

	private validate(): string | null {
		if (!this.draft.name.trim()) return "Give the preset a name.";
		try {
			const bad = forbiddenArgs(splitArgs(this.draft.extraArgs));
			if (bad.length) return `These options aren't allowed in presets: ${bad.join(", ")}`;
		} catch (e) {
			return `Extra arguments: ${(e as Error).message}`;
		}
		return null;
	}

	private preview(): void {
		if (!this.previewEl) return;
		const s = this.plugin.settings;
		try {
			const args = buildDownloadArgs({
				url: "https://www.youtube.com/watch?v=VIDEO_ID",
				preset: this.draft,
				overrides: this.draft.kind === "clip" || this.draft.kind === "gif" ? { clip: { start: 8, end: 12 } } : {},
				tempDir: "<temp>",
				platform: process.platform,
				download: { ...this.plugin.downloadOptions(), embedMetadata: s.embedMetadata },
				network: { ...this.plugin.networkOptions(), extraArgs: "" },
				subtitles: this.plugin.subtitleOptions(),
			});
			// Hide the plugin's own bookkeeping options to keep the preview readable.
			const shown: string[] = [];
			for (let i = 0; i < args.length; i++) {
				const a = args[i];
				if (a === "--print" || a === "--progress-template") {
					i++;
					continue;
				}
				if (["--newline", "--progress", "--no-simulate", "--windows-filenames"].includes(a)) continue;
				if (a === "--color" || a === "--trim-filenames") {
					i++;
					continue;
				}
				shown.push(a);
			}
			this.previewEl.setText(displayCommand("yt-dlp", shown));
			this.errorEl.setText("");
		} catch (e) {
			this.errorEl.setText((e as Error).message);
		}
	}

	override onClose(): void {
		this.contentEl.empty();
	}
}
