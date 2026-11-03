import { toggle } from "../controls.ts";
import type { SettingDef } from "../registry.ts";

export const interfaceSettings: SettingDef[] = [
	toggle("quietDoneNotices", {
		category: "interface",
		name: "Quiet “done” notices",
		desc: "Show finished downloads only briefly, without the Open button. Failures are always shown.",
		keywords: ["notice", "notification", "quiet", "silent", "toast", "popup", "done"],
	}),
];
