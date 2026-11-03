import { App, Modal, Setting } from "obsidian";

export interface ConfirmOptions {
	title: string;
	message: string;
	confirmText?: string;
	cancelText?: string;
	/** Red confirm button for destructive actions. */
	destructive?: boolean;
}

class ConfirmModal extends Modal {
	private opts: ConfirmOptions;
	private resolve: (v: boolean) => void;
	private answered = false;

	constructor(app: App, opts: ConfirmOptions, resolve: (v: boolean) => void) {
		super(app);
		this.opts = opts;
		this.resolve = resolve;
	}

	override onOpen(): void {
		this.titleEl.setText(this.opts.title);
		this.contentEl.createEl("p", { text: this.opts.message });
		new Setting(this.contentEl)
			.addButton((b) => b.setButtonText(this.opts.cancelText ?? "Cancel").onClick(() => this.answer(false)))
			.addButton((b) => {
				b.setButtonText(this.opts.confirmText ?? "OK").onClick(() => this.answer(true));
				if (this.opts.destructive) b.buttonEl.addClass("mod-warning");
				else b.setCta();
			});
		this.scope.register([], "Enter", () => {
			this.answer(true);
			return false;
		});
	}

	private answer(v: boolean): void {
		this.answered = true;
		this.resolve(v);
		this.close();
	}

	override onClose(): void {
		this.contentEl.empty();
		if (!this.answered) this.resolve(false);
	}
}

export function confirm(app: App, opts: ConfirmOptions): Promise<boolean> {
	return new Promise((resolve) => new ConfirmModal(app, opts, resolve).open());
}
