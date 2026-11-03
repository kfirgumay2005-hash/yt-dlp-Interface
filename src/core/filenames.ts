/**
 * Safe file names: no characters Windows forbids, no reserved device names, no trailing dots or
 * spaces, full paths under the Windows length limit, and unique names instead of overwriting. Pure.
 */

const RESERVED = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(\..*)?$/i;
const MAX_PATH = 259; // Windows MAX_PATH (260) minus the terminating NUL
const MAX_NAME = 240;

/** Split "name.ext" (the extension is the last dot part, when it looks like one). */
export function splitExt(fileName: string): { base: string; ext: string } {
	const m = fileName.match(/^(.*?)(\.[A-Za-z0-9]{1,10})?$/);
	const base = m?.[1] ?? fileName;
	const ext = m?.[2] ?? "";
	if (!base) return { base: fileName, ext: "" };
	return { base, ext };
}

/** Remove ASCII control characters (U+0000–U+001F and U+007F), except those in `keep`. */
export function stripControlChars(s: string, keep = ""): string {
	let out = "";
	for (const ch of s) {
		const c = ch.charCodeAt(0);
		if ((c < 0x20 || c === 0x7f) && !keep.includes(ch)) continue;
		out += ch;
	}
	return out;
}

/** Make one path component safe on every OS (Windows rules are the strictest). */
export function sanitizeFileName(name: string, fallback = "download"): string {
	let s = stripControlChars(name.normalize("NFC").replace(/[\t\n\r]/g, " "))
		// "a: b" reads better as "a - b"; the other forbidden characters are simply removed.
		.replace(/\s*:\s+/g, " - ")
		.replace(/[\\/]/g, " ")
		.replace(/[<>:"|?*]/g, "")
		.replace(/\s+/g, " ")
		.trim();
	s = s.replace(/[. ]+$/, "");
	s = s.replace(/^[ ]+/, "");
	if (!s || /^\.+$/.test(s)) s = fallback;
	if (RESERVED.test(s)) s = `_${s}`;
	// Keep names reasonably short (some file systems limit to 255 bytes).
	if (s.length > MAX_NAME) {
		const { base, ext } = splitExt(s);
		s = base.slice(0, MAX_NAME - ext.length).replace(/[. ]+$/, "") + ext;
	}
	return s;
}

/**
 * Shorten the base name so `dir + sep + name` fits the Windows path limit. The extension is kept.
 * Returns null when even a one-character name can't fit (the folder path itself is too long).
 */
export function fitPathLength(dir: string, fileName: string, sep = "\\", max = MAX_PATH): string | null {
	const room = max - dir.length - sep.length;
	if (fileName.length <= room) return fileName;
	const { base, ext } = splitExt(fileName);
	const keep = room - ext.length;
	if (keep < 1) return null;
	return base.slice(0, keep).replace(/[. ]+$/, "") + ext || null;
}

/** "name.ext" -> "name (1).ext", "name (2).ext"… until `exists` says it's free. */
export function uniqueFileName(fileName: string, exists: (candidate: string) => boolean, maxTries = 9999): string {
	if (!exists(fileName)) return fileName;
	const { base, ext } = splitExt(fileName);
	const stem = base.replace(/ \((\d+)\)$/, "");
	for (let i = 1; i <= maxTries; i++) {
		const c = `${stem} (${i})${ext}`;
		if (!exists(c)) return c;
	}
	throw new Error(`No free file name for ${fileName}`);
}

/** Sanitize every component of a vault-relative folder path ("a/b/c"). */
export function sanitizeFolderPath(folder: string): string {
	return folder
		.replace(/\\/g, "/")
		.split("/")
		.map((part) => part.trim())
		.filter((part) => part && part !== "." && part !== "..")
		.map((part) => sanitizeFileName(part, "folder"))
		.join("/");
}

/** Template for a user-chosen file name: "My clip" -> "My clip.%(ext)s" (yt-dlp fills the extension). */
export function fileNameToTemplate(name: string): string {
	const clean = sanitizeFileName(name.replace(/\.%\(ext\)s$/, ""));
	return `${clean.replace(/%/g, "%%")}.%(ext)s`;
}
