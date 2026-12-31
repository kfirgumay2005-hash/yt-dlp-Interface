/**
 * Locations of the folders the plugin itself creates (tools, hosts backups, temporary download
 * files). Each one can be moved in Settings → Folders; an empty setting means the default.
 * Pure: the path API is passed in, so Windows and POSIX rules are testable anywhere.
 */

import * as nodePath from "node:path";

export type PluginFolderKey = "toolsFolder" | "hostsBackupFolder" | "tempFolder";

type PathApi = typeof nodePath.posix;

export interface HomeContext {
	homeDir: string;
	p: PathApi;
	/** Does this folder exist on this computer? Without it, paths of other computers aren't adapted. */
	exists?: (folder: string) => boolean;
}

/** Is this folder setting a place on the computer (C:\x, \\server\share, /x, ~\x) and not a vault folder? */
export function isOutsideVault(value: string, p: PathApi): boolean {
	if (/^~(?:[\\/]|$)/.test(value)) return true;
	return p.isAbsolute(value) && !(p === nodePath.win32 && /^[\\/](?![\\/])/.test(value));
}

/** Folders Windows may keep inside OneDrive on one computer and directly in the home folder on another. */
const ONEDRIVE_FOLDERS = /^(OneDrive[\\/])?(Desktop|Documents|Pictures)(?=[\\/]|$)/i;

/**
 * The folder on this computer that an outside-the-vault path means. Settings sync between computers,
 * and the user name can differ: `~\Downloads`, or `C:\Users\other\Downloads` when that user doesn't
 * exist here, become Downloads in this user's home folder.
 */
export function localFolder(value: string, ctx: HomeContext): string {
	const { p, homeDir, exists } = ctx;
	let rest: string | null = null;
	if (/^~(?:[\\/]|$)/.test(value)) rest = value.slice(2);
	else if (exists) {
		const m = value.match(p === nodePath.win32 ? /^([a-z]:[\\/]Users[\\/][^\\/]+)(?:[\\/](.*))?$/i : /^(\/(?:Users|home)\/[^/]+)(?:\/(.*))?$/);
		if (m && !isSameOrInside(m[1], homeDir, p) && !exists(m[1])) rest = m[2] ?? "";
	}
	if (rest === null) return p.normalize(value);
	const direct = p.join(homeDir, rest);
	const known = rest.match(ONEDRIVE_FOLDERS);
	if (p === nodePath.win32 && exists && known) {
		const root = p.join(homeDir, known[0]);
		const other = known[1] ? p.join(homeDir, known[2]) : p.join(homeDir, "OneDrive", known[2]);
		if (!exists(root) && exists(other)) return p.join(other, rest.slice(known[0].length));
	}
	return direct;
}

/** Write a path inside the home folder as `~\…`, so the setting works on other computers too. */
export function portableFolder(folder: string, homeDir: string, p: PathApi): string {
	if (!p.isAbsolute(folder) || !isSameOrInside(folder, homeDir, p)) return folder;
	const rel = p.relative(homeDir, folder);
	return rel ? `~${p.sep}${rel}` : "~";
}

/**
 * Turn a folder setting into an absolute path.
 *  - empty → `fallback`
 *  - absolute (C:\x, \\server\share, /x) → as is
 *  - `~` or `~/x` → under the home folder
 *  - anything else → relative to the vault folder
 */
export function resolveFolder(value: string, fallback: string, ctx: { vaultBase: string } & HomeContext): string {
	const v = value.trim().replace(/^["']|["']$/g, "");
	if (!v) return fallback;
	const { p } = ctx;
	if (isOutsideVault(v, p)) return localFolder(v, ctx);
	return p.resolve(ctx.vaultBase, v.replace(/^[\\/]+/, ""));
}

/** True when `child` is `parent` itself or somewhere inside it. Case-insensitive on Windows. */
export function isSameOrInside(child: string, parent: string, p: PathApi): boolean {
	const win = p === nodePath.win32;
	const norm = (s: string) => {
		const n = p.resolve(s).replace(/[\\/]+$/, "");
		return win ? n.toLowerCase() : n;
	};
	const c = norm(child);
	const par = norm(parent);
	if (c === par) return true;
	const rel = p.relative(par, c);
	return !!rel && !rel.startsWith("..") && !p.isAbsolute(rel);
}

/** Why moving `from` → `to` can't work, or null when it can. */
export function moveProblem(from: string, to: string, p: PathApi): string | null {
	if (isSameOrInside(to, from, p) && isSameOrInside(from, to, p)) return "The new folder is the same as the old one.";
	if (isSameOrInside(to, from, p)) return "The new folder is inside the old one.";
	if (isSameOrInside(from, to, p)) return "The old folder is inside the new one.";
	return null;
}
