import { test } from "node:test";
import assert from "node:assert/strict";
import { buildDownloadArgs, buildInfoArgs, networkArgs, outputTemplate, seriesTemplate, type BuildInput } from "../src/core/args.ts";
import { applyMaxHeightToFormat, applyMaxHeightToSort, countFormatParts } from "../src/core/format.ts";
import { builtinPreset, type Preset } from "../src/core/presets.ts";
import { parseRange } from "../src/core/timecode.ts";

const URL = "https://www.youtube.com/watch?v=BDXhn8ta3Vo";

function input(presetId: string, extra: Partial<BuildInput> = {}): BuildInput {
	return {
		url: URL,
		preset: builtinPreset(presetId)!,
		overrides: {},
		tempDir: "C:\\Temp\\job",
		ffmpegPath: "C:\\bin\\ffmpeg.exe",
		denoPath: "C:\\bin\\deno.exe",
		platform: "win32",
		download: { outputTemplate: "%(title)s.%(ext)s", embedMetadata: true, embedThumbnail: true, embedChapters: true, maxHeight: 0, container: "", keepUploadDate: false },
		network: { proxy: "", rateLimit: "", retries: 10, cookiesMode: "off", cookiesBrowser: "chrome", cookiesProfile: "", cookiesFile: "", corporateNetwork: false, extraArgs: "" },
		subtitles: { enabled: false, auto: true, langs: "he,en" },
		...extra,
	};
}

/** The value after an option, or undefined. */
function opt(args: string[], name: string): string | undefined {
	const i = args.indexOf(name);
	return i >= 0 ? args[i + 1] : undefined;
}

test("always: base flags, tools, no-playlist, URL last after --", () => {
	const a = buildDownloadArgs(input("mp4-h264"));
	for (const f of ["--newline", "--progress", "--no-simulate", "--no-playlist", "--no-mtime"]) assert.ok(a.includes(f), f);
	assert.equal(opt(a, "--color"), "no_color");
	assert.equal(opt(a, "--ffmpeg-location"), "C:\\bin\\ffmpeg.exe");
	assert.equal(opt(a, "--js-runtimes"), "deno:C:\\bin\\deno.exe");
	assert.ok(a.includes("after_move:YTDLP_FILE:%(filepath)s"));
	assert.deepEqual(a.slice(-2), ["--", URL]);
	assert.equal(opt(a, "-P"), "C:\\Temp\\job");
	assert.equal(opt(a, "-o"), "%(title)s.%(ext)s");
});

test("MP4 high quality matches the known-working command", () => {
	const a = buildDownloadArgs(input("mp4-h264"));
	assert.equal(opt(a, "-S"), "vcodec:h264,res,acodec:m4a");
	assert.equal(opt(a, "--merge-output-format"), "mp4");
	assert.ok(!a.includes("-f"));
	for (const f of ["--embed-metadata", "--embed-chapters", "--embed-thumbnail"]) assert.ok(a.includes(f));
});

test("MP3 and WAV match the known-working commands", () => {
	const mp3 = buildDownloadArgs(input("mp3"));
	assert.equal(opt(mp3, "-f"), "ba");
	assert.ok(mp3.includes("-x"));
	assert.equal(opt(mp3, "--audio-format"), "mp3");
	assert.equal(opt(mp3, "--audio-quality"), "0");
	assert.ok(mp3.includes("--embed-thumbnail"));
	const wav = buildDownloadArgs(input("wav"));
	assert.equal(opt(wav, "-f"), "ba");
	assert.equal(opt(wav, "--audio-format"), "wav");
	assert.ok(!wav.includes("--embed-thumbnail"), "WAV can't hold a thumbnail");
	assert.ok(!wav.includes("--embed-chapters"));
	assert.ok(!wav.includes("--merge-output-format"));
	const ogg = buildDownloadArgs(input("ogg"));
	assert.equal(opt(ogg, "-f"), "ba");
	assert.equal(opt(ogg, "--audio-format"), "vorbis");
	assert.equal(opt(ogg, "--audio-quality"), "0");
	assert.ok(ogg.includes("--embed-thumbnail"), "OGG holds a cover image");
});

test("max-height presets and the global height limit", () => {
	const a = buildDownloadArgs(input("max-1080"));
	assert.equal(opt(a, "-f"), "bv*[height<=1080]+ba/b[height<=1080]");
	const g = buildDownloadArgs(input("mp4-h264", { download: { ...input("x").download, maxHeight: 720 } }));
	assert.equal(opt(g, "-S"), "vcodec:h264,res:720,acodec:m4a");
	const best = buildDownloadArgs(input("best", { overrides: { maxHeight: 480 } }));
	assert.equal(opt(best, "-f"), "bv*[height<=480]+ba/b[height<=480]");
	// Lower of preset and global wins.
	const both = buildDownloadArgs(input("max-1080", { download: { ...input("x").download, maxHeight: 720 } }));
	assert.equal(opt(both, "-f"), "bv*[height<=720]+ba/b[height<=720]");
});

