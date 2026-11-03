/**
 * Read the user and system PATH from the Windows registry. Obsidian keeps the PATH it was
 * started with, so tools installed afterwards (e.g. with winget) are only visible this way.
 */

import { run } from "../process/run.ts";
import { expandWindowsEnv, parseRegQueryValue, splitPathList } from "../core/env.ts";

const KEYS = [
	"HKCU\\Environment",
	"HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment",
];

let cache: { at: number; dirs: string[] } | null = null;

export async function readRegistryPathDirs(maxAgeMs = 60_000): Promise<string[]> {
	if (process.platform !== "win32") return [];
	if (cache && Date.now() - cache.at < maxAgeMs) return cache.dirs;
	const dirs: string[] = [];
	for (const key of KEYS) {
		const r = await run("reg", ["query", key, "/v", "Path"], { timeoutMs: 10_000 });
		if (r.code !== 0) continue;
		const v = parseRegQueryValue(r.stdout, "Path");
		if (!v) continue;
		const value = v.type === "REG_EXPAND_SZ" ? expandWindowsEnv(v.value, process.env) : v.value;
		dirs.push(...splitPathList(value, "win32"));
	}
	cache = { at: Date.now(), dirs };
	return dirs;
}
