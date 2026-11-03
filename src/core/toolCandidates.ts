/**
 * Where to look for each external tool, in priority order. Pure: the file system is injected,
 * so the whole search is unit-testable with a fake directory tree.
 *
 * Order (per tool):
 *   1. explicit path from settings (a file, or a folder that contains the executable)
 *   2. the plugin's own bin/ folder
 *   3. common install locations (WinGet links + packages, scoop, chocolatey, Homebrew, ~/.deno/bin, ...)
 *   4. PATH as Obsidian sees it
 *   5. PATH read from the Windows registry (Obsidian may have started before PATH was changed)
 */

import * as nodePath from "node:path";
import { dedupePaths, getEnv, normalizeForCompare, splitPathList, type EnvMap } from "./env.ts";
import { compareVersions } from "./versions.ts";

export type ToolId = "yt-dlp" | "ffmpeg" | "ffprobe" | "deno" | "python";

export const TOOL_IDS: readonly ToolId[] = ["yt-dlp", "ffmpeg", "ffprobe", "deno", "python"];

export type CandidateSource = "explicit" | "bin" | "common" | "path" | "registry-path" | "pip";

export interface Candidate {
	/** Absolute path of the executable. */
	path: string;
	/** Arguments to put before the tool's own arguments (e.g. `-3` for the Windows `py` launcher). */
	prefixArgs: string[];
	source: CandidateSource;
}

/** The parts of the file system the search needs. */
export interface FsProbe {
	isFile(p: string): boolean;
	isDir(p: string): boolean;
	/** Entry names (not paths) of a directory; [] when it can't be read. */
	listDir(p: string): string[];
}

export interface SearchContext {
	platform: string;
	env: EnvMap;
	homeDir: string;
	/** `<vault>/.obsidian/plugins/ytdlpinterface/bin` */
	binDir: string;
	/** PATH entries read from the registry (Windows only; may be empty). */
	registryPathDirs: string[];
	fs: FsProbe;
}

export function pathApi(platform: string): typeof nodePath.posix {
	return platform === "win32" ? nodePath.win32 : nodePath.posix;
}

/** Executable file names for a tool on a platform, most preferred first. */
export function executableNames(tool: ToolId, platform: string): string[] {
	const win = platform === "win32";
	switch (tool) {
		case "yt-dlp":
			return win ? ["yt-dlp.exe"] : ["yt-dlp"];
		case "ffmpeg":
			return win ? ["ffmpeg.exe"] : ["ffmpeg"];
		case "ffprobe":
			return win ? ["ffprobe.exe"] : ["ffprobe"];
		case "deno":
			return win ? ["deno.exe"] : ["deno"];
		case "python":
			return win ? ["python.exe"] : ["python3", "python"];
	}
}

/** WinGet package folder prefixes under %LOCALAPPDATA%\Microsoft\WinGet\Packages. */
const WINGET_PACKAGES: Record<ToolId, string[]> = {
	"yt-dlp": ["yt-dlp.yt-dlp"],
	ffmpeg: ["Gyan.FFmpeg", "BtbN.FFmpeg"],
	ffprobe: ["Gyan.FFmpeg", "BtbN.FFmpeg"],
	deno: ["DenoLand.Deno"],
	python: [],
};

/** Plain folders to check for a tool (no scanning). */
export function commonDirs(tool: ToolId, ctx: Pick<SearchContext, "platform" | "env" | "homeDir">): string[] {
	const { platform, env, homeDir } = ctx;
	const p = pathApi(platform);
	const dirs: string[] = [];
	if (platform === "win32") {
		const local = getEnv(env, "LOCALAPPDATA", platform) ?? p.join(homeDir, "AppData", "Local");
		const profile = getEnv(env, "USERPROFILE", platform) ?? homeDir;
		const programFiles = getEnv(env, "ProgramFiles", platform) ?? "C:\\Program Files";
		const programData = getEnv(env, "ProgramData", platform) ?? "C:\\ProgramData";
		if (tool !== "python") dirs.push(p.join(local, "Microsoft", "WinGet", "Links"));
		if (tool === "deno") dirs.push(p.join(profile, ".deno", "bin"));
		if (tool === "ffmpeg" || tool === "ffprobe") {
			dirs.push("C:\\ffmpeg\\bin", p.join(programFiles, "ffmpeg", "bin"));
		}
		if (tool !== "python") {
			dirs.push(p.join(profile, "scoop", "shims"), p.join(programData, "chocolatey", "bin"));
		}
	} else if (platform === "darwin") {
		dirs.push("/opt/homebrew/bin", "/usr/local/bin");
		if (tool === "deno") dirs.push(p.join(homeDir, ".deno", "bin"));
		if (tool === "python") dirs.push("/Library/Frameworks/Python.framework/Versions/Current/bin");
		dirs.push("/usr/bin");
	} else {
		dirs.push("/usr/bin", "/usr/local/bin", p.join(homeDir, ".local", "bin"), "/snap/bin");
		if (tool === "deno") dirs.push(p.join(homeDir, ".deno", "bin"));
	}
	return dirs;
}

