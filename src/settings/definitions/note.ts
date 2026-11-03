import { toggle } from "../controls.ts";
import type { SettingDef } from "../registry.ts";

export const noteSettings: SettingDef[] = [
	toggle("insertIntoNote", {
		category: "note",
		name: "Insert into active note",
		desc: "When a download from the panel finishes, insert an embed of the file into the note you were editing, at the cursor. You can switch it per download.",
		keywords: ["insert", "embed", "note", "cursor", "paste", "link"],
	}),
];
