/**
 * Locations of the folders the plugin itself creates (tools, hosts backups, temporary download
 * files). Each one can be moved in Settings → Folders; an empty setting means the default.
 * Pure: the path API is passed in, so Windows and POSIX rules are testable anywhere.
 */

import * as nodePath from "node:path";

export type PluginFolderKey = "toolsFolder" | "hostsBackupFolder" | "tempFolder";

type PathApi = typeof nodePath.posix;

/**
 * Turn a folder setting into an absolute path.
 *  - empty → `fallback`
 *  - absolute (C:\x, \\server\share, /x) → as is
 *  - `~` or `~/x` → under the home folder
 *  - anything else → relative to the vault folder
 */
export function resolveFolder(value: string, fallback: string, ctx: { vaultBase: string; homeDir: string; p: PathApi }): string {
	const v = value.trim().replace(/^["']|["']$/g, "");
	if (!v) return fallback;
	const { p } = ctx;
	if (v === "~") return p.normalize(ctx.homeDir);
	if (/^~[\\/]/.test(v)) return p.join(ctx.homeDir, v.slice(2));
	if (p.isAbsolute(v) && !(p === nodePath.win32 && /^[\\/](?![\\/])/.test(v))) return p.normalize(v);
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
