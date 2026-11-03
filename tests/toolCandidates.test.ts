import { test } from "node:test";
import assert from "node:assert/strict";
import { findCandidates, resolveExplicit, wingetPackageDirs, type FsProbe, type SearchContext } from "../src/core/toolCandidates.ts";

/** A fake file system from a list of file paths. Windows mode is case-insensitive. */
function fakeFs(files: string[], win = true): FsProbe {
	const sep = win ? "\\" : "/";
	const norm = (p: string) => {
		let s = win ? p.replace(/\//g, "\\") : p;
		if (s.length > 1) s = s.replace(/[\\/]+$/, "");
		return win ? s.toLowerCase() : s;
	};
	const fileSet = new Set(files.map(norm));
	const dirs = new Map<string, Set<string>>();
	for (const f of files) {
		const parts = (win ? f.replace(/\//g, "\\") : f).split(sep);
		for (let i = 1; i < parts.length; i++) {
			const dir = norm(parts.slice(0, i).join(sep) || sep);
			if (!dirs.has(dir)) dirs.set(dir, new Set());
			dirs.get(dir)!.add(parts[i]);
		}
	}
	return {
		isFile: (p) => fileSet.has(norm(p)),
		isDir: (p) => dirs.has(norm(p)),
		listDir: (p) => [...(dirs.get(norm(p)) ?? [])],
	};
}

const LOCAL = "C:\\Users\\kfir\\AppData\\Local";
const BIN = "C:\\Vault\\.obsidian\\plugins\\ytdlpinterface\\bin";

function winCtx(files: string[], extra: Partial<SearchContext> = {}): SearchContext {
	return {
		platform: "win32",
		env: { LOCALAPPDATA: LOCAL, USERPROFILE: "C:\\Users\\kfir", PATH: "C:\\Tools;C:\\Windows", WINDIR: "C:\\Windows" },
		homeDir: "C:\\Users\\kfir",
		binDir: BIN,
		registryPathDirs: [],
		fs: fakeFs(files),
		...extra,
	};
}

test("explicit path wins, then bin/, then common, then PATH", () => {
	const ctx = winCtx([
		"D:\\mine\\yt-dlp.exe",
		`${BIN}\\yt-dlp.exe`,
		`${LOCAL}\\Microsoft\\WinGet\\Links\\yt-dlp.exe`,
		"C:\\Tools\\yt-dlp.exe",
	]);
	const c = findCandidates("yt-dlp", "D:\\mine\\yt-dlp.exe", ctx);
	assert.deepEqual(
		c.map((x) => [x.source, x.path]),
		[
			["explicit", "D:\\mine\\yt-dlp.exe"],
			["bin", `${BIN}\\yt-dlp.exe`],
			["common", `${LOCAL}\\Microsoft\\WinGet\\Links\\yt-dlp.exe`],
			["path", "C:\\Tools\\yt-dlp.exe"],
		],
	);
});

test("explicit path may be a folder; quotes are stripped", () => {
	const ctx = winCtx(["D:\\mine\\yt-dlp.exe"]);
	assert.equal(resolveExplicit("yt-dlp", '"D:\\mine"', ctx), "D:\\mine\\yt-dlp.exe");
	assert.equal(resolveExplicit("yt-dlp", "D:\\nothing", ctx), null);
	assert.equal(resolveExplicit("yt-dlp", "  ", ctx), null);
});

test("WinGet ffmpeg package folders are found, non-shared first", () => {
	const pk = `${LOCAL}\\Microsoft\\WinGet\\Packages`;
	const ctx = winCtx([
		`${pk}\\Gyan.FFmpeg.Shared_Microsoft.Winget.Source_8wekyb3d8bbwe\\ffmpeg-9.0.1-full_build-shared\\bin\\ffmpeg.exe`,
		`${pk}\\Gyan.FFmpeg_Microsoft.Winget.Source_8wekyb3d8bbwe\\ffmpeg-9.0-full_build\\bin\\ffmpeg.exe`,
		`${pk}\\Gyan.FFmpeg_Microsoft.Winget.Source_8wekyb3d8bbwe\\ffmpeg-9.0-full_build\\bin\\ffprobe.exe`,
		`${pk}\\Other.Thing\\ffmpeg.exe`,
	]);
	const dirs = wingetPackageDirs("ffmpeg", ctx);
	assert.equal(dirs.length, 2);
	assert.match(dirs[0], /Gyan\.FFmpeg_Microsoft/);
	assert.match(dirs[1], /Shared/);
	const probe = findCandidates("ffprobe", "", ctx);
	assert.equal(probe.length, 1);
	assert.match(probe[0].path, /ffprobe\.exe$/);
});

test("WinGet deno package (exe at package root)", () => {
	const ctx = winCtx([`${LOCAL}\\Microsoft\\WinGet\\Packages\\DenoLand.Deno_Microsoft.Winget.Source_8wekyb3d8bbwe\\deno.exe`]);
	const c = findCandidates("deno", "", ctx);
	assert.equal(c.length, 1);
	assert.equal(c[0].source, "common");
});

test("python: py launcher first with -3, then newest install", () => {
	const ctx = winCtx([
		"C:\\Windows\\py.exe",
		`${LOCAL}\\Programs\\Python\\Python39\\python.exe`,
		`${LOCAL}\\Programs\\Python\\Python314\\python.exe`,
	]);
	const c = findCandidates("python", "", ctx);
	assert.deepEqual(c[0], { path: "C:\\Windows\\py.exe", source: "common", prefixArgs: ["-3"] });
	assert.match(c[1].path, /Python314/);
	assert.match(c[2].path, /Python39/);
});

test("registry PATH is searched last and duplicates are dropped", () => {
	const ctx = winCtx(["C:\\Tools\\deno.exe", "E:\\new\\deno.exe"], { registryPathDirs: ["c:\\tools\\", "E:\\new"] });
	const c = findCandidates("deno", "", ctx);
	assert.deepEqual(
		c.map((x) => [x.source, x.path]),
		[
			["path", "C:\\Tools\\deno.exe"],
			["registry-path", "E:\\new\\deno.exe"],
		],
	);
});

test("macOS: Homebrew and ~/.deno/bin", () => {
	const ctx: SearchContext = {
		platform: "darwin",
		env: { PATH: "/usr/bin:/bin" },
		homeDir: "/Users/k",
		binDir: "/v/.obsidian/plugins/ytdlpinterface/bin",
		registryPathDirs: [],
		fs: fakeFs(["/opt/homebrew/bin/ffmpeg", "/Users/k/.deno/bin/deno", "/v/.obsidian/plugins/ytdlpinterface/bin/yt-dlp"], false),
	};
	assert.equal(findCandidates("ffmpeg", "", ctx)[0].path, "/opt/homebrew/bin/ffmpeg");
	assert.equal(findCandidates("deno", "", ctx)[0].path, "/Users/k/.deno/bin/deno");
	assert.equal(findCandidates("yt-dlp", "", ctx)[0].source, "bin");
});

test("nothing found returns empty list", () => {
	assert.deepEqual(findCandidates("yt-dlp", "", winCtx([])), []);
});

import { toolManagerOf } from "../src/core/toolCandidates.ts";

test("who manages a tool", () => {
	const bin = "C:/Vault/.obsidian/plugins/ytdlpinterface/bin";
	assert.equal(toolManagerOf("C:/Vault/.obsidian/plugins/ytdlpinterface/bin/yt-dlp.exe", "bin", bin, "win32"), "plugin");
	assert.equal(toolManagerOf("C:/Users/k/AppData/Local/Microsoft/WinGet/Packages/Gyan.FFmpeg_x/bin/ffmpeg.exe", "common", bin, "win32"), "winget");
	assert.equal(toolManagerOf("C:/Users/k/scoop/shims/ffmpeg.exe", "common", bin, "win32"), "scoop");
	assert.equal(toolManagerOf("D:/tools/yt-dlp.exe", "explicit", bin, "win32"), "user");
	assert.equal(toolManagerOf("C:/Windows/py.exe", "pip", bin, "win32"), "pip");
	assert.equal(toolManagerOf("/opt/homebrew/bin/ffmpeg", "common", "/v/bin", "darwin"), "homebrew");
	assert.equal(toolManagerOf("/usr/bin/ffmpeg", "path", "/v/bin", "linux"), "system");
});
