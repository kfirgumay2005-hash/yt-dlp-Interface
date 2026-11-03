/**
 * GitHub release handling for the tool installers: which asset to download for this platform,
 * how to read the checksum files, and what to show from the release notes. Pure.
 */

export interface GhAsset {
	name: string;
	browser_download_url: string;
	size: number;
	updated_at: string;
	/** GitHub's own digest, e.g. "sha256:abc…" (present on newer releases). */
	digest?: string | null;
}

export interface GhRelease {
	tag_name: string;
	name?: string | null;
	body?: string | null;
	html_url: string;
	published_at: string;
	prerelease?: boolean;
	assets: GhAsset[];
}

export type InstallableTool = "yt-dlp" | "ffmpeg" | "deno";
export type YtDlpChannel = "stable" | "nightly" | "master";

export const YTDLP_REPOS: Record<YtDlpChannel, string> = {
	stable: "yt-dlp/yt-dlp",
	nightly: "yt-dlp/yt-dlp-nightly-builds",
	master: "yt-dlp/yt-dlp-master-builds",
};

export const FFMPEG_REPO = "yt-dlp/FFmpeg-Builds";
export const DENO_REPO = "denoland/deno";

export function repoFor(tool: InstallableTool, channel: YtDlpChannel = "stable"): string {
	if (tool === "yt-dlp") return YTDLP_REPOS[channel];
	if (tool === "ffmpeg") return FFMPEG_REPO;
	return DENO_REPO;
}

export type ArchiveKind = "none" | "zip" | "tar.xz";

export interface InstallPlan {
	tool: InstallableTool;
	asset: GhAsset;
	archive: ArchiveKind;
	/** Where the expected hash comes from. */
	checksum: { kind: "list"; assetName: string } | { kind: "single"; assetNames: string[] } | { kind: "digest" } | { kind: "none" };
	/** Executables to put into bin/: archive entry base name -> final file name. */
	files: Array<{ entryBaseName: string; finalName: string }>;
	version: string;
}

function exe(platform: string, name: string): string {
	return platform === "win32" ? `${name}.exe` : name;
}

export function ytDlpAssetName(platform: string, arch: string): string | null {
	if (platform === "win32") {
		if (arch === "arm64") return "yt-dlp_arm64.exe";
		if (arch === "ia32") return "yt-dlp_x86.exe";
		return "yt-dlp.exe";
	}
	if (platform === "darwin") return "yt-dlp_macos";
	if (platform === "linux") {
		if (arch === "arm64") return "yt-dlp_linux_aarch64";
		if (arch === "x64") return "yt-dlp_linux";
		return null;
	}
	return null;
}

export function ffmpegAssetName(platform: string, arch: string): string | null {
	if (platform === "win32") {
		if (arch === "arm64") return "ffmpeg-master-latest-winarm64-gpl.zip";
		if (arch === "ia32") return "ffmpeg-master-latest-win32-gpl.zip";
		return "ffmpeg-master-latest-win64-gpl.zip";
	}
	if (platform === "linux") {
		if (arch === "arm64") return "ffmpeg-master-latest-linuxarm64-gpl.tar.xz";
		if (arch === "x64") return "ffmpeg-master-latest-linux64-gpl.tar.xz";
	}
	// No macOS builds from this source.
	return null;
}

export function denoAssetName(platform: string, arch: string): string | null {
	const a = arch === "arm64" ? "aarch64" : arch === "x64" ? "x86_64" : null;
	if (!a) return null;
	if (platform === "win32") return `deno-${a}-pc-windows-msvc.zip`;
	if (platform === "darwin") return `deno-${a}-apple-darwin.zip`;
	if (platform === "linux") return `deno-${a}-unknown-linux-gnu.zip`;
	return null;
}

