/**
 * Version parsing and comparison for the external tools. Pure.
 *
 * yt-dlp uses date versions: `2026.10.26`, nightly/master add a build part: `2026.10.31.232853`.
 * deno and Python use semver-like versions. ffmpeg builds report either a release
 * (`9.0-full_build-www.gyan.dev`) or a git build (`N-121234-g1a2b3c4-20261102`).
 */

/** Numeric segments of a version, e.g. "v2.9.8" -> [2, 9, 8], "2026.10.26" -> [2026, 10, 26]. */
export function versionSegments(v: string): number[] {
	const core = v.trim().replace(/^v/i, "");
	const m = core.match(/^\d+(?:\.\d+)*/);
	if (!m) return [];
	return m[0].split(".").map((s) => Number.parseInt(s, 10));
}

/**
 * Compare two versions numerically, segment by segment. Missing segments count as 0, so
 * `2026.10.26` < `2026.10.26.1`. Returns -1, 0 or 1. Unparseable versions sort first.
 */
export function compareVersions(a: string, b: string): number {
	const sa = versionSegments(a);
	const sb = versionSegments(b);
	if (sa.length === 0 && sb.length === 0) return 0;
	if (sa.length === 0) return -1;
	if (sb.length === 0) return 1;
	const n = Math.max(sa.length, sb.length);
	for (let i = 0; i < n; i++) {
		const x = sa[i] ?? 0;
		const y = sb[i] ?? 0;
		if (x !== y) return x < y ? -1 : 1;
	}
	return 0;
}

export function isNewer(candidate: string, current: string): boolean {
	return compareVersions(candidate, current) > 0;
}

/** True when `version` is at least `minimum` (e.g. Python 3.11). */
export function meetsMinimum(version: string, minimum: string): boolean {
	return compareVersions(version, minimum) >= 0;
}

function firstLine(out: string): string {
	return (
		out
			.split(/\r?\n/)
			.map((l) => l.trim())
			.find((l) => l.length > 0) ?? ""
	);
}

/** `yt-dlp --version` prints just the version. */
export function parseYtDlpVersion(out: string): string | null {
	const line = firstLine(out);
	const m = line.match(/^\d{4}\.\d{1,2}\.\d{1,2}(?:\.\d+)?/);
	return m ? m[0] : null;
}

/** `ffmpeg -version` / `ffprobe -version`: "ffmpeg version 9.0-full_build-www.gyan.dev Copyright ..." */
export function parseFfmpegVersion(out: string): string | null {
	const m = out.match(/\b(?:ffmpeg|ffprobe) version (\S+)/i);
	return m ? m[1] : null;
}

/** For git builds like `N-121234-g1a2b3c4-20261102` returns the build date `2026-11-02`, if present. */
export function ffmpegBuildDate(version: string): string | null {
	const m = version.match(/-(20\d{2})(\d{2})(\d{2})(?:\b|$)/);
	return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

/** `deno --version`: "deno 2.9.8 (stable, release, x86_64-pc-windows-msvc)" */
export function parseDenoVersion(out: string): string | null {
	const m = out.match(/\bdeno (\d+\.\d+\.\d+\S*)/i);
	return m ? m[1] : null;
}

/** `python --version`: "Python 3.14.0" (older Pythons print it on stderr; pass both streams). */
export function parsePythonVersion(out: string): string | null {
	const m = out.match(/\bPython (\d+\.\d+(?:\.\d+)?\S*)/);
	return m ? m[1] : null;
}
