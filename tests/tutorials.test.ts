import { test } from "node:test";
import assert from "node:assert/strict";
import { CATEGORY_ORDER } from "../src/settings/categories.ts";
import { ALL_SETTINGS } from "../src/settings/definitions/index.ts";
import { ALL_TUTORIALS } from "../src/tutorial/tutorials/index.ts";

/** Every tutorial the brief asks for, by title. */
const REQUIRED = [
	"Welcome & setup",
	"Your first download",
	"Right-click downloads & destinations",
	"Clips and GIFs",
	"Convert and cut files",
	"Series & playlists",
	"Subtitles",
	"Search & library",
	"Updates",
	"Hosts file: block / unblock YouTube",
	"Settings search",
	"In-note player & offline copies",
];

const TABS = ["download", "search", "convert", "queue", "library", "hosts", "log"];

test("all required tutorials ship", () => {
	const titles = ALL_TUTORIALS.map((t) => t.title);
	for (const r of REQUIRED) assert.ok(titles.includes(r), `missing tutorial: ${r}`);
});

test("every tutorial target points at something that exists", () => {
	const settingIds = new Set(ALL_SETTINGS.map((s) => s.id));
	for (const t of ALL_TUTORIALS) {
		t.steps.forEach((s, i) => {
			if (typeof s.target !== "string") return;
			const where = `${t.id} step ${i + 1}`;
			for (const m of s.target.matchAll(/data-ytdlp-setting="([^"]+)"/g)) assert.ok(settingIds.has(m[1]), `${where}: unknown setting ${m[1]}`);
			for (const m of s.target.matchAll(/data-ytdlp-category-nav="([^"]+)"/g)) assert.ok(CATEGORY_ORDER.includes(m[1] as never), `${where}: unknown category ${m[1]}`);
			for (const m of s.target.matchAll(/data-ytdlp-tab="([^"]+)"/g)) assert.ok(TABS.includes(m[1]), `${where}: unknown tab ${m[1]}`);
		});
	}
});

test("steps opening settings at a category point at settings in that category", () => {
	const byId = new Map(ALL_SETTINGS.map((s) => [s.id, s.category]));
	for (const t of ALL_TUTORIALS) {
		for (const s of t.steps) {
			if (typeof s.target !== "string" || !s.prepare) continue;
			const src = s.prepare.toString();
			const cat = src.match(/category:\s*"([a-z]+)"/)?.[1];
			const id = s.target.match(/data-ytdlp-setting="([^"]+)"/)?.[1];
			if (cat && id) assert.equal(byId.get(id), cat, `${t.id}: ${id} isn't in ${cat}`);
		}
	}
});

test("bodies are short (one or two sentences-ish) and in sentence case", () => {
	for (const t of ALL_TUTORIALS) {
		for (const s of t.steps) {
			assert.ok(s.body.length <= 420, `${t.id}: “${s.title}” is too long (${s.body.length})`);
			assert.equal(s.title[0], s.title[0].toUpperCase(), `${t.id}: titles start with a capital`);
		}
	}
});
