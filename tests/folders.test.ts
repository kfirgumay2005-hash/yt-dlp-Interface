import { test } from "node:test";
import assert from "node:assert/strict";
import * as path from "node:path";
import { isOutsideVault, isSameOrInside, localFolder, moveProblem, portableFolder, resolveFolder } from "../src/core/folders.ts";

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

const laptop = (...folders: string[]) => ({ homeDir: "C:\\Users\\ben", p: path.win32, exists: (f: string) => folders.includes(f) });

test("a folder of another computer's user becomes this user's folder", () => {
	assert.equal(localFolder("C:\\Users\\anna\\Downloads", laptop()), "C:\\Users\\ben\\Downloads");
	assert.equal(localFolder("~\\Downloads\\x", laptop()), "C:\\Users\\ben\\Downloads\\x");
	assert.equal(localFolder("C:\\Users\\ben\\Music", laptop()), "C:\\Users\\ben\\Music");
	assert.equal(localFolder("D:\\Media", laptop()), "D:\\Media");
	// A user that does exist here is left alone.
	assert.equal(localFolder("C:\\Users\\Public\\Videos", laptop("C:\\Users\\Public")), "C:\\Users\\Public\\Videos");
	assert.equal(localFolder("/Users/a/Downloads", { homeDir: "/Users/b", p: path.posix, exists: () => false }), "/Users/b/Downloads");
	assert.equal(resolveFolder("C:\\Users\\anna\\t", "x", { vaultBase: "C:\\V", ...laptop() }), "C:\\Users\\ben\\t");
});

test("Desktop and Documents may be inside OneDrive on one computer only", () => {
	assert.equal(localFolder("C:\\Users\\anna\\Desktop\\a", laptop("C:\\Users\\ben\\OneDrive\\Desktop")), "C:\\Users\\ben\\OneDrive\\Desktop\\a");
	assert.equal(localFolder("~\\OneDrive\\Desktop", laptop("C:\\Users\\ben\\Desktop")), "C:\\Users\\ben\\Desktop");
	assert.equal(localFolder("~\\Desktop", laptop("C:\\Users\\ben\\Desktop", "C:\\Users\\ben\\OneDrive\\Desktop")), "C:\\Users\\ben\\Desktop");
});

test("folders in the home folder are saved with ~", () => {
	assert.equal(portableFolder("C:\\Users\\anna\\Downloads", "C:\\Users\\anna", path.win32), "~\\Downloads");
	assert.equal(portableFolder("C:\\Users\\anna", "C:\\Users\\anna", path.win32), "~");
	assert.equal(portableFolder("D:\\x", "C:\\Users\\anna", path.win32), "D:\\x");
	assert.equal(portableFolder("Media", "C:\\Users\\anna", path.win32), "Media");
	assert.ok(isOutsideVault("~\\Downloads", path.win32) && isOutsideVault("D:\\x", path.win32) && isOutsideVault("\\\\nas\\x", path.win32));
	assert.ok(!isOutsideVault("Media", path.win32) && !isOutsideVault("/Media", path.win32) && !isOutsideVault("~backup", path.win32));
});
