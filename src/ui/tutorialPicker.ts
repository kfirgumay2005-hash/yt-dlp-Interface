import { SuggestModal } from "obsidian";
import { tutorialStatus } from "../core/tutorialProgress.ts";
import type YtDlpPlugin from "../main.ts";
import type { TutorialDef } from "../tutorial/types.ts";

export class TutorialPicker extends SuggestModal<TutorialDef> {
	private plugin: YtDlpPlugin;

	constructor(plugin: YtDlpPlugin) {
		super(plugin.app);
		this.plugin = plugin;
		this.setPlaceholder("Choose a tutorial…");
	}

	override getSuggestions(query: string): TutorialDef[] {
		const q = query.toLowerCase().trim();
		return this.plugin.tutorials
			.available()
			.filter((t) => !q || t.title.toLowerCase().includes(q) || t.description.toLowerCase().includes(q));
	}

	override renderSuggestion(t: TutorialDef, el: HTMLElement): void {
		el.addClass("ytdlp-tutorial-suggestion");
		const head = el.createDiv({ cls: "ytdlp-tutorial-suggestion-head" });
		head.createSpan({ text: t.title });
		const status = tutorialStatus(this.plugin.state.tutorials, t);
		head.createSpan({ cls: `ytdlp-badge ytdlp-badge-${status}`, text: status === "completed" ? "Done" : status === "outdated" ? "Updated" : "New" });
		el.createDiv({ cls: "ytdlp-tutorial-suggestion-desc", text: t.description });
	}

	override onChooseSuggestion(t: TutorialDef): void {
		void this.plugin.tutorials.start(t.id);
	}
}
