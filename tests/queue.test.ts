import { test } from "node:test";
import assert from "node:assert/strict";
import { emptyProgress, restoreJobs, type DownloadJob } from "../src/core/jobs.ts";
import { reconcilePresets, BUILTIN_PRESETS } from "../src/core/presets.ts";
import { DownloadQueue, type Runner } from "../src/download/queue.ts";

function job(id: string): DownloadJob {
	return {
		id,
		url: `https://example.com/${id}`,
		presetId: "mp3",
		overrides: {},
		destination: { kind: "vault", folder: "" },
		state: "queued",
		progress: emptyProgress(),
		createdAt: 0,
		warnings: [],
		files: [],
	};
}

const tick = () => new Promise((r) => setTimeout(r, 10));

/** A runner that waits until released (or aborted). */
function controllable() {
	const release = new Map<string, (fail?: string) => void>();
	let maxParallel = 0;
	let running = 0;
	const runner: Runner = (j, ctl) =>
		new Promise<void>((resolve, reject) => {
			running++;
			maxParallel = Math.max(maxParallel, running);
			const done = (fail?: string) => {
				running--;
				if (fail) reject(new Error(fail));
				else resolve();
			};
			release.set(j.id, done);
			ctl.signal.addEventListener("abort", () => done("aborted"));
		});
	return { runner, release, max: () => maxParallel };
}

test("respects concurrency and finishes jobs", async () => {
	const c = controllable();
	const finished: string[] = [];
	const q = new DownloadQueue({ runner: c.runner, concurrency: () => 2, persist: () => {}, onFinished: (j) => finished.push(`${j.id}:${j.state}`) });
	q.add([job("a"), job("b"), job("c")]);
	await tick();
	assert.equal(q.activeCount(), 2);
	assert.equal(q.get("c")!.state, "queued");
	c.release.get("a")!();
	await tick();
	assert.equal(q.get("a")!.state, "done");
	assert.equal(q.activeCount(), 2, "c started after a finished");
	c.release.get("b")!("boom");
	c.release.get("c")!();
	await tick();
	assert.equal(q.get("b")!.state, "failed");
	assert.equal(q.get("b")!.error, "boom");
	assert.equal(c.max(), 2);
	assert.deepEqual(finished.sort(), ["a:done", "b:failed", "c:done"]);
});

test("cancel running and queued jobs, retry, remove", async () => {
	const c = controllable();
	const q = new DownloadQueue({ runner: c.runner, concurrency: () => 1, persist: () => {} });
	q.add([job("a"), job("b")]);
	await tick();
	q.cancel("b");
	assert.equal(q.get("b")!.state, "cancelled");
	q.cancel("a");
	await tick();
	assert.equal(q.get("a")!.state, "cancelled");
	q.retry("a");
	await tick();
	assert.equal(q.get("a")!.state, "fetching");
	c.release.get("a")!();
	await tick();
	assert.equal(q.get("a")!.state, "done");
	q.remove("b");
	assert.equal(q.get("b"), undefined);
	assert.equal(q.clearFinished(), 1);
	assert.equal(q.jobs.length, 0);
});

test("retryFailed and cancelAll", async () => {
	const c = controllable();
	const q = new DownloadQueue({ runner: c.runner, concurrency: () => 3, persist: () => {} });
	q.add([job("a"), job("b")]);
	await tick();
	c.release.get("a")!("x");
	await tick();
	assert.equal(q.retryFailed(), 1);
	await tick();
	assert.equal(q.cancelAll(), 2);
	await tick();
	assert.ok(q.jobs.every((j) => j.state === "cancelled"));
});

test("shutdown leaves running jobs to be restored as interrupted", async () => {
	const c = controllable();
	const q = new DownloadQueue({ runner: c.runner, concurrency: () => 1, persist: () => {} });
	q.add([job("a"), job("b")]);
	await tick();
	q.shutdown();
	await tick();
	const saved = JSON.parse(JSON.stringify(q.jobs));
	const restored = restoreJobs(saved);
	assert.equal(restored.find((j) => j.id === "a")!.state, "interrupted");
	assert.equal(restored.find((j) => j.id === "b")!.state, "queued");
});

test("restoreJobs drops garbage", () => {
	assert.deepEqual(restoreJobs("x"), []);
	assert.deepEqual(restoreJobs([null, { id: 1 }]), []);
	assert.equal(restoreJobs([{ id: "a", url: "u", presetId: "p", state: "done" }])[0].files.length, 0);
});

test("presets: new built-ins appear, deleted ones stay deleted, edits kept", () => {
	const saved = [{ ...BUILTIN_PRESETS[0], name: "Renamed" }, { id: "custom-1", name: "Mine", kind: "audio", format: "ba", bogus: 1 }];
	const r = reconcilePresets(saved, ["wav"]);
	assert.equal(r[0].name, "Renamed");
	assert.equal(r[1].id, "custom-1");
	assert.equal(r[1].builtIn, false);
	assert.equal(r[1].format, "ba");
	assert.ok(!("bogus" in r[1]));
	assert.ok(!r.some((p) => p.id === "wav"));
	assert.ok(r.some((p) => p.id === "mp3"));
	assert.equal(reconcilePresets("x", []).length, BUILTIN_PRESETS.length);
});
