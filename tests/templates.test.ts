import { test } from "node:test";
import assert from "node:assert/strict";
import {
	appendBlock,
	DEFAULT_INSERT_TEMPLATE,
	DEFAULT_NOTE_TEMPLATE,
	escapeLinkText,
	escapeLinkUrl,
	insertAt,
	isoDate,
	linkSafeVars,
	renderTemplate,
	replaceNearest,
	yamlString,
	type TemplateVars,
} from "../src/core/templates.ts";

const vars: TemplateVars = {
	embed: "![[Media/video.mp4]]",
	title: 'A [great] "video"',
	url: "https://www.youtube.com/watch?v=x",
	channel: "Chan",
	date: "2026-11-03",
	duration: "3:33",
	file: "Media/video.mp4",
	link: "[[Media/video.mp4]]",
	preset: "MP4",
};

test("default insert template", () => {
	assert.equal(renderTemplate(DEFAULT_INSERT_TEMPLATE, linkSafeVars(vars)), '![[Media/video.mp4]]\nSource: [A \\[great\\] "video"](https://www.youtube.com/watch?v=x)');
});

test("unknown variables stay, spacing and case are tolerated", () => {
	assert.equal(renderTemplate("{{ Title }} {{nope}}", vars), 'A [great] "video" {{nope}}');
});

test("note template: YAML-safe values", () => {
	const out = renderTemplate(DEFAULT_NOTE_TEMPLATE, { ...linkSafeVars(vars), title_yaml: vars.title, channel_yaml: vars.channel });
	assert.match(out, /^---\ntitle: "A \[great\] \\"video\\""\n/);
	assert.match(out, /file: "\[\[Media\/video\.mp4\]\]"/);
	assert.match(out, /!\[\[Media\/video\.mp4\]\]/);
});

test("escaping helpers", () => {
	assert.equal(escapeLinkText("a]b[c\nd"), "a\\]b\\[c d");
	assert.equal(escapeLinkUrl("https://x.com/a b(c)"), "https://x.com/a%20b%28c%29");
	assert.equal(yamlString('say "hi"\\'), 'say \\"hi\\"\\\\');
	assert.match(isoDate(new Date(2026, 0, 5)), /^2026-01-05$/);
});

test("insertAt puts the block on its own line", () => {
	assert.equal(insertAt("a\nb\nc", 1, 1, "X"), "a\nb\nX\nc");
	assert.equal(insertAt("hello world", 0, 5, "X"), "hello\nX\n world");
	assert.equal(insertAt("", 0, 0, "X"), "X");
	assert.equal(insertAt("a\n", 9, 9, "X"), "a\nX");
	assert.equal(insertAt("line with link", 0, Number.MAX_SAFE_INTEGER, "X"), "line with link\nX");
});

test("replaceNearest replaces the link closest to the original line", () => {
	const doc = "x https://a.com\nmid\nmid\ny https://a.com";
	assert.equal(replaceNearest(doc, "https://a.com", "E", 3), "x https://a.com\nmid\nmid\ny E");
	assert.equal(replaceNearest(doc, "https://a.com", "E", 0), "x E\nmid\nmid\ny https://a.com");
	assert.equal(replaceNearest(doc, "https://b.com", "E"), null);
	assert.equal(replaceNearest(doc, "", "E"), null);
});

test("appendBlock", () => {
	assert.equal(appendBlock("text\n\n\n", "X"), "text\n\nX\n");
	assert.equal(appendBlock("", "X"), "X\n");
});
