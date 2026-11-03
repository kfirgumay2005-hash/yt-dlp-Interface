import { test } from "node:test";
import assert from "node:assert/strict";
import { findRanges, highlightSegments, mergeRanges, searchSettings, tokenize } from "../src/core/settingsSearch.ts";

const S = [
	{ id: "proxy", category: "network", name: "Proxy", desc: "Route downloads through a proxy server.", keywords: ["http", "socks"] },
	{ id: "mp3", category: "presets", name: "MP3 high quality", desc: "Audio only.", keywords: ["music", "audio"] },
	{ id: "ytDlpPath", category: "tools", name: "yt-dlp executable", desc: "Use your own yt-dlp.", keywords: ["path", "exe"] },
	{ id: "hosts", category: "hosts", name: "Hosts file backups", desc: "Keep the last N backups.", keywords: ["restore"] },
	{ id: "srt", category: "subtitles", name: "Subtitle format", desc: "SRT files.", keywords: ["captions"] },
];
const ORDER = ["tools", "presets", "subtitles", "network", "hosts"];
const NAMES = { tools: "Tools", presets: "Presets", subtitles: "Subtitles", network: "Network", hosts: "Hosts file" };
const ids = (q: string) => searchSettings(S, q, ORDER, NAMES).flatMap((g) => g.matches.map((m) => m.setting.id));

test("tokenize", () => {
	assert.deepEqual(tokenize("  Proxy  SERVER "), ["proxy", "server"]);
	assert.deepEqual(tokenize("   "), []);
});

test("empty query returns nothing (category view is shown instead)", () => {
	assert.deepEqual(searchSettings(S, "  ", ORDER, NAMES), []);
});

test("matches name, description and keywords, case-insensitive, partial", () => {
	assert.deepEqual(ids("PROX"), ["proxy"]);
	assert.deepEqual(ids("mp3"), ["mp3"]);
	assert.deepEqual(ids("srt"), ["srt"]);
	assert.deepEqual(ids("music"), ["mp3"]);
	assert.deepEqual(ids("hosts"), ["hosts"]);
});

test("category name counts as searchable text", () => {
	const r = searchSettings(S, "network", ORDER, NAMES);
	assert.deepEqual(
		r.map((g) => g.category),
		["network"],
	);
});

test("every word must match; results grouped in category order", () => {
	assert.deepEqual(searchSettings(S, "proxy music", ORDER, NAMES), []);
	const r = searchSettings(S, "e", ORDER, NAMES);
	const cats = r.map((g) => g.category);
	assert.deepEqual(cats, ORDER.filter((c) => cats.includes(c)));
	assert.equal(r[0].category, "tools");
});

test("highlight ranges and keyword hints", () => {
	const [g] = searchSettings(S, "exe", ORDER, NAMES);
	const m = g.matches[0];
	assert.deepEqual(m.nameRanges, [{ start: 7, end: 10 }]);
	assert.deepEqual(m.matchedKeywords, ["exe"]);
	const [g2] = searchSettings(S, "restore", ORDER, NAMES);
	assert.deepEqual(g2.matches[0].nameRanges, []);
	assert.deepEqual(g2.matches[0].matchedKeywords, ["restore"]);
});

test("findRanges merges overlaps; highlightSegments splits text", () => {
	assert.deepEqual(findRanges("aaaa", ["aa"]), [{ start: 0, end: 4 }]);
	assert.deepEqual(
		mergeRanges([
			{ start: 5, end: 7 },
			{ start: 0, end: 2 },
			{ start: 1, end: 3 },
		]),
		[
			{ start: 0, end: 3 },
			{ start: 5, end: 7 },
		],
	);
	assert.deepEqual(highlightSegments("Proxy server", findRanges("Proxy server", ["prox", "serv"])), [
		{ text: "Prox", hit: true },
		{ text: "y ", hit: false },
		{ text: "serv", hit: true },
		{ text: "er", hit: false },
	]);
});
