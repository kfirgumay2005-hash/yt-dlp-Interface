import { test } from "node:test";
import assert from "node:assert/strict";
import {
	icsBackupName,
	icsSummary,
	addHost,
	backupName,
	backupsToPrune,
	DEFAULT_WINDOWS_HOSTS,
	hostRows,
	isBlocked,
	isHostName,
	isIp,
	normalizeHostInput,
	parseHosts,
	removeHost,
	serializeHosts,
	setHostEnabled,
	validateRaw,
	wwwCounterpart,
} from "../src/core/hosts.ts";

/** The example from the brief (CRLF, like Windows). */
const BRIEF = ["# Copyright (c) 1993-2009 Microsoft Corp.", "# ...", "127.0.0.1       localhost", "::1             localhost", "", "#127.0.0.1 allmanga.to", "#127.0.0.1 youtu-chan.com", "#127.0.0.1 www.youtube.com", "127.0.0.1 music.youtube.com", ""].join("\r\n");

test("round trip is byte-identical when nothing changed", () => {
	for (const text of [BRIEF, DEFAULT_WINDOWS_HOSTS, "﻿127.0.0.1 a.com\n# x\n", "no newline at end", "", "\r\n\r\n", "  127.0.0.1\ta.com   b.com  # c  \r\n"]) {
		assert.equal(serializeHosts(parseHosts(text)), text, JSON.stringify(text));
	}
});

test("commented entries are disabled entries, not plain comments", () => {
	const rows = hostRows(parseHosts(BRIEF));
	const by = Object.fromEntries(rows.map((r) => [r.host, r]));
	assert.equal(by["www.youtube.com"].enabled, false);
	assert.equal(by["allmanga.to"].enabled, false);
	assert.equal(by["music.youtube.com"].enabled, true);
	assert.equal(by["localhost"].protected, true);
	assert.equal(by["www.youtube.com"].protected, false);
});

test("Microsoft's header examples are protected", () => {
	const rows = hostRows(parseHosts(DEFAULT_WINDOWS_HOSTS));
	assert.ok(rows.length >= 3);
	assert.ok(rows.every((r) => r.protected));
	const f = setHostEnabled(parseHosts(DEFAULT_WINDOWS_HOSTS), "rhino.acme.com", true);
	assert.equal(serializeHosts(f), DEFAULT_WINDOWS_HOSTS);
});

test("enable / disable changes only that line", () => {
	const f = setHostEnabled(parseHosts(BRIEF), "www.youtube.com", true);
	const out = serializeHosts(f);
	assert.equal(out, BRIEF.replace("#127.0.0.1 www.youtube.com", "127.0.0.1 www.youtube.com"));
	assert.ok(isBlocked(f, "www.youtube.com"));
	const off = setHostEnabled(f, "music.youtube.com", false);
	assert.ok(serializeHosts(off).includes("\r\n#127.0.0.1 music.youtube.com\r\n"));
	assert.ok(!isBlocked(off, "music.youtube.com"));
});

test("multi-host lines are split when one host changes", () => {
	const f = parseHosts("0.0.0.0 a.com b.com c.com # ads\n");
	const out = serializeHosts(setHostEnabled(f, "b.com", false));
	assert.equal(out, "0.0.0.0 a.com c.com # ads\n#0.0.0.0 b.com\n");
	assert.equal(serializeHosts(removeHost(f, "a.com")), "0.0.0.0 b.com c.com # ads\n");
	assert.equal(serializeHosts(removeHost(parseHosts("1.2.3.4 x.com\n#y\n"), "x.com")), "#y\n");
});

test("add, re-enable existing, keep line endings", () => {
	let f = addHost(parseHosts(BRIEF), "youtube.com");
	assert.ok(serializeHosts(f).endsWith("127.0.0.1 music.youtube.com\r\n127.0.0.1 youtube.com\r\n"));
	f = addHost(f, "www.youtube.com");
	assert.equal(hostRows(f).filter((r) => r.host === "www.youtube.com").length, 1, "no duplicate");
	assert.ok(isBlocked(f, "www.youtube.com"));
	const noNl = serializeHosts(addHost(parseHosts("127.0.0.1 a.com"), "b.com"));
	assert.equal(noNl, "127.0.0.1 a.com\r\n127.0.0.1 b.com\r\n");
	const empty = serializeHosts(addHost(parseHosts(""), "b.com"));
	assert.equal(empty, "127.0.0.1 b.com\r\n");
});

