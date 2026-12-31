/**
 * Thin wrappers over Electron for things Obsidian's API doesn't cover: native file pickers,
 * opening folders and revealing files in the system file manager.
 */

interface ElectronLike {
	shell?: { openPath(p: string): Promise<string>; showItemInFolder(p: string): void; openExternal(u: string): Promise<void> };
	remote?: { dialog?: { showOpenDialog(opts: unknown): Promise<{ canceled: boolean; filePaths: string[] }> } };
	webUtils?: { getPathForFile(f: File): string };
}

function electron(): ElectronLike | null {
	try {
		// eslint-disable-next-line @typescript-eslint/no-require-imports -- Electron is only reachable through require() in Obsidian's desktop renderer.
		return require("electron") as ElectronLike;
	} catch {
		return null;
	}
}

export async function openPath(p: string): Promise<boolean> {
	const e = electron();
	if (!e?.shell) return false;
	const err = await e.shell.openPath(p);
	return err === "";
}

export function showItemInFolder(p: string): boolean {
	const e = electron();
	if (!e?.shell) return false;
	e.shell.showItemInFolder(p);
	return true;
}

export interface PickOptions {
	title?: string;
	/** e.g. [{ name: "Executables", extensions: ["exe"] }] */
	filters?: Array<{ name: string; extensions: string[] }>;
	defaultPath?: string;
}

/** Native "open file" dialog. Returns the absolute path, or null when cancelled/unavailable. */
export async function pickFile(opts: PickOptions = {}): Promise<string | null> {
	const dialog = electron()?.remote?.dialog;
	if (dialog) {
		const r = await dialog.showOpenDialog({
			title: opts.title,
			defaultPath: opts.defaultPath,
			properties: ["openFile", "dontAddToRecent"],
			filters: opts.filters,
		});
		return r.canceled || r.filePaths.length === 0 ? null : r.filePaths[0];
	}
	return pickFileWithInput(opts);
}

/** Native "open files" dialog for one or more files. Empty when cancelled. */
export async function pickFiles(opts: PickOptions = {}): Promise<string[]> {
	const dialog = electron()?.remote?.dialog;
	if (dialog) {
		const r = await dialog.showOpenDialog({ title: opts.title, defaultPath: opts.defaultPath, properties: ["openFile", "multiSelections", "dontAddToRecent"], filters: opts.filters });
		return r.canceled ? [] : r.filePaths;
	}
	const one = await pickFileWithInput(opts);
	return one ? [one] : [];
}

/** Native "choose folder" dialog. */
export async function pickFolder(opts: PickOptions = {}): Promise<string | null> {
	const dialog = electron()?.remote?.dialog;
	if (!dialog) return null;
	const r = await dialog.showOpenDialog({
		title: opts.title,
		defaultPath: opts.defaultPath,
		properties: ["openDirectory", "createDirectory", "dontAddToRecent"],
	});
	return r.canceled || r.filePaths.length === 0 ? null : r.filePaths[0];
}

/** Fallback when the dialog module isn't reachable: a hidden <input type="file">. */
function pickFileWithInput(opts: PickOptions): Promise<string | null> {
	return new Promise((resolve) => {
		const input = document.body.createEl("input", { type: "file" });
		input.addClass("ytdlp-hidden");
		const exts = opts.filters?.flatMap((f) => f.extensions).filter((x) => x !== "*");
		if (exts && exts.length > 0) input.accept = exts.map((x) => `.${x}`).join(",");
		let done = false;
		const finish = (v: string | null) => {
			if (done) return;
			done = true;
			input.remove();
			resolve(v);
		};
		input.addEventListener("change", () => {
			const f = input.files?.[0];
			if (!f) return finish(null);
			const p = electron()?.webUtils?.getPathForFile(f) || (f as File & { path?: string }).path || null;
			finish(p);
		});
		input.addEventListener("cancel", () => finish(null));
		input.click();
	});
}

/** Read a text file chosen by the user (used for settings import). */
export function pickTextFile(accept: string): Promise<string | null> {
	return new Promise((resolve) => {
		const input = document.body.createEl("input", { type: "file" });
		input.addClass("ytdlp-hidden");
		input.accept = accept;
		let done = false;
		const finish = (v: string | null) => {
			if (done) return;
			done = true;
			input.remove();
			resolve(v);
		};
		input.addEventListener("change", () => {
			const f = input.files?.[0];
			if (!f) return finish(null);
			f.text().then(finish, () => finish(null));
		});
		input.addEventListener("cancel", () => finish(null));
		input.click();
	});
}

/** Offer a text file to the user as a download (Electron shows a save dialog). */
export function saveTextFile(fileName: string, content: string, mime = "application/json"): void {
	const blob = new Blob([content], { type: mime });
	const url = URL.createObjectURL(blob);
	const a = document.body.createEl("a", { href: url });
	a.download = fileName;
	a.addClass("ytdlp-hidden");
	a.click();
	a.remove();
	window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
