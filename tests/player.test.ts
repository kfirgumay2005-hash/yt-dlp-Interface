import { test } from "node:test";
import assert from "node:assert/strict";
import { OFFLINE_TEMPLATE, offlineFormat } from "../src/core/args.ts";
import { parseOfflineBlock, renderOfflineBlock, splitOfflineFiles } from "../src/core/offlineBlock.ts";
import { parseStreamOutput, playerFormat } from "../src/player/streams.ts";
import { playerLink } from "../src/player/render.ts";

test("offline block round trip and wikilink paths", () => {
	const b = { title: "My: video", video: "attachments/x.video.mp4", audio: "attachments/x.audio.m4a", source: "https://www.youtube.com/watch?v=abcdefghijk" };
	const text = renderOfflineBlock(b);
	assert.equal(text, "```yt-dlp-offline\ntitle: My: video\nvideo: attachments/x.video.mp4\naudio: attachments/x.audio.m4a\nsource: https://www.youtube.com/watch?v=abcdefghijk\n```");
	assert.deepEqual(parseOfflineBlock(text.split("\n").slice(1, -1).join("\n")), b);
	assert.equal(parseOfflineBlock("video: ![[a.video.mp4]]\naudio: [[b.m4a|x]]\nstart: 12").video, "a.video.mp4");
	assert.equal(parseOfflineBlock("audio: [[b.m4a|x]]").audio, "b.m4a");
	assert.equal(parseOfflineBlock("start: 12\nend: x").start, 12);
});

test("offline files are told apart", () => {
	assert.deepEqual(splitOfflineFiles(["A/t.audio.m4a", "A/t.video.mp4"]), { video: "A/t.video.mp4", audio: "A/t.audio.m4a" });
	assert.deepEqual(splitOfflineFiles(["t.mp4"]), { video: "t.mp4", audio: undefined });
});

test("offline download format: two separate files, no merge", () => {
	assert.equal(offlineFormat(720), "bv*[height<=720][ext=mp4]/bv*[height<=720],ba[ext=m4a]/ba");
	assert.equal(OFFLINE_TEMPLATE, "%(title)s%(height&.video|.audio)s.%(ext)s");
});

test("player stream format and output parsing", () => {
	assert.match(playerFormat(720), /^bv\*\[height<=720\]\[protocol=https\]/);
	const out = "TITLE:Dumbbell Side Bends\nHEIGHT:480\nHEIGHTS:27,45,144,480,360\nhttps://a.googlevideo.com/v?expire=1\nhttps://a.googlevideo.com/a?expire=1\n";
	assert.deepEqual(parseStreamOutput(out), {
		title: "Dumbbell Side Bends",
		urls: ["https://a.googlevideo.com/v?expire=1", "https://a.googlevideo.com/a?expire=1"],
		height: 480,
		heights: [480, 360, 144, 45, 27],
	});
});

test("which lines become players", () => {
	assert.equal(playerLink("https://youtu.be/BDXhn8ta3Vo")?.url, "https://youtu.be/BDXhn8ta3Vo");
	assert.equal(playerLink("  ![My caption](https://www.youtube.com/watch?v=BDXhn8ta3Vo)  ")?.caption, "My caption");
	assert.equal(playerLink("<https://www.youtube.com/watch?v=BDXhn8ta3Vo>")?.url, "https://www.youtube.com/watch?v=BDXhn8ta3Vo");
	assert.equal(playerLink("see https://youtu.be/BDXhn8ta3Vo"), null, "not alone on the line");
	assert.equal(playerLink("[named](https://youtu.be/BDXhn8ta3Vo)"), null, "a named link stays a link");
	assert.equal(playerLink("https://www.youtube.com/playlist?list=PL1"), null);
	assert.equal(playerLink("https://vimeo.com/1"), null);
});