test("host input normalisation", () => {
	assert.equal(normalizeHostInput("[www.youtube.com](https://www.youtube.com)"), "www.youtube.com");
	assert.equal(normalizeHostInput("https://www.YouTube.com/watch?v=x"), "www.youtube.com");
	assert.equal(normalizeHostInput("youtube.com/feed"), "youtube.com");
	assert.equal(normalizeHostInput(" m.youtube.com:443 "), "m.youtube.com");
	assert.equal(normalizeHostInput("http://user:pw@a.b.c/"), "a.b.c");
	assert.equal(normalizeHostInput("example.org."), "example.org");
	assert.equal(wwwCounterpart("www.youtube.com"), "youtube.com");
	assert.equal(wwwCounterpart("youtube.com"), "www.youtube.com");
	assert.equal(wwwCounterpart("music.youtube.com"), null);
});

test("validation", () => {
	assert.ok(isIp("127.0.0.1") && isIp("0.0.0.0") && isIp("::1") && isIp("fe80::1%12") && isIp("::ffff:1.2.3.4"));
	assert.ok(!isIp("256.1.1.1") && !isIp("a.b") && !isIp("1:2:3:4:5:6:7:8:9"));
	assert.ok(isHostName("www.youtube.com") && isHostName("xn--bcher-kva.example") && isHostName("localhost"));
	assert.ok(!isHostName("-bad.com") && !isHostName("a..b") && !isHostName("1.2.3.4") && !isHostName("has space.com"));
	assert.deepEqual(validateRaw("# ok\n127.0.0.1 a.com # c\n\nnotanip a.com\n127.0.0.1\n127.0.0.1 bad_host-.com"), [
		{ line: 4, text: "notanip a.com", problem: "“notanip” is not an IP address" },
		{ line: 5, text: "127.0.0.1", problem: "no host name after the IP address" },
		{ line: 6, text: "127.0.0.1 bad_host-.com", problem: "not a valid host name: bad_host-.com" },
	]);
	assert.deepEqual(validateRaw(DEFAULT_WINDOWS_HOSTS), []);
});

test("backup names and pruning", () => {
	assert.equal(backupName(new Date(2026, 10, 3, 9, 5, 7)), "hosts-20261103-090507");
	const names = ["hosts-20261101-000000", "hosts-20261103-000000", "hosts-20261102-000000", "other.txt"];
	assert.deepEqual(backupsToPrune(names, 2), ["hosts-20261101-000000"]);
	assert.deepEqual(backupsToPrune(names, 5), []);
});

test("hosts.ics summary and backup name", () => {
	const s = icsSummary("# ICS\r\n192.168.137.1 mypc.mshome.net\r\n127.0.0.1 youtube.com www.youtube.com\r\n# 127.0.0.1 m.youtube.com\r\n", ["youtube.com", "m.youtube.com", "www.youtube.com"]);
	assert.equal(s.entries, 2);
	assert.deepEqual(s.blocked, ["youtube.com", "www.youtube.com"]);
	assert.deepEqual(icsSummary("", ["youtube.com"]), { entries: 0, blocked: [] });
	assert.equal(icsBackupName(new Date(2026, 10, 3, 9, 5, 7)), "hosts.ics-20261103-090507");
	assert.deepEqual(backupsToPrune(["hosts.ics-20261103-090507", "hosts-20261103-090507"], 0), ["hosts-20261103-090507"]);
});

test("YouTube block list leaves YouTube Music open by default", async () => {
	const { YOUTUBE_HOSTS, YOUTUBE_KNOWN_HOSTS } = await import("../src/core/hosts.ts");
	assert.ok(!YOUTUBE_HOSTS.includes("music.youtube.com"));
	assert.ok(YOUTUBE_HOSTS.includes("youtube.com") && YOUTUBE_HOSTS.includes("www.youtube.com"));
	assert.ok(YOUTUBE_KNOWN_HOSTS.includes("music.youtube.com"));
});

