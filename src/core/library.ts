/** The library index: every file the plugin downloaded. Pure (no file system access). */

export interface LibraryItem {
	id: string;
	/** Vault-relative path, or absolute path when `external`. */
	path: string;
	external: boolean;
	title: string;
	url: string;
	channel?: string;
	duration?: number;
	presetName?: string;
	kind: "video" | "audio" | "image" | "text" | "other";
	downloadedAt: number;
	size?: number;
}

export function kindOfFile(path: string): LibraryItem["kind"] {
	const ext = path.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? "";
	if (["mp4", "m4v", "mkv", "webm", "mov", "avi", "ogv", "wmv", "ts"].includes(ext)) return "video";
	if (["mp3", "m4a", "wav", "flac", "ogg", "opus", "aac", "alac", "aiff", "wma"].includes(ext)) return "audio";
	if (["gif", "jpg", "jpeg", "png", "webp", "avif", "bmp", "tiff"].includes(ext)) return "image";
	if (["srt", "vtt", "ass", "lrc", "txt"].includes(ext)) return "text";
	return "other";
}

/** Add items, replacing older entries for the same path. Newest first. */
export function addToLibrary(lib: LibraryItem[], items: LibraryItem[]): LibraryItem[] {
	const paths = new Set(items.map((i) => i.path));
	return [...items, ...lib.filter((i) => !paths.has(i.path))].sort((a, b) => b.downloadedAt - a.downloadedAt);
}

/** Keep only items whose file still exists. */
export function pruneLibrary(lib: LibraryItem[], exists: (item: LibraryItem) => boolean): { lib: LibraryItem[]; removed: number } {
	const kept = lib.filter(exists);
	return { lib: kept, removed: lib.length - kept.length };
}

/** A file was renamed/moved inside the vault: follow it. */
export function renameInLibrary(lib: LibraryItem[], oldPath: string, newPath: string): LibraryItem[] {
	return lib.map((i) => (!i.external && i.path === oldPath ? { ...i, path: newPath } : i));
}

export function filterLibrary(lib: LibraryItem[], query: string, kind: LibraryItem["kind"] | "all"): LibraryItem[] {
	const q = query.trim().toLowerCase();
	return lib.filter((i) => (kind === "all" || i.kind === kind) && (!q || i.title.toLowerCase().includes(q) || i.path.toLowerCase().includes(q) || (i.channel ?? "").toLowerCase().includes(q) || i.url.toLowerCase().includes(q)));
}

export function restoreLibrary(saved: unknown): LibraryItem[] {
	if (!Array.isArray(saved)) return [];
	return saved.filter(
		(i): i is LibraryItem => !!i && typeof i === "object" && typeof (i as LibraryItem).path === "string" && typeof (i as LibraryItem).id === "string" && typeof (i as LibraryItem).downloadedAt === "number",
	);
}
