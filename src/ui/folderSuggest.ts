import { AbstractInputSuggest, App, TFolder, prepareFuzzySearch } from "obsidian";

/** Fuzzy vault-folder suggestions for a text input (like Obsidian's attachment folder setting). */
export class FolderSuggest extends AbstractInputSuggest<TFolder> {
	private input: HTMLInputElement;
	private onPick: (path: string) => void;

	constructor(app: App, input: HTMLInputElement, onPick: (path: string) => void) {
		super(app, input);
		this.input = input;
		this.onPick = onPick;
	}

	protected override getSuggestions(query: string): TFolder[] {
		const folders = this.app.vault.getAllLoadedFiles().filter((f): f is TFolder => f instanceof TFolder);
		const q = query.trim();
		if (!q) return folders.sort((a, b) => a.path.localeCompare(b.path)).slice(0, 50);
		const fuzzy = prepareFuzzySearch(q);
		return folders
			.map((f) => ({ f, m: fuzzy(f.path) }))
			.filter((x) => x.m)
			.sort((a, b) => (b.m!.score ?? 0) - (a.m!.score ?? 0))
			.slice(0, 50)
			.map((x) => x.f);
	}

	override renderSuggestion(folder: TFolder, el: HTMLElement): void {
		el.setText(folder.isRoot() ? "/ (vault root)" : folder.path);
	}

	override selectSuggestion(folder: TFolder): void {
		const path = folder.isRoot() ? "" : folder.path;
		this.input.value = path;
		this.input.dispatchEvent(new Event("input"));
		this.onPick(path);
		this.close();
	}
}
