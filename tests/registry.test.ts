import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_SETTINGS } from "../src/core/settings.ts";
import { CATEGORY_ORDER } from "../src/settings/categories.ts";
import { ALL_SETTINGS } from "../src/settings/definitions/index.ts";
import { validateRegistry, visibleDefs } from "../src/settings/registry.ts";
import { ALL_TUTORIALS } from "../src/tutorial/tutorials/index.ts";

/** Tool names are lowercase by design and may start a setting name. */
const BRAND = /^(yt-dlp|ffmpeg|ffprobe|deno)\b/;

test("every settings key is registered exactly once (search index in sync)", () => {
	const registered = ALL_SETTINGS.flatMap((d) => d.keys);
	for (const key of Object.keys(DEFAULT_SETTINGS)) {
		assert.equal(registered.filter((k) => k === key).length, 1, `setting "${key}" must be registered exactly once`);
	}
});

test("setting ids are unique and categories valid", () => {
	validateRegistry(ALL_SETTINGS);
	assert.throws(() => validateRegistry([...ALL_SETTINGS, ALL_SETTINGS[0]]), /Duplicate setting id/);
	for (const d of ALL_SETTINGS) {
		assert.ok(CATEGORY_ORDER.includes(d.category), `${d.id}: unknown category ${d.category}`);
		assert.ok(d.name.trim().length > 0 && d.desc.trim().length > 0, `${d.id}: needs a name and description`);
		assert.ok(BRAND.test(d.name) || d.name[0] === d.name[0].toUpperCase(), `${d.id}: names start with a capital (sentence case)`);
	}
});

test("platform filtering", () => {
	const fake = [{ ...ALL_SETTINGS[0], id: "win-only", platforms: ["win32"] }];
	assert.equal(visibleDefs(fake, "darwin").length, 0);
	assert.equal(visibleDefs(fake, "win32").length, 1);
});

test("tutorials: unique ids, positive versions, non-empty steps, exactly one first-run tutorial", () => {
	const ids = new Set<string>();
	for (const t of ALL_TUTORIALS) {
		assert.ok(!ids.has(t.id), `duplicate tutorial ${t.id}`);
		ids.add(t.id);
		assert.ok(t.version >= 1);
		assert.ok(t.steps.length > 0);
		for (const s of t.steps) assert.ok(s.title && s.body, `${t.id}: every step needs a title and body`);
	}
	assert.equal(ALL_TUTORIALS.filter((t) => t.firstRun).length, 1);
});