export function assetNameFor(tool: InstallableTool, platform: string, arch: string): string | null {
	if (tool === "yt-dlp") return ytDlpAssetName(platform, arch);
	if (tool === "ffmpeg") return ffmpegAssetName(platform, arch);
	return denoAssetName(platform, arch);
}

/** Why a tool can't be installed from GitHub on this platform, with the alternative. */
export function unsupportedReason(tool: InstallableTool, platform: string): string {
	if (tool === "ffmpeg" && platform === "darwin") {
		return "There is no ready-made ffmpeg download for macOS from the yt-dlp builds. Install it with Homebrew (brew install ffmpeg), then press Check again.";
	}
	return `No ${tool} download is available for this system (${platform}).`;
}

export function versionFromTag(tag: string): string {
	return tag.trim().replace(/^v(?=\d)/i, "");
}

/** Build the install plan for a release, or explain why it can't be done. */
export function planInstall(tool: InstallableTool, release: GhRelease, platform: string, arch: string): InstallPlan | string {
	const name = assetNameFor(tool, platform, arch);
	if (!name) return unsupportedReason(tool, platform);
	const asset = release.assets.find((a) => a.name === name);
	if (!asset) return `The latest ${tool} release (${release.tag_name}) has no file named ${name}.`;
	const has = (n: string) => release.assets.some((a) => a.name === n);
	const digest = asset.digest && /^sha256:[0-9a-f]{64}$/i.test(asset.digest) ? ({ kind: "digest" } as const) : ({ kind: "none" } as const);

	if (tool === "yt-dlp") {
		return {
			tool,
			asset,
			archive: "none",
			checksum: has("SHA2-256SUMS") ? { kind: "list", assetName: "SHA2-256SUMS" } : digest,
			files: [{ entryBaseName: name, finalName: exe(platform, "yt-dlp") }],
			version: versionFromTag(release.tag_name),
		};
	}
	if (tool === "ffmpeg") {
		return {
			tool,
			asset,
			archive: name.endsWith(".zip") ? "zip" : "tar.xz",
			checksum: has("checksums.sha256") ? { kind: "list", assetName: "checksums.sha256" } : digest,
			files: [
				{ entryBaseName: exe(platform, "ffmpeg"), finalName: exe(platform, "ffmpeg") },
				{ entryBaseName: exe(platform, "ffprobe"), finalName: exe(platform, "ffprobe") },
			],
			version: asset.updated_at.slice(0, 10),
		};
	}
	const singles = [`${name}.sha256sum`, `${name.replace(/\.zip$/, "")}.sha256sum`].filter(has);
	return {
		tool,
		asset,
		archive: "zip",
		checksum: singles.length > 0 ? { kind: "single", assetNames: singles } : digest,
		files: [{ entryBaseName: exe(platform, "deno"), finalName: exe(platform, "deno") }],
		version: versionFromTag(release.tag_name),
	};
}

/**
 * Parse `sha256sum`-style lists: "<hash>  <name>" or "<hash> *<name>" per line.
 * Keys are file names (any directory part stripped).
 */
export function parseChecksumList(text: string): Map<string, string> {
	const out = new Map<string, string>();
	for (const raw of text.split(/\r?\n/)) {
		const m = raw.trim().match(/^([0-9a-fA-F]{64})\s+\*?(.+)$/);
		if (!m) continue;
		const name = m[2].trim().split(/[\\/]/).pop() ?? m[2].trim();
		out.set(name, m[1].toLowerCase());
	}
	return out;
}

/**
 * Get the SHA-256 for `fileName` from a checksum file that may be a list, a bare hash, or
 * PowerShell's Get-FileHash table (deno's Windows .sha256sum files).
 */
