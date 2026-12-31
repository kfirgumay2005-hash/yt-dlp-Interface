import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanText, cleanupRollingSrt, cutSrt, formatSrtTime, iso6392, isRolling, parseSrt, parseSrtTime, serializeSrt, srtLanguage } from "../src/core/srt.ts";
import { containerOf, embedSubtitlesArgs, gifArgs } from "../src/core/ffmpegArgs.ts";

/** Real output of yt-dlp --write-auto-subs --convert-subs srt for a YouTube video (overlapping lines). */
const OVERLAPPING = `1
00:00:00,350 --> 00:00:05,690
for dumbbell side bins Stand Tall

2
00:00:02,629 --> 00:00:07,370
holding a weight in one arm lean towards

3
00:00:05,690 --> 00:00:09,650
the side that the weight is being held

4
00:00:07,370 --> 00:00:11,929
in lowering that down as far as you can

5
00:00:09,650 --> 00:00:13,610
while imagining your entire body is
`;

/** The classic rolling form: each line scrolls up, with 10 ms flash cues in between. */
const ROLLING = `1
00:00:01,000 --> 00:00:03,000
hello everyone

2
00:00:03,000 --> 00:00:03,010
hello everyone

3
00:00:03,010 --> 00:00:05,000
hello everyone
welcome to the channel

4
00:00:05,000 --> 00:00:05,010
welcome to the channel

5
00:00:05,010 --> 00:00:07,000
welcome to the channel
today we cook <00:00:06.000><c>pasta</c>

6
00:00:07,000 --> 00:00:07,010
today we cook pasta

7
00:00:07,010 --> 00:00:09,000
today we cook pasta
with garlic
`;

const CLEAN = `1
00:00:01,000 --> 00:00:02,500
Hello.

2
00:00:03,000 --> 00:00:05,000
This is a normal subtitle
written by a person.

3
00:00:06,000 --> 00:00:08,000
Nothing overlaps here.

4
00:00:09,000 --> 00:00:10,000
The end.
`;

function noOverlap(srt: string): void {
	const cues = parseSrt(srt);
	for (let i = 1; i < cues.length; i++) assert.ok(cues[i].start >= cues[i - 1].end, `cue ${i + 1} overlaps cue ${i}`);
	for (const c of cues) {
		assert.ok(c.lines.length >= 1 && c.lines.length <= 2, "one or two lines");
		assert.ok(c.end > c.start, "positive duration");
	}
}

test("time parsing and formatting", () => {
	assert.equal(parseSrtTime("00:01:02,345"), 62_345);
	assert.equal(parseSrtTime("1:02:03.4"), 3_723_400);
	assert.equal(formatSrtTime(62_345), "00:01:02,345");
	assert.equal(formatSrtTime(3_723_400), "01:02:03,400");
});

test("cleanText strips styling and inline timestamps", () => {
	assert.equal(cleanText("today we cook <00:00:06.000><c>pasta</c>"), "today we cook pasta");
	assert.equal(cleanText("<i>quiet</i> &amp; {\\an8}loud"), "quiet & loud");
});

test("parse / serialize round trip", () => {
	const cues = parseSrt(CLEAN);
	assert.equal(cues.length, 4);
	assert.deepEqual(cues[1].lines, ["This is a normal subtitle", "written by a person."]);
	assert.deepEqual(parseSrt(serializeSrt(cues)), cues);
	assert.equal(parseSrt("﻿1\r\n00:00:01,000 --> 00:00:02,000\r\nWindows line endings\r\n").length, 1);
});

test("rolling detection", () => {
	assert.ok(isRolling(parseSrt(OVERLAPPING)));
	assert.ok(isRolling(parseSrt(ROLLING)));
	assert.ok(!isRolling(parseSrt(CLEAN)));
});

test("already clean files are left untouched", () => {
	assert.equal(cleanupRollingSrt(CLEAN), null);
});

test("classic rolling captions become clean two-line blocks without repeats", () => {
	const out = cleanupRollingSrt(ROLLING)!;
	const cues = parseSrt(out);
	const text = cues.flatMap((c) => c.lines);
	assert.deepEqual(text, ["hello everyone", "welcome to the channel", "today we cook pasta", "with garlic"]);
	assert.equal(cues.length, 2);
	assert.equal(cues[0].start, 1000);
	noOverlap(out);
});

test("overlapping auto-caption lines are merged into non-overlapping blocks", () => {
	const out = cleanupRollingSrt(OVERLAPPING)!;
	const cues = parseSrt(out);
	assert.deepEqual(cues.flatMap((c) => c.lines), [
		"for dumbbell side bins Stand Tall",
		"holding a weight in one arm lean towards",
		"the side that the weight is being held",
		"in lowering that down as far as you can",
		"while imagining your entire body is",
	]);
	assert.equal(cues.length, 3);
	noOverlap(out);
	// Idempotent: cleaning a cleaned file changes nothing.
	assert.equal(cleanupRollingSrt(out), null);
});

test("subtitle language from file name, ISO 639-2 codes", () => {
	assert.equal(srtLanguage("Video title.en.srt"), "en");
	assert.equal(srtLanguage("Video.he-IL.srt"), "he-IL");
	assert.equal(srtLanguage("Video.srt"), null);
	assert.equal(iso6392("he"), "heb");
	assert.equal(iso6392("en-US"), "eng");
	assert.equal(iso6392("xx"), "xx");
});

test("ffmpeg arguments: the known-working GIF command, subtitle embedding", () => {
	assert.deepEqual(gifArgs("clip.mp4", "output.gif", 15, 480), [
		"-hide_banner",
		"-nostdin",
		"-y",
		"-i",
		"clip.mp4",
		"-vf",
		"fps=15,scale=480:-1:flags=lanczos,split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse",
		"-loop",
		"0",
		"output.gif",
	]);
	const a = embedSubtitlesArgs("v.mp4", [{ path: "v.en.srt", lang: "en" }, { path: "v.he.srt", lang: "he" }], "out.mp4", "mp4", 1);
	assert.deepEqual(a.slice(0, 9), ["-hide_banner", "-nostdin", "-y", "-i", "v.mp4", "-i", "v.en.srt", "-i", "v.he.srt"]);
	assert.ok(a.includes("mov_text"));
	assert.equal(a[a.indexOf("-metadata:s:s:1") + 1], "language=eng");
	assert.ok(a.includes("-metadata:s:s:2"));
	assert.ok(embedSubtitlesArgs("v.mkv", [{ path: "s.srt", lang: null }], "o.mkv", "mkv").includes("srt"));
	assert.equal(containerOf("a.MP4"), "mp4");
	assert.equal(containerOf("a.webm"), "webm");
});

test("subtitles follow a cut", () => {
	const srt = "1\n00:00:05,000 --> 00:00:09,000\nA\n\n2\n00:00:10,000 --> 00:00:14,000\nB\n\n3\n00:00:30,000 --> 00:00:31,000\nC\n";
	assert.equal(cutSrt(srt, 8, 12), "1\n00:00:00,000 --> 00:00:01,000\nA\n\n2\n00:00:02,000 --> 00:00:04,000\nB\n");
	assert.match(cutSrt(srt, 20, null), /^1\n00:00:10,000 --> 00:00:11,000\nC\n$/);
	assert.equal(cutSrt(srt, 15, 20), "");
});