test("container: override > global > preset", () => {
	assert.equal(opt(buildDownloadArgs(input("best")), "--merge-output-format"), "mkv");
	assert.equal(opt(buildDownloadArgs(input("best", { download: { ...input("x").download, container: "mp4" } })), "--merge-output-format"), "mp4");
	assert.equal(opt(buildDownloadArgs(input("best", { overrides: { container: "webm" } })), "--merge-output-format"), "webm");
	assert.ok(!buildDownloadArgs(input("best", { overrides: { container: "webm" } })).includes("--embed-thumbnail"));
});

test("clip: sections + keyframes, like the known-working command", () => {
	const a = buildDownloadArgs(input("clip", { overrides: { clip: { start: 8, end: 12 } } }));
	assert.equal(opt(a, "--download-sections"), "*00:00:08-00:00:12");
	assert.ok(a.includes("--force-keyframes-at-cuts"));
	assert.equal(opt(a, "-f"), "bv[height<=720]+ba/b[height<=720]");
});

test("chapters: never in a cut file, and off means off", () => {
	const clip = { start: 8, end: 12 };
	const chapters = (id: string, overrides: object, embedChapters = true) =>
		buildDownloadArgs(input(id, { overrides, download: { ...input("x").download, embedMetadata: true, embedChapters } })).filter((x) => /embed-chapters$/.test(x));
	for (const id of ["mp4-h264", "best", "clip", "m4a", "mp3"]) {
		assert.deepEqual(chapters(id, { clip }), ["--no-embed-chapters"], id);
		assert.deepEqual(chapters(id, {}), ["--embed-chapters"], id);
		// --embed-metadata alone would still add them.
		assert.deepEqual(chapters(id, {}, false), ["--no-embed-chapters"], id);
	}
});

test("gif: video only, no embedding", () => {
	const a = buildDownloadArgs(input("gif", { overrides: { clip: { start: 1, end: 3.5 } } }));
	assert.equal(opt(a, "-f"), "bv[height<=720]/b[height<=720]");
	assert.equal(opt(a, "--download-sections"), "*00:00:01-00:00:03.5");
	assert.ok(!a.includes("--embed-thumbnail") && !a.includes("--embed-metadata"));
});

test("subtitles-only and thumbnail-only skip the video", () => {
	const s = buildDownloadArgs(input("subtitles"));
	assert.ok(s.includes("--skip-download") && s.includes("--write-subs") && s.includes("--write-auto-subs"));
	assert.equal(opt(s, "--sub-langs"), "he,en");
	assert.equal(opt(s, "--convert-subs"), "srt");
	const t = buildDownloadArgs(input("thumbnail"));
	assert.ok(t.includes("--skip-download") && t.includes("--write-thumbnail"));
	assert.equal(opt(t, "--convert-thumbnails"), "jpg");
});

test("subtitles with video, per-job off switch", () => {
	const on = buildDownloadArgs(input("mp4-h264", { subtitles: { enabled: true, auto: false, langs: "en" } }));
	assert.ok(on.includes("--write-subs") && !on.includes("--write-auto-subs"));
	const off = buildDownloadArgs(input("mp4-h264", { subtitles: { enabled: true, auto: true, langs: "en" }, overrides: { subtitles: false } }));
	assert.ok(!off.includes("--write-subs"));
	const perJob = buildDownloadArgs(input("mp4-h264", { overrides: { subtitles: true } }));
	assert.ok(perJob.includes("--write-subs"));
});

test("network options", () => {
	const n = networkArgs({ proxy: "socks5://127.0.0.1:1080", rateLimit: "2M", retries: 5, cookiesMode: "browser", cookiesBrowser: "firefox", cookiesProfile: "work", cookiesFile: "", corporateNetwork: true, extraArgs: "" });
	assert.deepEqual(n, ["--proxy", "socks5://127.0.0.1:1080", "-r", "2M", "-R", "5", "--fragment-retries", "5", "--cookies-from-browser", "firefox:work", "--compat-options", "no-certifi"]);
	const f = networkArgs({ proxy: "", rateLimit: "", retries: 0, cookiesMode: "file", cookiesBrowser: "chrome", cookiesProfile: "", cookiesFile: "C:\\c.txt", corporateNetwork: false, extraArgs: "" });
	assert.deepEqual(f, ["--cookies", "C:\\c.txt"]);
});

