import { Notice, setIcon } from "obsidian";
import { BUILTIN_PRESETS, newPresetId, type Preset } from "../../core/presets.ts";
import { confirm } from "../../ui/confirmModal.ts";
import { PresetModal } from "../../ui/presetModal.ts";
import { defineSettings, type SettingDef } from "../registry.ts";
import { asyncHandler } from "../../core/async.ts";

const KIND_LABEL: Record<Preset["kind"], string> = {
	video: "Video",
	audio: "Audio",
	clip: "Clip",
	gif: "GIF",
	subtitles: "Subtitles",
	thumbnail: "Thumbnail",
};

export const presetSettings: SettingDef[] = defineSettings([
	{
		id: "presets",
		category: "presets",
		name: "Presets",
		desc: "What gets downloaded and how. Edit, duplicate, reorder or add your own; built-in presets can be reset any time.",
		keys: ["presets", "deletedBuiltinPresets"],
		keywords: ["preset", "format", "mp4", "mp3", "wav", "m4a", "opus", "flac", "720p", "1080p", "4k", "gif", "clip", "custom", "arguments"],
		className: "ytdlp-presets-row",
		render: ({ plugin, setting, containerEl, refresh }) => {
			const s = plugin.settings;
			const save = async () => {
				await plugin.saveSettings();
				refresh();
			};
			setting.addButton((b) =>
				b
					.setButtonText("Add preset")
					.setCta()
					.onClick(() => {
						const base = BUILTIN_PRESETS[0];
						const fresh: Preset = { ...structuredClone(base), id: newPresetId(s.presets), name: "My preset", description: "", builtIn: false };
						new PresetModal(plugin, fresh, asyncHandler(async (p) => {
							s.presets.push(p);
							await save();
						})).open();
					}),
			);
			setting.addButton((b) =>
				b.setButtonText("Reset built-ins").onClick(async () => {
					const ok = await confirm(plugin.app, {
						title: "Reset built-in presets?",
						message: "Built-in presets get their original settings back, and deleted ones return. Your own presets are kept.",
						confirmText: "Reset",
					});
					if (!ok) return;
					s.deletedBuiltinPresets = [];
					s.presets = [...BUILTIN_PRESETS.map((p) => structuredClone(p)), ...s.presets.filter((p) => !p.builtIn && !BUILTIN_PRESETS.some((b) => b.id === p.id))];
					await save();
				}),
			);
			const list = containerEl.createDiv({ cls: "ytdlp-preset-list" });
			s.presets.forEach((p, i) => {
				const row = list.createDiv({ cls: "ytdlp-preset-item" });
				row.dataset.ytdlpPreset = p.id;
				const text = row.createDiv({ cls: "ytdlp-preset-text" });
				const head = text.createDiv({ cls: "ytdlp-preset-head" });
				head.createSpan({ cls: "ytdlp-preset-name", text: p.name });
				head.createSpan({ cls: "ytdlp-badge", text: KIND_LABEL[p.kind] });
				if (!p.builtIn) head.createSpan({ cls: "ytdlp-badge ytdlp-badge-not-started", text: "Custom" });
				if (p.id === s.defaultPresetId) head.createSpan({ cls: "ytdlp-badge ytdlp-badge-completed", text: "Default" });
				if (p.description) text.createDiv({ cls: "ytdlp-muted", text: p.description });
				const actions = row.createDiv({ cls: "ytdlp-preset-actions" });
				const icon = (name: string, label: string, fn: () => void | Promise<void>, disabled = false) => {
					const b = actions.createEl("button", { cls: "clickable-icon", attr: { "aria-label": label } });
					setIcon(b, name);
					b.disabled = disabled;
					b.addEventListener("click", () => void fn());
				};
				icon("arrow-up", "Move up", async () => {
					[s.presets[i - 1], s.presets[i]] = [s.presets[i], s.presets[i - 1]];
					await save();
				}, i === 0);
				icon("arrow-down", "Move down", async () => {
					[s.presets[i + 1], s.presets[i]] = [s.presets[i], s.presets[i + 1]];
					await save();
				}, i === s.presets.length - 1);
				icon("pencil", "Edit", () =>
					new PresetModal(plugin, p, asyncHandler(async (edited) => {
						s.presets[i] = edited;
						await save();
					})).open(),
				);
				icon("copy", "Duplicate", async () => {
					const copy: Preset = { ...structuredClone(p), id: newPresetId(s.presets), name: `${p.name} (copy)`, builtIn: false };
					s.presets.splice(i + 1, 0, copy);
					await save();
				});
				icon("star", "Make default", async () => {
					s.defaultPresetId = p.id;
					await save();
				}, p.id === s.defaultPresetId);
				icon("trash-2", "Delete", async () => {
					if (s.presets.length <= 1) {
						new Notice("Keep at least one preset.");
						return;
					}
					const ok = await confirm(plugin.app, {
						title: `Delete “${p.name}”?`,
						message: p.builtIn ? "You can bring built-in presets back with Reset built-ins." : "This can't be undone.",
						confirmText: "Delete",
						destructive: true,
					});
					if (!ok) return;
					s.presets.splice(i, 1);
					if (p.builtIn) s.deletedBuiltinPresets.push(p.id);
					if (s.defaultPresetId === p.id) s.defaultPresetId = s.presets[0].id;
					await save();
				});
			});
		},
	},
]);
