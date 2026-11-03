import { test } from "node:test";
import assert from "node:assert/strict";
import { Logger, formatLogEntry } from "../src/core/log.ts";

test("logger caps entries and drops debug unless enabled", () => {
	const l = new Logger(3);
	l.debug("hidden");
	l.info("a");
	l.warn("b");
	l.info("c");
	l.info("d");
	assert.deepEqual(
		l.getEntries().map((e) => e.message),
		["b", "c", "d"],
	);
	l.debugEnabled = true;
	const origDebug = console.debug;
	console.debug = () => {};
	try {
		l.debug("shown", { x: 1 });
	} finally {
		console.debug = origDebug;
	}
	assert.equal(l.getEntries().at(-1)?.message, "shown");
	assert.match(l.getEntries().at(-1)?.detail ?? "", /"x": 1/);
});

test("subscribers get entries and null on clear", () => {
	const l = new Logger();
	const got: Array<string | null> = [];
	const unsub = l.subscribe((e) => got.push(e ? e.message : null));
	l.info("x");
	l.clear();
	unsub();
	l.info("y");
	assert.deepEqual(got, ["x", null]);
});

test("formatLogEntry", () => {
	const s = formatLogEntry({ time: new Date(2026, 0, 2, 3, 4, 5, 6).getTime(), level: "info", message: "hi", detail: "d" });
	assert.equal(s, "03:04:05.006 INFO  hi\nd");
});
