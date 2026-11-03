/**
 * Environment-variable helpers: case-insensitive lookup on Windows, %VAR% expansion,
 * PATH splitting and `reg query` output parsing. Pure.
 */

export type EnvMap = Record<string, string | undefined>;

/** Look up an env var. On Windows names are case-insensitive. */
export function getEnv(env: EnvMap, name: string, platform: string): string | undefined {
	if (env[name] !== undefined) return env[name];
	if (platform !== "win32") return undefined;
	const lower = name.toLowerCase();
	for (const k of Object.keys(env)) {
		if (k.toLowerCase() === lower) return env[k];
	}
	return undefined;
}

/** Expand `%VAR%` references (Windows REG_EXPAND_SZ style). Unknown variables are left as-is. */
export function expandWindowsEnv(value: string, env: EnvMap): string {
	return value.replace(/%([^%]+)%/g, (whole, name: string) => {
		const v = getEnv(env, name, "win32");
		return v !== undefined ? v : whole;
	});
}

/** Split a PATH-style list, dropping empty entries and surrounding quotes. */
export function splitPathList(value: string | undefined, platform: string): string[] {
	if (!value) return [];
	const sep = platform === "win32" ? ";" : ":";
	return value
		.split(sep)
		.map((s) => s.trim().replace(/^"(.*)"$/, "$1"))
		.filter((s) => s.length > 0);
}

/**
 * Parse the value from `reg query <key> /v <name>` output, e.g.
 *
 *     HKEY_CURRENT_USER\Environment
 *         Path    REG_EXPAND_SZ    C:\a;%USERPROFILE%\b
 */
export function parseRegQueryValue(output: string, valueName: string): { type: string; value: string } | null {
	const lines = output.split(/\r?\n/);
	const target = valueName.toLowerCase();
	for (const line of lines) {
		const m = line.match(/^\s+(.+?)\s{2,}(REG_[A-Z_]+)\s{2,}(.*)$/) ?? line.match(/^\s+(.+?)\s+(REG_[A-Z_]+)\s+(.*)$/);
		if (!m) continue;
		if (m[1].trim().toLowerCase() !== target) continue;
		return { type: m[2], value: m[3].trim() };
	}
	return null;
}

/** De-duplicate paths, case-insensitively on Windows, keeping the first occurrence. */
export function dedupePaths(paths: string[], platform: string): string[] {
	const seen = new Set<string>();
	const out: string[] = [];
	for (const p of paths) {
		const norm = normalizeForCompare(p, platform);
		if (seen.has(norm)) continue;
		seen.add(norm);
		out.push(p);
	}
	return out;
}

export function normalizeForCompare(p: string, platform: string): string {
	let s = p.replace(/[\\/]+$/, "");
	if (platform === "win32") s = s.replace(/\//g, "\\").toLowerCase();
	return s;
}
