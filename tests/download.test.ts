import { test } from "node:test";
import assert from "node:assert/strict";
import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as http from "node:http";
import * as os from "node:os";
import * as path from "node:path";
import type { AddressInfo } from "node:net";
import { downloadFile, downloadText, formatBytes, DownloadCancelledError } from "../src/tools/download.ts";

const BODY = crypto.randomBytes(2 * 1024 * 1024);

function serve(): Promise<{ url: string; close: () => Promise<void> }> {
	const server = http.createServer((req, res) => {
		if (req.url === "/redirect") {
			res.writeHead(302, { Location: "/file" });
			res.end();
		} else if (req.url === "/file") {
			res.writeHead(200, { "Content-Length": BODY.length });
			res.end(BODY);
		} else if (req.url === "/slow") {
			res.writeHead(200, { "Content-Length": BODY.length });
			res.write(BODY.subarray(0, 1000));
			// never finishes
		} else if (req.url === "/text") {
			res.end("hello checksum");
		} else if (req.url === "/short") {
			res.writeHead(200, { "Content-Length": 100 });
			res.end("only a few bytes");
		} else {
			res.writeHead(404);
			res.end();
		}
	});
	return new Promise((resolve) => {
		server.listen(0, "127.0.0.1", () => {
			const { port } = server.address() as AddressInfo;
			resolve({
				url: `http://127.0.0.1:${port}`,
				close: () =>
					new Promise((r) => {
						server.closeAllConnections();
						server.close(() => r());
					}),
			});
		});
	});
}

function tmpFile(): string {
	return path.join(fs.mkdtempSync(path.join(os.tmpdir(), "ytdlp-dl-test-")), "out.bin");
}

test("follows redirects, reports progress, returns sha256", async () => {
	const s = await serve();
	try {
		const dest = tmpFile();
		let lastProgress = 0;
		const r = await downloadFile(`${s.url}/redirect`, dest, { onProgress: (p) => (lastProgress = p.received) });
		assert.equal(r.bytes, BODY.length);
		assert.equal(lastProgress, BODY.length);
		assert.equal(r.sha256, crypto.createHash("sha256").update(BODY).digest("hex"));
		assert.ok(fs.readFileSync(dest).equals(BODY));
		assert.match(r.finalUrl, /\/file$/);
	} finally {
		await s.close();
	}
});

test("HTTP errors and truncated downloads fail and leave no file", async () => {
	const s = await serve();
	try {
		const dest = tmpFile();
		await assert.rejects(downloadFile(`${s.url}/missing`, dest), /HTTP 404/);
		assert.ok(!fs.existsSync(dest));
		await assert.rejects(downloadFile(`${s.url}/short`, dest));
		assert.ok(!fs.existsSync(dest));
	} finally {
		await s.close();
	}
});

test("cancel aborts and removes the partial file", async () => {
	const s = await serve();
	try {
		const dest = tmpFile();
		const ac = new AbortController();
		setTimeout(() => ac.abort(), 300);
		await assert.rejects(downloadFile(`${s.url}/slow`, dest, { signal: ac.signal }), DownloadCancelledError);
		await new Promise((r) => setTimeout(r, 100));
		assert.ok(!fs.existsSync(dest));
	} finally {
		await s.close();
	}
});

test("downloadText", async () => {
	const s = await serve();
	try {
		assert.equal(await downloadText(`${s.url}/text`), "hello checksum");
	} finally {
		await s.close();
	}
});

test("formatBytes", () => {
	assert.equal(formatBytes(500), "500 B");
	assert.equal(formatBytes(1536), "1.5 KB");
	assert.equal(formatBytes(201_858_382), "193 MB");
});
