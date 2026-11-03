import { test } from "node:test";
import assert from "node:assert/strict";
import { extractUrls, findLinks, linkAt, matchesSite, parseYouTube, trimUrl, DEFAULT_VIDEO_SITES } from "../src/core/urls.ts";

test("find raw URLs, Markdown links, embeds and <angle> links", () => {
	const t = "See https://youtu.be/BDXhn8ta3Vo, then [talk](https://www.youtube.com/watch?v=abcdefghijk&t=30) and ![](https://vimeo.com/123) or <https://x.com/a/status/1>.";
	const links = findLinks(t);
	assert.deepEqual(
		links.map((l) => [l.kind, l.url]),
		[
			["raw", "https://youtu.be/BDXhn8ta3Vo"],
			["markdown", "https://www.youtube.com/watch?v=abcdefghijk&t=30"],
			["embed", "https://vimeo.com/123"],
			["angle", "https://x.com/a/status/1"],
		],
	);
	assert.equal(links[1].text, "talk");
	assert.equal(t.slice(links[1].start, links[1].end), "[talk](https://www.youtube.com/watch?v=abcdefghijk&t=30)");
});

test("trailing punctuation and balanced parentheses", () => {
	assert.equal(trimUrl("https://a.com/x)."), "https://a.com/x");
	assert.equal(trimUrl("https://en.wikipedia.org/wiki/Foo_(bar)"), "https://en.wikipedia.org/wiki/Foo_(bar)");
	assert.deepEqual(extractUrls("(https://en.wikipedia.org/wiki/Foo_(bar))"), ["https://en.wikipedia.org/wiki/Foo_(bar)"]);
});

test("extractUrls: one per line, de-duplicated", () => {
	assert.deepEqual(extractUrls("https://a.com/1\nhttps://a.com/2\n\nhttps://a.com/1\nnot a link"), ["https://a.com/1", "https://a.com/2"]);
});

test("link under the cursor", () => {
	const line = "a [b](https://youtu.be/BDXhn8ta3Vo) c https://vimeo.com/1";
	assert.equal(linkAt(line, 5)?.url, "https://youtu.be/BDXhn8ta3Vo");
	assert.equal(linkAt(line, 45)?.url, "https://vimeo.com/1");
	assert.equal(linkAt(line, 0), null);
});

test("all YouTube URL forms", () => {
	const v = "BDXhn8ta3Vo";
	assert.deepEqual(parseYouTube(`https://www.youtube.com/watch?v=${v}`), { videoId: v, playlistId: undefined, kind: "watch", start: undefined, end: undefined });
	assert.equal(parseYouTube(`https://youtu.be/${v}?t=42`)?.start, 42);
	assert.equal(parseYouTube(`https://youtube.com/shorts/${v}`)?.kind, "short");
	assert.equal(parseYouTube(`https://www.youtube.com/live/${v}`)?.videoId, v);
	assert.equal(parseYouTube(`https://www.youtube-nocookie.com/embed/${v}?start=5&end=9`)?.end, 9);
	assert.equal(parseYouTube(`https://music.youtube.com/watch?v=${v}&list=RDx`)?.playlistId, "RDx");
	assert.equal(parseYouTube(`https://m.youtube.com/watch?v=${v}&t=1h2m3s`)?.start, 3723);
	assert.equal(parseYouTube("https://www.youtube.com/playlist?list=PL123")?.kind, "playlist");
	assert.equal(parseYouTube("https://www.youtube.com/@channel")?.kind, "channel");
	assert.equal(parseYouTube("https://vimeo.com/1"), null);
});

test("known video sites", () => {
	assert.ok(matchesSite("https://m.youtube.com/watch?v=x", DEFAULT_VIDEO_SITES));
	assert.ok(matchesSite("https://www.tiktok.com/@a/video/1", DEFAULT_VIDEO_SITES));
	assert.ok(!matchesSite("https://notyoutube.com/x", ["youtube.com"]));
	assert.ok(!matchesSite("https://example.com", DEFAULT_VIDEO_SITES));
	assert.ok(matchesSite("https://a.b.example.org/x", ["*.example.org"]));
});