/**
 * Find folders inside WinGet package directories that contain the executable.
 * E.g. Packages\Gyan.FFmpeg_Microsoft.Winget.Source_8wekyb3d8bbwe\ffmpeg-9.0-full_build\bin.
 * Non-".Shared" packages are preferred; within a package, newer version folders first.
 */
export function wingetPackageDirs(tool: ToolId, ctx: SearchContext, maxDepth = 3): string[] {
	if (ctx.platform !== "win32") return [];
	const prefixes = WINGET_PACKAGES[tool];
	if (prefixes.length === 0) return [];
	const p = pathApi(ctx.platform);
	const local = getEnv(ctx.env, "LOCALAPPDATA", ctx.platform) ?? p.join(ctx.homeDir, "AppData", "Local");
	const root = p.join(local, "Microsoft", "WinGet", "Packages");
	const exe = executableNames(tool, ctx.platform)[0];
	const pkgs = ctx.fs
		.listDir(root)
		.filter((name) => prefixes.some((pre) => name.toLowerCase().startsWith(pre.toLowerCase())))
		.sort((a, b) => packageRank(a) - packageRank(b) || a.localeCompare(b));
	const found: string[] = [];
	for (const pkg of pkgs) {
		const queue: Array<{ dir: string; depth: number }> = [{ dir: p.join(root, pkg), depth: 0 }];
		while (queue.length > 0) {
			const { dir, depth } = queue.shift()!;
			if (ctx.fs.isFile(p.join(dir, exe))) found.push(dir);
			if (depth >= maxDepth) continue;
			const children = ctx.fs
				.listDir(dir)
				.filter((c) => ctx.fs.isDir(p.join(dir, c)))
				.sort((a, b) => compareVersions(b.replace(/^\D+/, ""), a.replace(/^\D+/, "")) || a.localeCompare(b));
			for (const c of children) queue.push({ dir: p.join(dir, c), depth: depth + 1 });
		}
	}
	return found;
}

function packageRank(name: string): number {
	return /\.shared/i.test(name) ? 1 : 0;
}

/** Python installs under %LOCALAPPDATA%\Programs\Python\Python3xx and %ProgramFiles%\Python3xx, newest first. */
export function windowsPythonDirs(ctx: SearchContext): string[] {
	if (ctx.platform !== "win32") return [];
	const p = pathApi(ctx.platform);
	const local = getEnv(ctx.env, "LOCALAPPDATA", ctx.platform) ?? p.join(ctx.homeDir, "AppData", "Local");
	const programFiles = getEnv(ctx.env, "ProgramFiles", ctx.platform) ?? "C:\\Program Files";
	const roots = [p.join(local, "Programs", "Python"), programFiles];
	const dirs: Array<{ dir: string; ver: string }> = [];
	for (const root of roots) {
		for (const name of ctx.fs.listDir(root)) {
			const m = name.match(/^Python(\d)(\d+)/i);
			if (!m) continue;
			dirs.push({ dir: p.join(root, name), ver: `${m[1]}.${m[2]}` });
		}
	}
	dirs.sort((a, b) => compareVersions(b.ver, a.ver));
	return dirs.map((d) => d.dir);
}

/** The PATH directories Obsidian's own process sees. */
export function processPathDirs(ctx: Pick<SearchContext, "platform" | "env">): string[] {
	return splitPathList(getEnv(ctx.env, "PATH", ctx.platform), ctx.platform);
}