export function extractSha256(text: string, fileName: string): string | null {
	const list = parseChecksumList(text);
	const hit = list.get(fileName);
	if (hit) return hit;
	// Get-FileHash table / bare hash: lines mentioning the file, else the only hash in the file.
	const lines = text.split(/\r?\n/);
	for (const l of lines) {
		if (!l.includes(fileName)) continue;
		const m = l.match(/\b([0-9a-fA-F]{64})\b/);
		if (m) return m[1].toLowerCase();
	}
	const all = [...text.matchAll(/\b([0-9a-fA-F]{64})\b/g)].map((m) => m[1].toLowerCase());
	const unique = [...new Set(all)];
	return unique.length === 1 ? unique[0] : null;
}

export function digestSha256(asset: GhAsset): string | null {
	const m = asset.digest?.match(/^sha256:([0-9a-f]{64})$/i);
	return m ? m[1].toLowerCase() : null;
}

/** First meaningful lines of release notes as plain text, for a "What's new" excerpt. */
export function releaseNotesExcerpt(body: string | null | undefined, maxLines = 6, maxChars = 600): string {
	if (!body) return "";
	const text = body
		.replace(/\r/g, "")
		.replace(/<details>[\s\S]*?<\/details>/gi, "")
		.replace(/<!--[\s\S]*?-->/g, "")
		.replace(/<[^>]+>/g, "");
	const lines: string[] = [];
	for (const raw of text.split("\n")) {
		let l = raw.trim();
		if (!l) continue;
		if (/^#{1,6}\s/.test(l)) l = l.replace(/^#{1,6}\s+/, "");
		if (/^(-{3,}|\*{3,}|_{3,})$/.test(l)) continue;
		if (/^\|/.test(l)) continue;
		l = l
			.replace(/!\[[^\]]*\]\([^)]*\)/g, "")
			.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
			.replace(/(^|\s)\*([^*\s][^*]*)\*/g, "$1$2")
			.replace(/\*\*([^*]+)\*\*/g, "$1")
			.replace(/`([^`]+)`/g, "$1")
			.trim();
		if (!l) continue;
		lines.push(l);
		if (lines.length >= maxLines) break;
	}
	let out = lines.join("\n");
	if (out.length > maxChars) out = out.slice(0, maxChars - 1).trimEnd() + "…";
	return out;
}

/** "The minimum *required* Python version has been raised to 3.11" -> "3.11" */
export function parseMinPython(body: string | null | undefined): string | null {
	if (!body) return null;
	const m = body.match(/minimum\s+\**(?:required|supported)\**\s+Python\s+version\s+(?:has\s+been\s+raised\s+to|is(?:\s+now)?)\s+\**(3\.\d+)/i);
	return m ? m[1] : null;
}

export interface RateLimitInfo {
	remaining: number | null;
	/** Epoch ms when the limit resets. */
	resetAt: number | null;
}

export function parseRateLimit(headers: Record<string, string | undefined>): RateLimitInfo {
	const get = (k: string) => {
		for (const [hk, v] of Object.entries(headers)) if (hk.toLowerCase() === k) return v;
		return undefined;
	};
	const rem = get("x-ratelimit-remaining");
	const reset = get("x-ratelimit-reset");
	return {
		remaining: rem !== undefined && /^\d+$/.test(rem) ? Number(rem) : null,
		resetAt: reset !== undefined && /^\d+$/.test(reset) ? Number(reset) * 1000 : null,
	};
}

/** Errors in yt-dlp output that usually mean "update yt-dlp". */
const OUTDATED_PATTERNS: RegExp[] = [
	/Sign in to confirm/i,
	/nsig extraction failed/i,
	/n challenge solving failed/i,
	/Unable to extract/i,
	/Some formats may be missing/i,
	/Requested format is not available/i,
	/HTTP Error 403/i,
	/fragment \d+ not found/i,
	/Got error: HTTP Error 403/i,
	/signature extraction failed/i,
	/Unsupported URL/i,
	/This version of yt-dlp is (?:old|outdated)/i,
	/please (?:update|report this issue)/i,
];

export function looksLikeOutdatedExtractor(output: string): boolean {
	return OUTDATED_PATTERNS.some((re) => re.test(output));
}
