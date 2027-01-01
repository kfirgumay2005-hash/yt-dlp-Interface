import { test } from "node:test";
import assert from "node:assert/strict";
import { commonTargets, convertArgs, formatById, isNoOp, mediaKind, outputDuration, outputName, parseConvertProgress, parseProbe, targetsFor, type ConvertOptions, type ProbeInfo } from "../src/core/convert.ts";

const H264: ProbeInfo = { duration: 60, videoCodec: "h264", audioCodec: "aac", audioChannels: 2, coverIndex: null, subtitles: [] };
const opts = (id: string, extra: Partial<ConvertOptions> = {}): ConvertOptions => ({ target: formatById(id)!, quality: "high", range: null, info: H264, gif: { fps: 15, width: 480 }, ...extra });
const opt = (a: string[], name: string) => (a.includes(name) ? a[a.indexOf(name) + 1] : undefined);
const ids = (file: string) => targetsFor(file).map((t) => t.id);

test("file kinds and what they can become", () => {
	assert.equal(mediaKind("C:\\a\\Song.MP3"), "audio");
	assert.equal(mediaKind("note.md"), null);
	assert.deepEqual(targetsFor("note.md"), []);
	for (const t of ["mp3", "wav", "gif", "jpg", "mkv"]) assert.ok(ids("a.mp4").includes(t), t);
	assert.ok(!ids("a.mp4").includes("srt"));
	assert.ok(ids("a.mp3").includes("mp4") && ids("a.mp3").includes("flac") && !ids("a.mp3").includes("gif"));
	assert.ok(ids("a.gif").includes("mp4") && !ids("a.png").includes("mp4"));
	assert.deepEqual(ids("a.srt"), ["srt", "vtt", "ass"]);
	assert.deepEqual(commonTargets(["a.mp4", "a.srt"]), []);
	assert.ok(commonTargets(["a.mp4", "b.mp3"]).every((t) => t.kind !== "image"));
});

test("MP4 to MP3 re-encodes, MP4 to M4A copies the sound", () => {
	const mp3 = convertArgs("in.mp4", "out.mp3", opts("mp3"));
	assert.equal(opt(mp3, "-c:a"), "libmp3lame");
	assert.equal(mp3.at(-1), "out.mp3");
	assert.equal(opt(convertArgs("in.mp4", "out.m4a", opts("m4a")), "-c:a"), "copy");
	assert.equal(opt(convertArgs("in.mp4", "out.m4a", opts("m4a", { info: null })), "-c:a"), "aac");
});

test("MP3 to MP4 gets a picture: cover art, or black", () => {
	const info = { ...H264, videoCodec: null, audioCodec: "mp3" };
	const black = convertArgs("in.mp3", "out.mp4", opts("mp4", { info }));
	assert.equal(opt(black, "-filter_complex"), "[1:v]format=yuv420p[v]");
	assert.ok(black.includes("60"), "stops with the sound");
	assert.match(opt(convertArgs("in.mp3", "out.mp4", opts("mp4", { info: { ...info, coverIndex: 1 } })), "-filter_complex")!, /^\[0:1\]/);
});

test("compatible streams are copied only for a whole file at best quality", () => {
	assert.equal(opt(convertArgs("a.mkv", "a.mp4", opts("mp4")), "-c:v"), "copy");
	assert.equal(opt(convertArgs("a.mkv", "a.mp4", opts("mp4", { quality: "small" })), "-c:v"), "libx264");
	const cut = convertArgs("a.mkv", "a.mp4", opts("mp4", { range: { start: 5, end: 12.5 } }));
	assert.equal(opt(cut, "-c:v"), "libx264");
	assert.equal(opt(cut, "-ss"), "5");
	assert.equal(opt(cut, "-t"), "7.5");
	assert.ok(cut.indexOf("-ss") < cut.indexOf("-i"));
	// Also on the output, or the chapters after the cut stay in the file.
	assert.ok(cut.lastIndexOf("-t") > cut.indexOf("-i"));
	assert.equal(cut[cut.lastIndexOf("-t") + 1], "7.5");
	const open = convertArgs("a.mp3", "a.mp3", opts("mp3", { range: { start: 5, end: null } }));
	assert.ok(open.includes("-ss") && !open.includes("-t"));
});

test("no-op, names, progress and length", () => {
	assert.ok(isNoOp("a.mp3", { target: formatById("mp3")!, quality: "high", range: null }));
	assert.ok(!isNoOp("a.mp3", { target: formatById("mp3")!, quality: "high", range: { start: 1, end: null } }));
	assert.equal(outputName("שיר.v2.mp4", formatById("mp3")!, null), "שיר.v2.mp3");
	assert.equal(outputName("a.mp3", formatById("mp3")!, { start: 1, end: 2 }), "a (cut).mp3");
	assert.equal(parseConvertProgress("out_time_us=2500000"), 2.5);
	assert.equal(parseConvertProgress("out_time_us=N/A"), null);
	assert.equal(outputDuration(H264, { start: 50, end: 100 }), 10);
	assert.equal(outputDuration(null, { start: 5, end: null }), null);
});

test("probe: cover art isn't a video stream", () => {
	const p = parseProbe({
		format: { duration: "12.5" },
		streams: [
			{ index: 0, codec_type: "audio", codec_name: "mp3", channels: 2 },
			{ index: 1, codec_type: "video", codec_name: "png", disposition: { attached_pic: 1 } },
		],
	});
	assert.deepEqual(p, { duration: 12.5, videoCodec: null, audioCodec: "mp3", audioChannels: 2, coverIndex: 1, subtitles: [] });
	assert.equal(parseProbe(null).duration, null);
});
