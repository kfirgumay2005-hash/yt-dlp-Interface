import { test } from "node:test";
import assert from "node:assert/strict";
import { dedupePaths, expandWindowsEnv, getEnv, parseRegQueryValue, splitPathList } from "../src/core/env.ts";

test("getEnv is case-insensitive only on Windows", () => {
	const env = { Path: "x", LOCALAPPDATA: "y" };
	assert.equal(getEnv(env, "PATH", "win32"), "x");
	assert.equal(getEnv(env, "PATH", "linux"), undefined);
	assert.equal(getEnv(env, "localappdata", "win32"), "y");
});

test("expandWindowsEnv", () => {
	const env = { USERPROFILE: "C:\\Users\\kfir", SystemRoot: "C:\\Windows" };
	assert.equal(expandWindowsEnv("%USERPROFILE%\\.deno\\bin", env), "C:\\Users\\kfir\\.deno\\bin");
	assert.equal(expandWindowsEnv("%systemroot%\\system32;%NOPE%\\x", env), "C:\\Windows\\system32;%NOPE%\\x");
});

test("splitPathList", () => {
	assert.deepEqual(splitPathList('C:\\a;;"C:\\Program Files\\b"; C:\\c ', "win32"), ["C:\\a", "C:\\Program Files\\b", "C:\\c"]);
	assert.deepEqual(splitPathList("/usr/bin::/bin", "linux"), ["/usr/bin", "/bin"]);
	assert.deepEqual(splitPathList(undefined, "linux"), []);
});

test("parseRegQueryValue reads REG_EXPAND_SZ and REG_SZ", () => {
	const out = "\r\nHKEY_CURRENT_USER\\Environment\r\n    Path    REG_EXPAND_SZ    %USERPROFILE%\\bin;C:\\Program Files\\x\r\n\r\n";
	assert.deepEqual(parseRegQueryValue(out, "Path"), { type: "REG_EXPAND_SZ", value: "%USERPROFILE%\\bin;C:\\Program Files\\x" });
	const out2 = "HKEY_LOCAL_MACHINE\\...\n    Path    REG_SZ    C:\\Windows\n";
	assert.deepEqual(parseRegQueryValue(out2, "path"), { type: "REG_SZ", value: "C:\\Windows" });
	assert.equal(parseRegQueryValue("ERROR: The system was unable to find the specified registry key or value.", "Path"), null);
});

test("dedupePaths", () => {
	assert.deepEqual(dedupePaths(["C:\\A\\", "c:/a", "C:\\B"], "win32"), ["C:\\A\\", "C:\\B"]);
	assert.deepEqual(dedupePaths(["/a", "/A"], "linux"), ["/a", "/A"]);
});
