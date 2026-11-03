/**
 * Moving finished downloads from the temp folder to their destination: safe names, path length,
 * never overwriting silently, cross-drive moves, and temp cleanup with retries (Windows locks).
 * Node only (no Obsidian imports).
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { fitPathLength, sanitizeFileName, uniqueFileName } from "../core/filenames.ts";

export type ConflictChoice = "replace" | "rename" | "skip";

/** Files yt-dlp leaves behind that are not results. */
export function isLeftover(name: string): boolean {
	return /\.(part|ytdl|temp|tmp)$/i.test(name) || /\.part-Frag\d+/i.test(name) || /\.f\d+\.\w+$/.test(name) || name.startsWith(".");
}

/** Every result file in a job's temp folder (recursively), biggest first. */
export async function listResults(dir: string): Promise<string[]> {
	const out: Array<{ p: string; size: number }> = [];
	const walk = async (d: string, depth: number) => {
		const entries = await fs.promises.readdir(d, { withFileTypes: true }).catch(() => []);
		for (const e of entries) {
			const full = path.join(d, e.name);
			if (e.isDirectory()) {
				if (depth < 3) await walk(full, depth + 1);
			} else if (e.isFile() && !isLeftover(e.name)) {
				const st = await fs.promises.stat(full).catch(() => null);
				if (st) out.push({ p: full, size: st.size });
			}
		}
	};
	await walk(dir, 0);
	return out.sort((a, b) => b.size - a.size).map((x) => x.p);
}

async function moveFile(src: string, dest: string): Promise<void> {
	try {
		await fs.promises.rename(src, dest);
	} catch (e) {
		const code = (e as NodeJS.ErrnoException).code;
		if (code !== "EXDEV" && code !== "EPERM" && code !== "EBUSY") throw e;
		// Different drive (or a scanner holding the file): copy, then remove the source.
		await fs.promises.copyFile(src, dest);
		await fs.promises.rm(src, { force: true }).catch(() => {});
	}
}

/**
 * Move everything inside `from` into `to` (created if needed); `from` is removed when it ends up
 * empty. Entries that already exist in `to` are left where they are. Returns what couldn't move.
 */
export async function moveFolderContents(from: string, to: string): Promise<{ moved: number; failed: string[] }> {
	await fs.promises.mkdir(to, { recursive: true });
	const entries = await fs.promises.readdir(from, { withFileTypes: true }).catch(() => []);
	let moved = 0;
	const failed: string[] = [];
	for (const e of entries) {
		const src = path.join(from, e.name);
		const dest = path.join(to, e.name);
		try {
			if (fs.existsSync(dest)) throw new Error("exists");
			if (e.isDirectory()) {
				try {
					await fs.promises.rename(src, dest);
				} catch {
					await fs.promises.cp(src, dest, { recursive: true, errorOnExist: true });
					await fs.promises.rm(src, { recursive: true, force: true });
				}
			} else {
				await moveFile(src, dest);
			}
			moved++;
		} catch {
			failed.push(e.name);
		}
	}
	if (failed.length === 0) await fs.promises.rmdir(from).catch(() => {});
	return { moved, failed };
}

export interface PlaceOptions {
	/** What to do when the target exists. */
	onConflict: (fileName: string) => Promise<ConflictChoice>;
}

/**
 * Move `src` into `destDir` with a safe, unique name. Returns the final absolute path, or null when
 * the user chose to skip.
 */
export async function placeFile(src: string, destDir: string, opts: PlaceOptions): Promise<string | null> {
	await fs.promises.mkdir(destDir, { recursive: true });
	let name = sanitizeFileName(path.basename(src));
	if (process.platform === "win32") {
		const fitted = fitPathLength(destDir, name);
		if (!fitted) throw new Error(`The folder path is too long for Windows: ${destDir}`);
		name = fitted;
	}
	const exists = (n: string) => fs.existsSync(path.join(destDir, n));
	if (exists(name)) {
		const choice = await opts.onConflict(name);
		if (choice === "skip") return null;
		if (choice === "rename") name = uniqueFileName(name, exists);
		else await fs.promises.rm(path.join(destDir, name), { force: true });
	}
	const dest = path.join(destDir, name);
	await moveFile(src, dest);
	return dest;
}

export async function removeDirWithRetries(dir: string, tries = 6): Promise<boolean> {
	for (let i = 0; i < tries; i++) {
		try {
			await fs.promises.rm(dir, { recursive: true, force: true });
			return true;
		} catch {
			await new Promise((r) => window.setTimeout(r, 250 * 2 ** i));
		}
	}
	return false;
}
