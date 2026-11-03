import { test } from "node:test";
import assert from "node:assert/strict";
import { describeFailure, run, startProcess } from "../src/process/run.ts";

const node = process.execPath;

test("runs without a shell and passes arguments verbatim", async () => {
	// Shell metacharacters must arrive untouched as a single argument.
	const tricky = 'a b & echo pwned | "q" $(x) `y` %PATH% ; > out.txt';
	const r = await run(node, ["-e", "process.stdout.write(JSON.stringify(process.argv.slice(1)))", tricky]);
	assert.equal(r.code, 0);
	assert.deepEqual(JSON.parse(r.stdout), [tricky]);
});

test("UTF-8 output survives (Hebrew title)", async () => {
	const r = await run(node, ["-e", "process.stdout.write('\\u05e9\\u05dc\\u05d5\\u05dd')"]);
	assert.equal(r.stdout, "שלום");
});

test("line callbacks split on \\n, \\r\\n and \\r", async () => {
	const lines: string[] = [];
	await run(node, ["-e", "process.stdout.write('a\\nb\\r\\nc\\rd')"], { onStdoutLine: (l) => lines.push(l) });
	assert.deepEqual(lines, ["a", "b", "c", "d"]);
});

test("missing executable reports spawnError ENOENT", async () => {
	const r = await run("definitely-not-a-real-program-xyz", []);
	assert.equal(r.code, null);
	assert.equal(r.spawnError?.code, "ENOENT");
	assert.match(describeFailure("definitely-not-a-real-program-xyz", r), /Not found/);
});

test("non-zero exit code", async () => {
	const r = await run(node, ["-e", "process.stderr.write('boom'); process.exit(3)"]);
	assert.equal(r.code, 3);
	assert.match(describeFailure("node", r), /code 3: boom/);
});

test("cancel kills the process tree", async () => {
	// The parent starts a long-running child and prints the child's pid.
	const script = [
		"const { spawn } = require('node:child_process');",
		"const c = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });",
		"console.log(c.pid);",
		"setInterval(() => {}, 1000);",
	].join("\n");
	let childPid = 0;
	const p = startProcess(node, ["-e", script], { onStdoutLine: (l) => (childPid = Number(l.trim())) });
	const t0 = Date.now();
	while (!childPid && Date.now() - t0 < 10_000) await new Promise((r) => setTimeout(r, 50));
	assert.ok(childPid > 0, "child started");
	await p.cancel();
	const r = await p.done;
	assert.equal(r.cancelled, true);
	await new Promise((r) => setTimeout(r, 2000));
	let alive = true;
	try {
		process.kill(childPid, 0);
	} catch {
		alive = false;
	}
	assert.equal(alive, false, "grandchild process was killed");
});

test("timeout kills and reports timedOut", async () => {
	const r = await run(node, ["-e", "setInterval(() => {}, 1000)"], { timeoutMs: 300 });
	assert.equal(r.timedOut, true);
});

test("abort signal cancels", async () => {
	const ac = new AbortController();
	const p = run(node, ["-e", "setInterval(() => {}, 1000)"], { signal: ac.signal });
	setTimeout(() => ac.abort(), 200);
	const r = await p;
	assert.equal(r.cancelled, true);
});
