import * as path from "node:path";
import { isOutsideVault } from "../../core/folders.ts";
import { FolderSuggest } from "../../ui/folderSuggest.ts";
import { setDefaultDestination } from "../../ui/destinationPicker.ts";
import { pickFolder } from "../../ui/system.ts";
import { dropdown, number, toggle } from "../controls.ts";
import { defineSettings, type SettingDef } from "../registry.ts";
import { asyncHandler } from "../../core/async.ts";

export const folderSettings: SettingDef[] = [
	dropdown("destinationMode", {
		category: "folders",
		name: "Where downloads go",
		desc: "Attachment folder: follow Obsidian's “Default location for new attachments”. Default folder: always the folder below. Favourite: the first favourite folder. Ask: choose a folder every time.",
		keywords: ["destination", "location", "folder", "attachments", "save", "where", "path"],
		options: [
			["attachments", "Attachment folder (Obsidian's setting)"],
			["custom", "Default folder (below)"],
			["favorite", "First favourite folder"],
			["ask", "Ask every time"],
		],
		refreshOnChange: true,
	}),
	...defineSettings([
		{
			id: "customFolder",
			category: "folders",
			name: "Default download folder",
			desc: "A folder in your vault, or anywhere on this computer with “Outside vault…”. Created when needed. In paths, ~ is your home folder, so ~\\Downloads works on every computer you sync with. Choosing a folder here turns on “Default folder” above.",
			keys: ["customFolder"],
			keywords: ["default", "media", "outside vault", "folder", "custom", "videos", "downloads"],
			render: ({ plugin, setting, refresh }) => {
				setting.addSearch((s) => {
					s.setPlaceholder("Media").setValue(plugin.settings.customFolder);
					new FolderSuggest(plugin.app, s.inputEl, () => {});
					s.onChange(async (v) => {
						const folder = v.trim();
						plugin.settings.customFolder = isOutsideVault(folder, path) ? plugin.portablePath(folder) : folder.replace(/^\/+|\/+$/g, "");
						if (folder) plugin.settings.destinationMode = "custom";
						await plugin.saveSettings();
					});
				});
				setting.addButton((b) =>
					b.setButtonText("Outside vault…").onClick(async () => {
						const picked = await pickFolder({ title: "Choose the default folder for downloads" });
						if (!picked) return;
						await setDefaultDestination(plugin, { kind: "external", path: picked });
						refresh();
					}),
				);
			},
		},
		{
			id: "favorites",
			category: "folders",
			name: "Favourite folders",
			desc: "Up to three folders shown as quick choices in menus and dialogs. The first one is used by “First favourite folder”. A folder can also be outside the vault.",
			keys: ["favorites"],
			keywords: ["favourite", "favorite", "quick", "shortcut", "folder", "destination", "download to"],
			className: "ytdlp-favorites-row",
			render: ({ plugin, containerEl, refresh }) => {
				const s = plugin.settings;
				const box = containerEl.createDiv({ cls: "ytdlp-favorites" });
				for (let i = 0; i < 3; i++) {
					const fav = s.favorites[i] ?? { name: "", folder: "" };
					const row = box.createDiv({ cls: "ytdlp-favorite" });
					row.createSpan({ cls: "ytdlp-favorite-num", text: `${i + 1}.` });
					const name = row.createEl("input", { type: "text", attr: { placeholder: "Name (optional)" } });
					name.value = fav.name;
					const folder = row.createEl("input", { type: "text", cls: "ytdlp-favorite-folder", attr: { placeholder: i === 0 ? "e.g. Media/Videos" : "Folder" } });
					folder.value = fav.folder;
					const commit = async () => {
						const list = [...s.favorites];
						while (list.length <= i) list.push({ name: "", folder: "" });
						list[i] = { name: name.value.trim(), folder: folder.value.trim() };
						s.favorites = list.filter((f, idx) => f.folder || idx < i).slice(0, 3);
						// Drop trailing empty entries.
						while (s.favorites.length && !s.favorites[s.favorites.length - 1].folder) s.favorites.pop();
						await plugin.saveSettings();
					};
					name.addEventListener("change", () => void commit());
					folder.addEventListener("change", () => void commit());
					new FolderSuggest(plugin.app, folder, () => void commit());
					const outside = row.createEl("button", { text: "Outside vault…" });
					outside.addEventListener("click", asyncHandler(async () => {
						const picked = await pickFolder({ title: "Choose a folder outside the vault" });
						if (!picked) return;
						folder.value = plugin.portablePath(picked);
						if (!name.value) name.value = path.basename(picked);
						await commit();
						refresh();
					}));
				}
			},
		},
		{
			id: "seriesFolder",
			category: "folders",
			name: "Series folder",
			desc: "Series mode saves episodes in <this folder>/<series name>/.",
			keys: ["seriesFolder"],
			keywords: ["series", "episodes", "season", "show", "folder", "playlist"],
			render: ({ plugin, setting }) => {
				setting.addSearch((s) => {
					s.setPlaceholder("Series").setValue(plugin.settings.seriesFolder);
					new FolderSuggest(plugin.app, s.inputEl, () => {});
					s.onChange(async (v) => {
						plugin.settings.seriesFolder = v.trim().replace(/^\/+|\/+$/g, "");
						await plugin.saveSettings();
					});
				});
			},
		},
	]),
	number("episodePadding", {
		category: "folders",
		name: "Episode number digits",
		desc: "How many digits episode numbers get: 5 gives S01E00001, 2 gives S01E01.",
		keywords: ["episode", "padding", "digits", "numbering", "zeros", "series"],
		min: 1,
		max: 6,
	}),
	toggle("seriesIncludeTitle", {
		category: "folders",
		name: "Add the video title to episode names",
		desc: "Name episodes “Name S01E00001 - Video title” instead of just “Name S01E00001”.",
		keywords: ["episode", "title", "name", "series", "format"],
	}),
];
