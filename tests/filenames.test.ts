import { test } from "node:test";
import assert from "node:assert/strict";
import { fileNameToTemplate, fitPathLength, sanitizeFileName, sanitizeFolderPath, splitExt, stripControlChars, uniqueFileName } from "../src/core/filenames.ts";
import { splitArgs, displayCommand, forbiddenArgs } from "../src/core/shellwords.ts";
import { formatDuration, formatTime, parseTime, sectionArg, timesFromUrl } from "../src/core/timecode.ts";

test("sanitizeFileName strips forbidden characters and reserved names", () => {
	assert.equal(sanitizeFileName('a<b>c:"d"/e\\f|g?h*i.mp4'), "abcd e fghi.mp4");
	assert.equal(sanitizeFileName("Title: Subtitle.mp4"), "Title - Subtitle.mp4");
	assert.equal(sanitizeFileName("CON"), "_CON");
	assert.equal(sanitizeFileName("nul.txt"), "_nul.txt");
	assert.equal(sanitizeFileName("com1.mp4"), "_com1.mp4");
	assert.equal(sanitizeFileName("ends with dots... "), "ends with dots");
	assert.equal(sanitizeFileName("   "), "download");
	assert.equal(sanitizeFileName("tab\there\u0001"), "tab here");
	assert.equal(sanitizeFileName("שלום עולם.mp4"), "שלום עולם.mp4", "Hebrew is kept");
	assert.equal(sanitizeFileName("..."), "download");
	const long = sanitizeFileName(`${"x".repeat(300)}.mp4`);
	assert.ok(long.length <= 240 && long.endsWith(".mp4"));
});

test("path length fitting keeps the extension", () => {
	const dir = `C:\\${"d".repeat(200)}`;
	const name = `${"n".repeat(100)}.mp4`;
	const fitted = fitPathLength(dir, name)!;
	assert.ok(dir.length + 1 + fitted.length <= 259);
	assert.ok(fitted.endsWith(".mp4"));
	assert.equal(fitPathLength("C:\\a", "short.mp4"), "short.mp4");
	assert.equal(fitPathLength(`C:\\${"d".repeat(260)}`, "x.mp4"), null);
});

test("unique names: (1), (2)…", () => {
	const taken = new Set(["a.mp4", "a (1).mp4"]);
	assert.equal(uniqueFileName("a.mp4", (n) => taken.has(n)), "a (2).mp4");
	assert.equal(uniqueFileName("b.mp4", (n) => taken.has(n)), "b.mp4");
	assert.equal(uniqueFileName("a (1).mp4", (n) => taken.has(n)), "a (2).mp4");
	assert.deepEqual(splitExt("archive.tar"), { base: "archive", ext: ".tar" });
	assert.deepEqual(splitExt("noext"), { base: "noext", ext: "" });
});

test("folder paths and file-name templates", () => {
	assert.equal(sanitizeFolderPath("/Media//Videos/../x:y/"), "Media/Videos/xy");
	assert.equal(sanitizeFolderPath(""), "");
	assert.equal(fileNameToTemplate("My clip"), "My clip.%(ext)s");
	assert.equal(fileNameToTemplate("50% off"), "50%% off.%(ext)s");
});

test("splitArgs like a terminal, never a shell", () => {
	assert.deepEqual(splitArgs('--a 1 --b "two words" --c \'single "q"\''), ["--a", "1", "--b", "two words", "--c", 'single "q"']);
	assert.deepEqual(splitArgs('-o "C:\\My Videos\\%(title)s.%(ext)s"'), ["-o", "C:\\My Videos\\%(title)s.%(ext)s"]);
	assert.deepEqual(splitArgs('--x ""'), ["--x", ""]);
	assert.deepEqual(splitArgs("  "), []);
	assert.throws(() => splitArgs('--a "open'), /Unclosed/);
	assert.deepEqual(forbiddenArgs(["--exec=rm", "-U", "--format", "x"]), ["--exec=rm", "-U"]);
	assert.equal(displayCommand("yt-dlp", ["-f", "bv*+ba/b", "--", "https://x"]), "yt-dlp -f bv*+ba/b -- https://x");
	assert.equal(displayCommand("a", ["two words"]), 'a "two words"');
});

test("time codes: 8, 0:08, 00:00:08, 1h2m3s", () => {
	assert.equal(parseTime("8"), 8);
	assert.equal(parseTime("0:08"), 8);
	assert.equal(parseTime("00:00:08"), 8);
	assert.equal(parseTime("1:02:03"), 3723);
	assert.equal(parseTime("1:02.5"), 62.5);
	assert.equal(parseTime("1h2m3s"), 3723);
	assert.equal(parseTime("90s"), 90);
	assert.equal(parseTime("1:75"), null);
	assert.equal(parseTime("abc"), null);
	assert.equal(formatTime(8), "00:00:08");
	assert.equal(formatTime(3723.5), "01:02:03.5");
	assert.equal(sectionArg(8, 12), "*00:00:08-00:00:12");
	assert.equal(formatDuration(68), "1:08");
	assert.equal(formatDuration(3723), "1:02:03");
	assert.equal(formatDuration(undefined), "");
});

test("start/end from links", () => {
	assert.deepEqual(timesFromUrl("https://www.youtube.com/watch?v=x&t=90"), { start: 90, end: null });
	assert.deepEqual(timesFromUrl("https://youtu.be/x?t=1m30s"), { start: 90, end: null });
	assert.deepEqual(timesFromUrl("https://www.youtube.com/embed/x?start=10&end=20"), { start: 10, end: 20 });
	assert.deepEqual(timesFromUrl("https://vimeo.com/1#t=45s"), { start: 45, end: null });
	assert.deepEqual(timesFromUrl("not a url"), { start: null, end: null });
});

test("control characters are stripped, except the ones kept", () => {
	assert.equal(stripControlChars("a\u0000b\u0007c\u001fd\u007fe"), "abcde");
	assert.equal(stripControlChars("a\tb\nc\u001bd", "\t\n"), "a\tb\ncd");
	assert.equal(stripControlChars("שלום ✓"), "שלום ✓");
	assert.equal(sanitizeFileName("x\u0001y"), "xy");
});
