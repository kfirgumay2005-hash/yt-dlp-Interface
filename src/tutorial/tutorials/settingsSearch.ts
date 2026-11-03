import type { TutorialDef } from "../types.ts";
import { nativeSettings } from "../../settings/nativeSettings.ts";

function searchInput(): HTMLInputElement | null {
	return document.querySelector<HTMLInputElement>(".ytdlp-settings-search");
}

export const settingsSearchTutorial: TutorialDef = {
	id: "settings-search",
	title: "Settings search",
	version: 1,
	description: "Find any setting by typing part of its name, description or a related word.",
	// Obsidian 1.13+ has its own settings search (the welcome tour points at it).
	isAvailable: () => !nativeSettings(),
	steps: [
		{
			title: "Search box",
			body: "This box searches every setting in every category. Partial words work, and capitals don't matter.",
			prepare: (p) => p.openSettings({ category: "tools" }),
			target: ".ytdlp-settings-search",
			waitFor: () => (searchInput()?.value.trim().length ?? 0) > 0,
			actionHint: "Type a word, for example “path”.",
		},
		{
			title: "Results from all categories",
			body: "Matching settings are grouped under their category, with the matching text highlighted. Click a category name to jump to it.",
			target: ".ytdlp-settings-results",
		},
		{
			title: "Back to categories",
			body: "Clear the box (or press Escape in it) to get back to the category view.",
			target: ".ytdlp-settings-search",
			waitFor: () => (searchInput()?.value.trim().length ?? 1) === 0,
			actionHint: "Clear the search box.",
		},
		{
			title: "From anywhere",
			body: "The command “yt-dlp interface: Search settings…” opens this tab with the search box ready. Give it a hotkey in Obsidian's Hotkeys settings if you use it often.",
		},
	],
};
