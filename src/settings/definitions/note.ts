import { TEMPLATE_HELP } from "../../core/templates.ts";
import { FolderSuggest } from "../../ui/folderSuggest.ts";
import { textArea, toggle } from "../controls.ts";
import { defineSettings, type SettingDef } from "../registry.ts";

export const noteSettings: SettingDef[] = [
	toggle("insertIntoNote", {
		category: "note",
		name: "Insert into active note",
		desc: "When a download from the panel finishes, insert it into the note you were editing, at the cursor. You can switch it per download.",
		keywords: ["insert", "embed", "note", "cursor", "paste", "link"],
	}),
	textArea("insertTemplate", {
		category: "note",
		name: "Embed template",
		desc: `What gets inserted. ${TEMPLATE_HELP}. Remove the second line to leave out the source line.`,
		keywords: ["template", "embed", "source", "format", "insert", "variables"],
		rows: 3,
	}),
	textArea("replaceTemplate", {
		category: "note",
		name: "Replace-link template",
		desc: `Used by “Download & replace link with embed”: the link becomes this. ${TEMPLATE_HELP}.`,
		keywords: ["replace", "link", "template", "embed", "source"],
		rows: 3,
	}),
	toggle("createNotePerDownload", {
		category: "note",
		name: "Create a note for each download",
		desc: "Make a new note for every finished download, from the template below (properties included).",
		keywords: ["note", "create", "new note", "frontmatter", "properties", "metadata"],
		refreshOnChange: true,
	}),
	textArea("noteTemplate", {
		category: "note",
		name: "Note template",
		desc: `${TEMPLATE_HELP}. In properties use {{title_yaml}} and {{channel_yaml}} for safely quoted text.`,
		keywords: ["template", "frontmatter", "yaml", "properties", "note"],
		rows: 12,
	}),
	...defineSettings([
		{
			id: "noteFolder",
			category: "note",
			name: "Folder for download notes",
			desc: "Where “Create a note for each download” puts the notes.",
			keys: ["noteFolder"],
			keywords: ["folder", "notes", "location"],
			render: ({ plugin, setting }) => {
				setting.addSearch((s) => {
					s.setPlaceholder("Media notes").setValue(plugin.settings.noteFolder);
					new FolderSuggest(plugin.app, s.inputEl, () => {});
					s.onChange(async (v) => {
						plugin.settings.noteFolder = v.trim().replace(/^\/+|\/+$/g, "");
						await plugin.saveSettings();
					});
				});
			},
		},
	]),
];
