import { HEIGHTS } from "../../core/presets.ts";
import { dropdown, number, text, toggle } from "../controls.ts";
import { defineSettings, type SettingDef } from "../registry.ts";

/** Live preview of the output template with sample values. */
function previewTemplate(t: string): string {
	const sample: Record<string, string> = {
		title: "Example video title",
		ext: "mp4",
		id: "dQw4w9WgXcQ",
		uploader: "Example channel",
		channel: "Example channel",
		upload_date: "20261103",
		duration_string: "3:33",
		resolution: "1920x1080",
		height: "1080",
		playlist_index: "1",
		playlist_title: "Example playlist",
		autonumber: "00001",
	};
	return (t.trim() || "%(title)s.%(ext)s").replace(/%\(([^)>]+?)(?:>[^)]*)?\)[-+ #0-9.]*[sdif]/g, (_m, key: string) => sample[key.split(/[,&|]/)[0]] ?? `<${key}>`).replace(/%%/g, "%");
}

export const downloadSettings: SettingDef[] = [
	...defineSettings([
		{
			id: "defaultPresetId",
			category: "downloads",
			name: "Default preset",
			desc: "Used by Download, Download link from clipboard and the panel unless you pick another one.",
			keys: ["defaultPresetId"],
			keywords: ["preset", "format", "quality", "default", "mp4", "mp3"],
			render: ({ plugin, setting }) => {
				setting.addDropdown((d) => {
					for (const p of plugin.settings.presets) d.addOption(p.id, p.name);
					d.setValue(plugin.settings.defaultPresetId).onChange(async (v) => {
						plugin.settings.defaultPresetId = v;
						await plugin.saveSettings();
					});
				});
			},
		},
	]),
	...defineSettings([
		{
			id: "maxHeight",
			category: "downloads",
			name: "Maximum quality",
			desc: "Never download video taller than this, whatever the preset says. Saves space on 4K videos.",
			keys: ["maxHeight"],
			keywords: ["resolution", "height", "1080p", "720p", "4k", "quality", "limit"],
			render: (ctx) => {
				ctx.setting.addDropdown((d) => {
					d.addOption("0", "No limit");
					for (const h of HEIGHTS) d.addOption(String(h), `${h}p`);
					d.setValue(String(ctx.plugin.settings.maxHeight)).onChange(async (v) => {
						ctx.plugin.settings.maxHeight = Number(v);
						await ctx.plugin.saveSettings();
					});
				});
			},
		},
	]),
	dropdown("container", {
		category: "downloads",
		name: "Video container",
		desc: "File type for video presets that merge video and audio. “Preset's choice” keeps each preset's own (MP4 for most).",
		keywords: ["mp4", "mkv", "webm", "mov", "format", "merge", "extension"],
		options: [
			["", "Preset's choice"],
			["mp4", "MP4"],
			["mkv", "MKV"],
			["webm", "WebM"],
			["mov", "MOV"],
		],
	}),
	toggle("embedMetadata", {
		category: "downloads",
		name: "Embed metadata",
		desc: "Write title, artist, date and description into the file.",
		keywords: ["tags", "metadata", "id3", "title", "artist"],
	}),
	toggle("embedThumbnail", {
		category: "downloads",
		name: "Embed thumbnail",
		desc: "Use the video's thumbnail as cover art (MP4, MKV, MP3, M4A, Opus, FLAC).",
		keywords: ["cover", "art", "thumbnail", "image", "poster"],
	}),
	toggle("embedChapters", {
		category: "downloads",
		name: "Embed chapters",
		desc: "Keep the video's chapters so players can jump between them. Cut downloads are saved without chapters.",
		keywords: ["chapters", "sections", "markers"],
	}),
	text("outputTemplate", {
		category: "downloads",
		name: "File name template",
		desc: "yt-dlp output template. Common fields: %(title)s, %(uploader)s, %(upload_date)s, %(id)s. Must end with .%(ext)s.",
		keywords: ["filename", "name", "template", "output", "pattern", "rename"],
		monospace: true,
		placeholder: "%(title)s.%(ext)s",
		validate: (v) => (v.trim() && !v.includes("%(ext)s") ? "The template needs %(ext)s for the file extension." : /[\\/]/.test(v) ? "Use folders in the Folders settings instead of / in the template." : null),
		onChange: (_p, ctx) => {
			const el = ctx.containerEl.querySelector(".ytdlp-template-preview");
			if (el) el.setText(`Example: ${previewTemplate(_p.settings.outputTemplate)}`);
		},
	}),
	dropdown("overwrite", {
		category: "downloads",
		name: "When a file already exists",
		desc: "Never overwrite silently: add a number like “Title (1).mp4”, or ask each time.",
		keywords: ["overwrite", "duplicate", "exists", "replace", "conflict"],
		options: [
			["rename", "Add a number"],
			["ask", "Ask me"],
		],
	}),
	number("concurrency", {
		category: "downloads",
		name: "Downloads at the same time",
		desc: "How many downloads run in parallel. The rest wait in the queue.",
		keywords: ["parallel", "simultaneous", "concurrent", "queue", "threads"],
		min: 1,
		max: 8,
	}),
	toggle("keepUploadDate", {
		category: "downloads",
		name: "Use upload date as file date",
		desc: "Set the file's modified date to when the video was uploaded, instead of when you downloaded it.",
		keywords: ["date", "mtime", "modified", "timestamp"],
	}),
];

const templateDef = downloadSettings.find((d) => d.id === "outputTemplate")!;
const baseRender = templateDef.render;
templateDef.render = (ctx) => {
	baseRender(ctx);
	ctx.containerEl.createDiv({ cls: "ytdlp-template-preview ytdlp-muted", text: `Example: ${previewTemplate(ctx.plugin.settings.outputTemplate)}` });
};

export { previewTemplate };