test("extra arguments are split, appended before --, and dangerous ones refused", () => {
	const a = buildDownloadArgs(input("mp4-h264", { network: { ...input("x").network, extraArgs: '--sleep-requests 1 --match-filter "duration > 60"' } }));
	const i = a.indexOf("--sleep-requests");
	assert.ok(i > 0 && a[i + 1] === "1");
	assert.equal(opt(a, "--match-filter"), "duration > 60");
	assert.ok(a.indexOf("--match-filter") < a.indexOf("--"));
	assert.throws(() => buildDownloadArgs(input("mp4-h264", { network: { ...input("x").network, extraArgs: "--exec calc.exe" } })), /--exec/);
	const custom: Preset = { ...builtinPreset("mp3")!, extraArgs: "--batch-file x.txt" };
	assert.throws(() => buildDownloadArgs(input("mp3", { preset: custom })), /--batch-file/);
});

test("a URL that looks like an option stays a URL", () => {
	const a = buildDownloadArgs(input("mp3", { url: "--exec=calc" }));
	assert.deepEqual(a.slice(-2), ["--", "--exec=calc"]);
});

test("playlist jobs", () => {
	const a = buildDownloadArgs(input("mp3", { playlist: { items: "1-5,8" } }));
	assert.ok(a.includes("--yes-playlist") && !a.includes("--no-playlist"));
	assert.equal(opt(a, "-I"), "1-5,8");
});

test("output templates: custom name, series naming", () => {
	assert.equal(outputTemplate({ ...input("mp3"), overrides: { fileName: "My: song 100%" } }), "My - song 100%%.%(ext)s");
	assert.equal(outputTemplate({ ...input("mp3"), download: { ...input("x").download, outputTemplate: "%(uploader)s - %(title)s" } }), "%(uploader)s - %(title)s.%(ext)s");
	assert.equal(seriesTemplate({ name: "My Show", season: 1, episode: 7, padding: 5, includeTitle: false }), "My Show S01E00007.%(ext)s");
	assert.equal(seriesTemplate({ name: "A", season: 12, episode: 3, padding: 2, includeTitle: true }), "A S12E03 - %(title)s.%(ext)s");
});

test("info args", () => {
	const a = buildInfoArgs(URL, { network: input("x").network, ffmpegPath: undefined, denoPath: "d" });
	assert.deepEqual(a.slice(0, 2), ["-J", "--flat-playlist"]);
	assert.deepEqual(a.slice(-2), ["--", URL]);
});

test("format helpers", () => {
	assert.equal(applyMaxHeightToFormat("bv*+ba/b", 720), "bv*[height<=720]+ba/b[height<=720]");
	assert.equal(applyMaxHeightToFormat("bv*[height<=1080][ext=mp4]+ba/b", 480), "bv*[ext=mp4][height<=480]+ba/b[height<=480]");
	assert.equal(applyMaxHeightToFormat("137+140", 480), "137+140");
	assert.equal(applyMaxHeightToFormat("", 360), "bv*[height<=360]+ba/b[height<=360]");
	assert.equal(applyMaxHeightToSort("vcodec:h264,res,acodec:m4a", 1080), "vcodec:h264,res:1080,acodec:m4a");
	assert.equal(applyMaxHeightToSort("vcodec:h264", 720), "res:720,vcodec:h264");
	assert.equal(countFormatParts("137+140"), 2);
	assert.equal(countFormatParts("18"), 1);
});

test("every video and audio preset can be cut; subtitles and thumbnails can't", () => {
	for (const id of ["mp3", "m4a", "opus", "ogg", "flac", "wav", "mp4-h264", "best", "clip", "gif"]) {
		const a = buildDownloadArgs(input(id, { overrides: { clip: { start: 8, end: 12 } } }));
		assert.equal(opt(a, "--download-sections"), "*00:00:08-00:00:12", id);
		assert.ok(a.includes("--force-keyframes-at-cuts"), id);
	}
	assert.equal(opt(buildDownloadArgs(input("mp3", { overrides: { clip: { start: 8, end: null } } })), "--download-sections"), "*00:00:08-inf");
	for (const id of ["subtitles", "thumbnail"]) assert.ok(!buildDownloadArgs(input(id, { overrides: { clip: { start: 8, end: 12 } } })).includes("--download-sections"), id);
	assert.ok(!buildDownloadArgs(input("mp3")).includes("--download-sections"));
});

test("typed time ranges", () => {
	assert.deepEqual(parseRange("", ""), { range: null });
	assert.deepEqual(parseRange("0", ""), { range: null });
	assert.deepEqual(parseRange("0:08", "0:12"), { range: { start: 8, end: 12 } });
	assert.deepEqual(parseRange("", "12"), { range: { start: 0, end: 12 } });
	assert.deepEqual(parseRange("1:00", ""), { range: { start: 60, end: null } });
	assert.ok(parseRange("12", "8").error);
	assert.ok(parseRange("abc", "").error);
	assert.ok(parseRange("", "abc").error);
});