test("youtubeBlockState follows the button's address list", async () => {
	const { youtubeBlockState } = await import("../src/core/hosts.ts");
	const list = ["youtube.com", "www.youtube.com", "youtu.be"];
	assert.equal(youtubeBlockState(parseHosts(""), list), "open");
	assert.equal(youtubeBlockState(parseHosts("127.0.0.1 www.youtube.com\r\n"), list), "blocked");
	assert.equal(youtubeBlockState(parseHosts("127.0.0.1 youtu.be\r\n"), list), "partial");
	// Blocked addresses that aren't in the list don't count.
	assert.equal(youtubeBlockState(parseHosts("127.0.0.1 music.youtube.com\r\n"), list), "open");
	// Without youtube.com / www.youtube.com in the list, any listed address counts as blocked.
	assert.equal(youtubeBlockState(parseHosts("127.0.0.1 m.youtube.com\r\n"), ["m.youtube.com", "youtu.be"]), "blocked");
	assert.equal(youtubeBlockState(parseHosts("127.0.0.1 youtube.com\r\n"), []), "open");
});

test("withWww adds the www. twin only when missing and turned on", async () => {
	const { withWww } = await import("../src/core/hosts.ts");
	assert.deepEqual(withWww("example.com", true), ["example.com", "www.example.com"]);
	assert.deepEqual(withWww("music.youtube.com", true), ["music.youtube.com", "www.music.youtube.com"]);
	assert.deepEqual(withWww("www.example.com", true), ["www.example.com"]);
	assert.deepEqual(withWww("example.com", false), ["example.com"]);
});

test("staged entry changes apply together and drop when already true", async () => {
	const { applyPending, prunePending } = await import("../src/core/hosts.ts");
	const f = parseHosts("127.0.0.1 a.com\r\n#127.0.0.1 b.com\r\n127.0.0.1 c.com\r\n");
	const changes = new Map([
		["a.com", { kind: "enabled", enabled: false }],
		["b.com", { kind: "enabled", enabled: true }],
		["c.com", { kind: "remove" }],
	] as const);
	assert.equal(serializeHosts(applyPending(f, changes)), "#127.0.0.1 a.com\r\n127.0.0.1 b.com\r\n");
	const pruned = prunePending(f, new Map([["a.com", { kind: "enabled", enabled: true }], ["b.com", { kind: "enabled", enabled: true }], ["gone.com", { kind: "remove" }]] as const));
	assert.deepEqual([...pruned.keys()], ["b.com"]);
});

test("select all / deselect all stages every changeable entry", async () => {
	const { allSelected, stageAll } = await import("../src/core/hosts.ts");
	const f = parseHosts(DEFAULT_WINDOWS_HOSTS + "127.0.0.1 a.com\r\n#127.0.0.1 b.com\r\n#127.0.0.1 c.com\r\n");
	const rows = hostRows(f);
	const none = new Map();
	assert.equal(allSelected(rows, none), false);
	const on = stageAll(rows, new Map([["c.com", { kind: "remove" }]] as const), true);
	// a.com is already on, so it gets no change; c.com stays marked for deletion.
	assert.deepEqual([...on], [["c.com", { kind: "remove" }], ["b.com", { kind: "enabled", enabled: true }]]);
	assert.equal(allSelected(rows, on), true);
	const off = stageAll(rows, on, false);
	assert.deepEqual([...off], [["c.com", { kind: "remove" }], ["a.com", { kind: "enabled", enabled: false }]]);
	assert.equal(allSelected(rows, off), false);
	assert.equal(allSelected([], none), false);
});

test("moveItem reorders and clamps at the ends", async () => {
	const { moveItem } = await import("../src/core/hosts.ts");
	assert.deepEqual(moveItem(["a", "b", "c"], 2, -1), ["a", "c", "b"]);
	assert.deepEqual(moveItem(["a", "b", "c"], 0, 1), ["b", "a", "c"]);
	assert.deepEqual(moveItem(["a", "b", "c"], 0, -1), ["a", "b", "c"]);
	assert.deepEqual(moveItem(["a", "b", "c"], 2, 5), ["a", "b", "c"]);
	assert.deepEqual(moveItem(["a", "b", "c"], 9, 1), ["a", "b", "c"]);
});

test("fileHosts and setLineInList for picking group members", async () => {
	const { fileHosts, setLineInList } = await import("../src/core/hosts.ts");
	const f = parseHosts(DEFAULT_WINDOWS_HOSTS + "127.0.0.1 a.com b.com\r\n#127.0.0.1 a.com\r\n");
	assert.deepEqual(fileHosts(f), ["a.com", "b.com"]);
	assert.equal(setLineInList("x.com\nhttps://a.com/watch", "a.com", false), "x.com");
	assert.equal(setLineInList("x.com\n", "a.com", true), "x.com\na.com");
	assert.equal(setLineInList("a.com", "a.com", true), "a.com");
});
