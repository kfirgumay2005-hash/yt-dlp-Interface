import { Notice } from "obsidian";
import { tutorialStatus, resetProgress } from "../../core/tutorialProgress.ts";
import { confirm } from "../../ui/confirmModal.ts";
import { defineSettings, type SettingDef } from "../registry.ts";

export const tutorialSettings: SettingDef[] = defineSettings([
	{
		id: "tutorials-list",
		category: "tutorials",
		name: "Tutorials",
		desc: "Short guided tours that point at the real buttons and settings. Start one, or replay one you've finished.",
		keywords: ["tour", "guide", "help", "walkthrough", "replay", "start", "learn", "onboarding"],
		className: "ytdlp-tutorials-row",
		render: ({ plugin, containerEl }) => {
			const list = containerEl.createDiv({ cls: "ytdlp-tutorial-list" });
			const state = plugin.state.tutorials;
			for (const t of plugin.tutorials.available()) {
				const row = list.createDiv({ cls: "ytdlp-tutorial-item" });
				row.dataset.ytdlpTutorial = t.id;
				const text = row.createDiv({ cls: "ytdlp-tutorial-text" });
				text.createDiv({ cls: "ytdlp-tutorial-title", text: t.title });
				text.createDiv({ cls: "ytdlp-tutorial-desc", text: t.description });
				const status = tutorialStatus(state, t);
				const badge = row.createSpan({ cls: `ytdlp-badge ytdlp-badge-${status}` });
				badge.setText(status === "completed" ? "Done" : status === "outdated" ? "Updated" : "New");
				const btn = row.createEl("button", { text: status === "completed" ? "Replay" : "Start" });
				if (status !== "completed") btn.addClass("mod-cta");
				btn.addEventListener("click", () => void plugin.tutorials.start(t.id));
			}
		},
	},
	{
		id: "showNewFeatureTutorials",
		category: "tutorials",
		name: "Show tutorial for new features",
		desc: "After an update that adds or changes a feature, offer its tutorial once.",
		keys: ["showNewFeatureTutorials"],
		keywords: ["update", "new", "offer", "notification", "whats new"],
		render: ({ plugin, setting }) => {
			setting.addToggle((t) =>
				t.setValue(plugin.settings.showNewFeatureTutorials).onChange(async (v) => {
					plugin.settings.showNewFeatureTutorials = v;
					await plugin.saveSettings();
				}),
			);
		},
	},
	{
		id: "tutorials-reset",
		category: "tutorials",
		name: "Reset tutorial progress",
		desc: "Mark every tutorial as not started.",
		keywords: ["clear", "restart", "progress"],
		render: ({ plugin, setting, refresh }) => {
			setting.addButton((b) =>
				b.setButtonText("Reset progress").onClick(async () => {
					const ok = await confirm(plugin.app, {
						title: "Reset tutorial progress?",
						message: "Every tutorial will show as not started. Your settings are not changed.",
						confirmText: "Reset",
						destructive: true,
					});
					if (!ok) return;
					plugin.state.tutorials = resetProgress(plugin.state.tutorials);
					await plugin.savePersisted();
					new Notice("Tutorial progress reset.");
					refresh();
				}),
			);
		},
	},
]);
