import { test } from "node:test";
import assert from "node:assert/strict";
import { parseEta, parseLine, parseSize, ProgressTracker } from "../src/core/progress.ts";

test("sizes and ETA", () => {
	assert.equal(parseSize("120.50MiB"), Math.round(120.5 * 1024 * 1024));
	assert.equal(parseSize("~ 1.00GiB"), 1024 ** 3);
	assert.equal(parseSize("3.21MiB"), Math.round(3.21 * 1024 * 1024));
	assert.equal(parseSize("10KB"), 10_000);
	assert.equal(parseSize("lots"), null);
	assert.equal(parseEta("00:31"), 31);
	assert.equal(parseEta("1:02:03"), 3723);
	assert.equal(parseEta("Unknown"), null);
});

test("human progress line (the example from the brief)", () => {
	const ev = parseLine("[download]  42.3% of ~120.50MiB at 3.21MiB/s ETA 00:31");
	assert.equal(ev.type, "progress");
	if (ev.type !== "progress") return;
	assert.equal(ev.percent, 42.3);
	assert.equal(ev.total, Math.round(120.5 * 1024 * 1024));
	assert.equal(ev.speed, Math.round(3.21 * 1024 * 1024));
	assert.equal(ev.eta, 31);
});

test("human progress with fragments and 100%", () => {
	const ev = parseLine("[download]  12.0% of ~  50.00MiB at  1.00MiB/s ETA 00:44 (frag 12/80)");
	assert.ok(ev.type === "progress" && ev.fragIndex === 12 && ev.fragCount === 80);
	const done = parseLine("[download] 100% of   10.00MiB in 00:00:02 at 4.50MiB/s");
	assert.ok(done.type === "progress" && done.status === "finished" && done.percent === 100);
});

test("machine progress template", () => {
	const ev = parseLine("YTDLP_PROGRESS|downloading|5242880|10485760|NA|1048576.5|5|NA|NA");
	assert.ok(ev.type === "progress");
	if (ev.type !== "progress") return;
	assert.equal(ev.percent, 50);
	assert.equal(ev.speed, 1048576.5);
	assert.equal(ev.eta, 5);
	assert.equal(ev.fragIndex, null);
	const est = parseLine("YTDLP_PROGRESS|downloading|100|NA|400|NA|NA|3|10");
	assert.ok(est.type === "progress" && est.total === 400 && est.percent === 25 && est.fragCount === 10);
});

test("files, formats, stages, errors and warnings", () => {
	assert.deepEqual(parseLine("YTDLP_FILE:C:\\Temp\\job\\שלום.mp4"), { type: "file", path: "C:\\Temp\\job\\שלום.mp4" });
	assert.deepEqual(parseLine("YTDLP_FORMAT:137+140"), { type: "format", formatId: "137+140" });
	assert.deepEqual(parseLine('[Merger] Merging formats into "x.mp4"'), { type: "stage", state: "merging", text: "Merging video and audio" });
	assert.equal((parseLine("[ExtractAudio] Destination: x.mp3") as { state: string }).state, "postprocessing");
	assert.deepEqual(parseLine("ERROR: [youtube] x: Video unavailable"), { type: "error", text: "[youtube] x: Video unavailable" });
	assert.deepEqual(parseLine("WARNING: nsig extraction failed"), { type: "warning", text: "nsig extraction failed" });
	assert.deepEqual(parseLine("YTDLP_PP|started|Merger"), { type: "pp", status: "started", name: "Merger" });
	assert.equal(parseLine("[youtube] Extracting URL").type, "other");
});

test("tracker: two parts (video + audio), then merging", () => {
	const t = new ProgressTracker();
	t.apply(parseLine("YTDLP_FORMAT:137+140"));
	assert.equal(t.progress.parts, 2);
	t.apply(parseLine("YTDLP_PROGRESS|downloading|50|100|NA|10|5|NA|NA"));
	assert.equal(t.overallPercent(), 25);
	assert.match(t.progress.stage, /video \(1 of 2\)/);
	t.apply(parseLine("YTDLP_PROGRESS|finished|100|100|NA|NA|NA|NA|NA"));
	t.apply(parseLine("YTDLP_PROGRESS|downloading|10|100|NA|10|5|NA|NA"));
	assert.equal(t.progress.part, 2);
	assert.equal(t.overallPercent(), 55);
	t.apply(parseLine("YTDLP_PP|started|Merger"));
	assert.equal(t.state, "merging");
	assert.equal(t.progress.stage, "Merging video and audio");
	t.apply(parseLine("YTDLP_FILE:C:\\a.mp4"));
	t.apply(parseLine("YTDLP_FILE:C:\\a.mp4"));
	assert.deepEqual(t.files, ["C:\\a.mp4"]);
});
