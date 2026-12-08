import { test } from "node:test";
import assert from "node:assert/strict";
import {
	DEFAULT_SETTINGS,
	exportSettingsJson,
	importSettingsJson,
	loadPersisted,
	mergeWithDefaults,
	resetKeys,
} from "../src/core/settings.ts";

test("loadPersisted fills defaults for empty / garbage data", () => {
	for (const raw of [null, undefined, 42, "x", [], {}]) {
		const d = loadPersisted(raw);
		assert.deepEqual(d.settings, DEFAULT_SETTINGS);
		assert.equal(d.state.firstRunDone, false);
		assert.deepEqual(d.state.tutorials, { completed: {}, known: {} });
	}
});

test("loadPersisted keeps valid values and drops wrong types / unknown keys", () => {
	const d = loadPersisted({
		settings: { ytDlpPath: "C:\\y.exe", debugLogging: "yes", bogus: 1 },
		state: {
			firstRunDone: true,
			tutorials: { completed: { welcome: 1 }, known: { welcome: 1 }, resume: { id: "welcome", step: 2 } },
			tools: { "yt-dlp": { found: true, checkedAt: 5 } },
		},
	});
	assert.equal(d.settings.ytDlpPath, "C:\\y.exe");
	assert.equal(d.settings.debugLogging, false);
	assert.ok(!("bogus" in d.settings));
	assert.equal(d.state.firstRunDone, true);
	assert.deepEqual(d.state.tutorials.completed, { welcome: 1 });
	assert.deepEqual(d.state.tutorials.resume, { id: "welcome", step: 2 });
	assert.equal(d.state.tools["yt-dlp"]?.found, true);
});

test("mergeWithDefaults does not share references with defaults", () => {
	const defaults = { list: [1, 2], nested: { a: 1 } };
	const m = mergeWithDefaults(defaults, {});
	m.list.push(3);
	m.nested.a = 9;
	assert.deepEqual(defaults, { list: [1, 2], nested: { a: 1 } });
});

test("resetKeys resets only the given keys", () => {
	const s = { ...DEFAULT_SETTINGS, ytDlpPath: "x", debugLogging: true };
	const r = resetKeys(s, ["ytDlpPath"]);
	assert.equal(r.ytDlpPath, "");
	assert.equal(r.debugLogging, true);
	assert.equal(s.ytDlpPath, "x");
});

test("export / import round trip", () => {
	const s = { ...DEFAULT_SETTINGS, ffmpegPath: "C:\\ff\\ffmpeg.exe", showNewFeatureTutorials: false };
	const r = importSettingsJson(exportSettingsJson(s, "0.1.0"));
	assert.deepEqual(r.settings, s);
	assert.deepEqual(r.ignored, []);
});

test("import rejects foreign JSON and reports ignored keys", () => {
	assert.throws(() => importSettingsJson("{nope"), /not valid JSON/);
	assert.throws(() => importSettingsJson('{"a":1}'), /not a yt-dlp interface settings export/);
	const r = importSettingsJson(JSON.stringify({ kind: "ytdlpinterface-settings", settings: { denoPath: "d", future: 1, debugLogging: "no" } }));
	assert.equal(r.settings.denoPath, "d");
	assert.equal(r.settings.debugLogging, false);
	assert.deepEqual(r.ignored.sort(), ["debugLogging", "future"]);
});

import { sanitizeSettings } from "../src/core/settings.ts";

test("sanitizeSettings resets bad enum values and clamps numbers", () => {
	const s = sanitizeSettings({ ...DEFAULT_SETTINGS, engine: "weird" as never, ytDlpChannel: "nightly", updateCheckIntervalHours: 99999 });
	assert.equal(s.engine, "binary");
	assert.equal(s.ytDlpChannel, "nightly");
	assert.equal(s.updateCheckIntervalHours, 720);
	assert.equal(sanitizeSettings({ ...DEFAULT_SETTINGS, updateCheckIntervalHours: Number.NaN }).updateCheckIntervalHours, 24);
});

test("music.youtube.com is taken out of a saved YouTube group once", async () => {
	const { loadPersisted } = await import("../src/core/settings.ts");
	const old = { settings: { hostGroups: [{ name: "YouTube", hosts: ["youtube.com", "music.youtube.com"] }, { name: "Music", hosts: ["music.youtube.com"] }] }, state: {} };
	const a = loadPersisted(old);
	assert.deepEqual(a.settings.hostGroups[0].hosts, ["youtube.com"]);
	assert.deepEqual(a.settings.hostGroups[1].hosts, ["music.youtube.com"]);
	assert.equal(a.state.youtubeMusicMigrated, true);
	// Added back by the user after the migration: kept.
	const b = loadPersisted({ settings: old.settings, state: { youtubeMusicMigrated: true } });
	assert.deepEqual(b.settings.hostGroups[0].hosts, ["youtube.com", "music.youtube.com"]);
	// Fresh install: the default group has no YouTube Music.
	assert.ok(!loadPersisted({}).settings.hostGroups[0].hosts.includes("music.youtube.com"));
});
