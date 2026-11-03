import { test } from "node:test";
import assert from "node:assert/strict";
import * as path from "node:path";
import { isSameOrInside, moveProblem, resolveFolder } from "../src/core/folders.ts";

const win = { vaultBase: "C:\\Vault", homeDir: "C:\\Users\\k", p: path.win32 };
const nix = { vaultBase: "/v", homeDir: "/home/k", p: path.posix };

test("empty folder setting falls back to the default", () => {
	assert.equal(resolveFolder("", "C:\\Vault\\.obsidian\\plugins\\x\\bin", win), "C:\\Vault\\.obsidian\\plugins\\x\\bin");
	assert.equal(resolveFolder("   ", "/d", nix), "/d");
});

test("absolute, home and vault-relative folders", () => {
	assert.equal(resolveFolder("D:\\Tools\\", "x", win), "D:\\Tools\\");
	assert.equal(resolveFolder('"D:\\My tools"', "x", win), "D:\\My tools");
	assert.equal(resolveFolder("\\\\server\\share\\t", "x", win), "\\\\server\\share\\t");
	assert.equal(resolveFolder("~\\bin", "x", win), "C:\\Users\\k\\bin");
	assert.equal(resolveFolder("Tools/bin", "x", win), "C:\\Vault\\Tools\\bin");
	assert.equal(resolveFolder("\\Tools", "x", win), "C:\\Vault\\Tools");
	assert.equal(resolveFolder("/opt/t", "x", nix), "/opt/t");
	assert.equal(resolveFolder("~", "x", nix), "/home/k");
	assert.equal(resolveFolder("t", "x", nix), "/v/t");
});

test("same-or-inside checks", () => {
	assert.ok(isSameOrInside("C:\\A\\b", "c:\\a", path.win32));
	assert.ok(isSameOrInside("C:\\A\\", "c:\\a", path.win32));
	assert.ok(!isSameOrInside("C:\\Ab", "C:\\A", path.win32));
	assert.ok(!isSameOrInside("/a", "/a/b", path.posix));
	assert.ok(!isSameOrInside("/A", "/a", path.posix));
});

test("move problems", () => {
	assert.equal(moveProblem("C:\\a", "C:\\b", path.win32), null);
	assert.match(moveProblem("C:\\a", "c:\\A\\", path.win32)!, /same/);
	assert.match(moveProblem("C:\\a", "C:\\a\\b", path.win32)!, /inside the old/);
	assert.match(moveProblem("C:\\a\\b", "C:\\a", path.win32)!, /old folder is inside/);
});
