import { test } from "node:test";
import assert from "node:assert/strict";
import {
	markAllKnown,
	markCompleted,
	markOffered,
	resetProgress,
	setResume,
	tutorialStatus,
	tutorialsToOffer,
} from "../src/core/tutorialProgress.ts";

const welcome = { id: "welcome", title: "Welcome", version: 1, firstRun: true };
const search = { id: "search", title: "Search", version: 1 };
const hosts = { id: "hosts", title: "Hosts", version: 1 };
const empty = () => ({ completed: {}, known: {} });

test("first run: nothing is offered as new", () => {
	const s = markAllKnown(empty(), [welcome, search]);
	assert.deepEqual(tutorialsToOffer(s, [welcome, search]), []);
});

test("a tutorial added by an update is offered once as new", () => {
	let s = markAllKnown(empty(), [welcome, search]);
	assert.deepEqual(tutorialsToOffer(s, [welcome, search, hosts]), [{ id: "hosts", title: "Hosts", reason: "new" }]);
	s = markOffered(s, hosts);
	assert.deepEqual(tutorialsToOffer(s, [welcome, search, hosts]), []);
});

test("a changed feature (version bump) is offered as updated, unless completed at that version", () => {
	let s = markAllKnown(empty(), [search]);
	const search2 = { ...search, version: 2 };
	assert.deepEqual(tutorialsToOffer(s, [search2]), [{ id: "search", title: "Search", reason: "updated" }]);
	s = markCompleted(s, search2);
	assert.deepEqual(tutorialsToOffer(s, [search2]), []);
});

test("welcome is never offered as a feature tutorial", () => {
	assert.deepEqual(tutorialsToOffer(empty(), [welcome]), []);
});

test("status, resume and reset", () => {
	let s = setResume(empty(), "search", 2);
	assert.equal(tutorialStatus(s, search), "not-started");
	s = markCompleted(s, search);
	assert.equal(s.resume, undefined);
	assert.equal(tutorialStatus(s, search), "completed");
	assert.equal(tutorialStatus(s, { ...search, version: 2 }), "outdated");
	const r = resetProgress(s);
	assert.equal(tutorialStatus(r, search), "not-started");
	assert.deepEqual(r.known, s.known);
	assert.deepEqual(tutorialsToOffer(r, [search]), []);
});
