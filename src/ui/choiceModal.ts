import { App, Modal } from "obsidian";

export interface Choice<T extends string> {
	id: T;
	label: string;
	cta?: boolean;
	warning?: boolean;
}

export interface ChoiceOptions<T extends string> {
	title: string;
	message: string | DocumentFragment;
	choices: Choice<T>[];
	/** Optional text field (e.g. a playlist range). */
	input?: { label: string; placeholder?: string; value?: string };
}

class ChoiceModal<T extends string> extends Modal {
	private opts: ChoiceOptions<T>;
	private resolve: (r: { choice: T | null; input: string }) => void;
	private answered = false;
	private inputEl: HTMLInputElement | null = null;

	constructor(app: App, opts: ChoiceOptions<T>, resolve: (r: { choice: T | null; input: string }) => void) {
		super(app);
		this.opts = opts;
		this.resolve = resolve;
	}

	override onOpen(): void {
		this.titleEl.setText(this.opts.title);
		const msg = this.contentEl.createDiv({ cls: "ytdlp-choice-message" });
		if (typeof this.opts.message === "string") msg.createEl("p", { text: this.opts.message });
		else msg.appendChild(this.opts.message);
		if (this.opts.input) {
			const wrap = this.contentEl.createDiv({ cls: "ytdlp-choice-input" });
			wrap.createEl("label", { text: this.opts.input.label });
			this.inputEl = wrap.createEl("input", { type: "text", attr: { placeholder: this.opts.input.placeholder ?? "" } });
			this.inputEl.value = this.opts.input.value ?? "";
		}
		const footer = this.contentEl.createDiv({ cls: "ytdlp-modal-footer" });
		footer.createDiv({ cls: "ytdlp-spacer" });
		for (const c of this.opts.choices) {
			const b = footer.createEl("button", { text: c.label });
			if (c.cta) b.addClass("mod-cta");
			if (c.warning) b.addClass("mod-warning");
			b.addEventListener("click", () => this.answer(c.id));
		}
		const cta = this.opts.choices.find((c) => c.cta);
		if (cta) {
			this.scope.register([], "Enter", () => {
				this.answer(cta.id);
				return false;
			});
		}
	}

	private answer(id: T): void {
		this.answered = true;
		this.resolve({ choice: id, input: this.inputEl?.value ?? "" });
		this.close();
	}

	override onClose(): void {
		this.contentEl.empty();
		if (!this.answered) this.resolve({ choice: null, input: this.inputEl?.value ?? "" });
	}
}

/** Ask the user to pick one of several choices. Resolves null when the dialog is dismissed. */
export function choose<T extends string>(app: App, opts: ChoiceOptions<T>): Promise<{ choice: T | null; input: string }> {
	return new Promise((resolve) => new ChoiceModal(app, opts, resolve).open());
}
