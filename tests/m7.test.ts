import { test } from "node:test";
import assert from "node:assert/strict";
import { applyTitles, findTitleTargets } from "../src/core/fillTitles.ts";
import { parseItemRange } from "../src/core/range.ts";

test("item ranges", () => {
	assert.deepEqual(parseItemRange("", 4), [1, 2, 3, 4]);
	assert.deepEqual(parseItemRange("1-3,8", 10), [1, 2, 3, 8]);
	assert.deepEqual(parseItemRange("8-", 10), [8, 9, 10]);
	assert.deepEqual(parseItemRange("-2", 10), [1, 2]);
	assert.deepEqual(parseItemRange("3,1,3", 5), [3, 1]);
	assert.deepEqual(parseItemRange("5-3", 5), [5, 4, 3]);
	assert.deepEqual(parseItemRange(" 2 : 4 ", 9), [2, 3, 4]);
	assert.deepEqual(parseItemRange("20", 3), []);
	assert.throws(() => parseItemRange("a-b", 3), /valid/);
});

const DOC = `---
url: https://www.youtube.com/watch?v=aaaaaaaaaaa
---
Bare: https://youtu.be/bbbbbbbbbbb
Placeholder: [video](https://www.youtube.com/watch?v=ccccccccccc)
Empty: [](https://www.youtube.com/watch?v=ddddddddddd)
Named: [My favourite](https://www.youtube.com/watch?v=eeeeeeeeeee)
Embed: ![](https://www.youtube.com/watch?v=fffffffffff)
Not YouTube: https://vimeo.com/123
Inline: \`https://youtu.be/ggggggggggg\`
\`\`\`
https://youtu.be/hhhhhhhhhhh
\`\`\`
Playlist: https://www.youtube.com/playlist?list=PL1
`;

test("finds only bare / placeholder YouTube video links outside code and properties", () => {
	const t = findTitleTargets(DOC).map((x) => x.url);
	assert.deepEqual(t, ["https://youtu.be/bbbbbbbbbbb", "https://www.youtube.com/watch?v=ccccccccccc", "https://www.youtube.com/watch?v=ddddddddddd"]);
});

test("applies titles and escapes brackets", () => {
	const targets = findTitleTargets(DOC);
	const titles = new Map([
		["https://youtu.be/bbbbbbbbbbb", "Song [Live]"],
		["https://www.youtube.com/watch?v=ccccccccccc", "Second"],
	]);
	const { doc, changed } = applyTitles(DOC, targets, titles);
	assert.equal(changed, 2);
	assert.match(doc, /Bare: \[Song \\\[Live\\\]\]\(https:\/\/youtu\.be\/bbbbbbbbbbb\)/);
	assert.match(doc, /Placeholder: \[Second\]\(https:\/\/www\.youtube\.com\/watch\?v=ccccccccccc\)/);
	assert.match(doc, /Empty: \[\]\(https:\/\/www\.youtube\.com\/watch\?v=ddddddddddd\)/, "no title found: unchanged");
	assert.match(doc, /Named: \[My favourite\]/);
});

import { addToLibrary, filterLibrary, kindOfFile, pruneLibrary, renameInLibrary, restoreLibrary, type LibraryItem } from "../src/core/library.ts";
import { numberEpisodes, seriesDestination } from "../src/ui/view/series.ts";
import { searchTarget } from "../src/download/search.ts";

const item = (id: string, path: string, t: number, extra: Partial<LibraryItem> = {}): LibraryItem => ({ id, path, external: false, title: id, url: "u", kind: kindOfFile(path), downloadedAt: t, ...extra });

test("library: add, rename, prune, filter, restore", () => {
	let lib = addToLibrary([], [item("a", "Media/a.mp4", 1)]);
	lib = addToLibrary(lib, [item("b", "Media/b.mp3", 2), item("a2", "Media/a.mp4", 3)]);
	assert.deepEqual(lib.map((i) => i.id), ["a2", "b"], "newest first, same path replaced");
	lib = renameInLibrary(lib, "Media/b.mp3", "Music/b.mp3");
	assert.equal(lib[1].path, "Music/b.mp3");
	assert.deepEqual(filterLibrary(lib, "", "audio").map((i) => i.id), ["b"]);
	assert.deepEqual(filterLibrary(lib, "MUSIC", "all").map((i) => i.id), ["b"]);
	const p = pruneLibrary(lib, (i) => i.id !== "b");
	assert.equal(p.removed, 1);
	assert.equal(restoreLibrary([{ id: 1 }, item("x", "x.gif", 1)]).length, 1);
	assert.equal(kindOfFile("a.GIF"), "image");
	assert.equal(kindOfFile("a.en.srt"), "text");
});

test("series: numbering and folders", () => {
	assert.deepEqual(numberEpisodes(["a", "b", "c"], 4), [
		{ url: "a", episode: 4 },
		{ url: "b", episode: 5 },
		{ url: "c", episode: 6 },
	]);
	assert.deepEqual(seriesDestination("default", "Series", "My: Show"), { kind: "vault", folder: "Series/My - Show" });
	assert.deepEqual(seriesDestination({ kind: "vault", folder: "TV" }, "Series", "X"), { kind: "vault", folder: "TV/X" });
	const ext = seriesDestination({ kind: "external", path: "D:\\Shows" }, "Series", "X") as { path: string };
	assert.equal(ext.path.replace(/\\/g, "/"), "D:/Shows/X");
});

test("search targets", () => {
	assert.equal(searchTarget("cats & dogs", "relevance", 20), "ytsearch20:cats & dogs");
	assert.equal(searchTarget("cats & dogs", "week", 20), "https://www.youtube.com/results?search_query=cats+%26+dogs&sp=EgIIAw%3D%3D");
});