/**
 * Resolve an explicit setting value: a file is used as-is; a folder is searched for the executable.
 * Returns null when nothing usable is there.
 */
export function resolveExplicit(tool: ToolId, value: string, ctx: SearchContext): string | null {
	const v = value.trim().replace(/^"(.*)"$/, "$1");
	if (!v) return null;
	if (ctx.fs.isFile(v)) return v;
	if (ctx.fs.isDir(v)) {
		const p = pathApi(ctx.platform);
		for (const name of executableNames(tool, ctx.platform)) {
			const full = p.join(v, name);
			if (ctx.fs.isFile(full)) return full;
		}
	}
	return null;
}

/**
 * Every existing executable for `tool`, in priority order, de-duplicated.
 * The caller tries them in order and uses the first one whose version check succeeds.
 */
export function findCandidates(tool: ToolId, explicitPath: string, ctx: SearchContext): Candidate[] {
	const p = pathApi(ctx.platform);
	const names = executableNames(tool, ctx.platform);
	const out: Candidate[] = [];
	const push = (path: string, source: CandidateSource, prefixArgs: string[] = []) => {
		out.push({ path, source, prefixArgs });
	};
	const scanDirs = (dirs: string[], source: CandidateSource) => {
		for (const dir of dedupePaths(dirs, ctx.platform)) {
			for (const name of names) {
				const full = p.join(dir, name);
				if (ctx.fs.isFile(full)) push(full, source);
			}
		}
	};

	const explicit = resolveExplicit(tool, explicitPath, ctx);
	if (explicit) push(explicit, "explicit");

	if (tool !== "python") scanDirs([ctx.binDir], "bin");

	if (tool === "python" && ctx.platform === "win32") {
		// The py launcher picks the newest installed Python 3.
		const windir = getEnv(ctx.env, "WINDIR", ctx.platform) ?? getEnv(ctx.env, "SystemRoot", ctx.platform) ?? "C:\\Windows";
		const launcher = p.join(windir, "py.exe");
		if (ctx.fs.isFile(launcher)) push(launcher, "common", ["-3"]);
	}

	scanDirs(commonDirs(tool, ctx), "common");
	if (ctx.platform === "win32") {
		scanDirs(wingetPackageDirs(tool, ctx), "common");
		if (tool === "python") scanDirs(windowsPythonDirs(ctx), "common");
	}
	scanDirs(processPathDirs(ctx), "path");
	scanDirs(ctx.registryPathDirs, "registry-path");

	// De-duplicate by path, keeping the highest-priority source.
	const seen = new Set<string>();
	return out.filter((c) => {
		const key = normalizeForCompare(c.path, ctx.platform) + "\u0000" + c.prefixArgs.join(" ");
		if (seen.has(key)) return false;
		seen.add(key);
		return true;
	});
}

/** Who keeps a tool up to date, which decides how "Update" works. */
export type Manager = "plugin" | "winget" | "homebrew" | "scoop" | "chocolatey" | "pip" | "user" | "system";

export function toolManagerOf(path: string, source: CandidateSource, binDir: string, platform: string): Manager {
	if (source === "pip") return "pip";
	const norm = (p: string) => normalizeForCompare(p, platform);
	const p = norm(path);
	const bin = norm(binDir);
	if (p.startsWith(bin + (platform === "win32" ? "\\" : "/"))) return "plugin";
	if (/[\\/]winget[\\/]/i.test(path)) return "winget";
	if (/[\\/]scoop[\\/]/i.test(path)) return "scoop";
	if (/[\\/]chocolatey[\\/]/i.test(path)) return "chocolatey";
	if (/^\/opt\/homebrew\//.test(path) || /\/Cellar\//.test(path) || (platform === "darwin" && path.startsWith("/usr/local/bin/"))) {
		return "homebrew";
	}
	if (source === "explicit") return "user";
	return "system";
}

export function describeSource(source: CandidateSource): string {
	switch (source) {
		case "explicit":
			return "path set in settings";
		case "bin":
			return "plugin folder";
		case "common":
			return "common install location";
		case "path":
			return "PATH";
		case "registry-path":
			return "PATH (from Windows registry)";
		case "pip":
			return "Python module (pip)";
	}
}
