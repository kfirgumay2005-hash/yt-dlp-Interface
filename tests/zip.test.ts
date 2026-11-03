import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import * as zlib from "node:zlib";
import { crc32Update, extractByBaseName, listZip } from "../src/tools/zip.ts";

/** Write a small zip file (stored and deflated entries) for the tests. */
function makeZip(file: string, entries: Array<{ name: string; data: Buffer; deflate?: boolean }>, corruptCrc = false): void {
	const locals: Buffer[] = [];
	const centrals: Buffer[] = [];
	let offset = 0;
	for (const e of entries) {
		const name = Buffer.from(e.name, "utf8");
		const comp = e.deflate ? zlib.deflateRawSync(e.data) : e.data;
		const crc = crc32Update(0, e.data) ^ (corruptCrc ? 1 : 0);
		const lh = Buffer.alloc(30);
		lh.writeUInt32LE(0x04034b50, 0);
		lh.writeUInt16LE(20, 4);
		lh.writeUInt16LE(0x800, 6);
		lh.writeUInt16LE(e.deflate ? 8 : 0, 8);
		lh.writeUInt32LE(crc >>> 0, 14);
		lh.writeUInt32LE(comp.length, 18);
		lh.writeUInt32LE(e.data.length, 22);
		lh.writeUInt16LE(name.length, 26);
		locals.push(lh, name, comp);
		const ch = Buffer.alloc(46);
		ch.writeUInt32LE(0x02014b50, 0);
		ch.writeUInt16LE(20, 4);
		ch.writeUInt16LE(20, 6);
		ch.writeUInt16LE(0x800, 8);
		ch.writeUInt16LE(e.deflate ? 8 : 0, 10);
		ch.writeUInt32LE(crc >>> 0, 16);
		ch.writeUInt32LE(comp.length, 20);
		ch.writeUInt32LE(e.data.length, 24);
		ch.writeUInt16LE(name.length, 28);
		ch.writeUInt32LE(offset, 42);
		centrals.push(ch, name);
		offset += 30 + name.length + comp.length;
	}
	const cd = Buffer.concat(centrals);
	const eocd = Buffer.alloc(22);
	eocd.writeUInt32LE(0x06054b50, 0);
	eocd.writeUInt16LE(entries.length, 8);
	eocd.writeUInt16LE(entries.length, 10);
	eocd.writeUInt32LE(cd.length, 12);
	eocd.writeUInt32LE(offset, 16);
	fs.writeFileSync(file, Buffer.concat([...locals, cd, eocd]));
}

function tmp(): string {
	return fs.mkdtempSync(path.join(os.tmpdir(), "ytdlp-zip-test-"));
}

test("crc32 known value", () => {
	assert.equal(crc32Update(0, Buffer.from("123456789")), 0xcbf43926);
});

test("list and extract stored + deflated entries by base name", async () => {
	const dir = tmp();
	const zip = path.join(dir, "a.zip");
	const big = Buffer.alloc(300_000, "ffmpeg-binary-");
	makeZip(zip, [
		{ name: "ffmpeg-master-latest-win64-gpl/", data: Buffer.alloc(0) },
		{ name: "ffmpeg-master-latest-win64-gpl/bin/ffmpeg.exe", data: big, deflate: true },
		{ name: "ffmpeg-master-latest-win64-gpl/bin/ffprobe.exe", data: Buffer.from("probe") },
		{ name: "ffmpeg-master-latest-win64-gpl/doc/ffmpeg.exe.txt", data: Buffer.from("doc") },
	]);
	const entries = await listZip(zip);
	assert.equal(entries.length, 4);
	assert.ok(entries[0].isDirectory);
	const wanted = new Map([
		["ffmpeg.exe", path.join(dir, "ffmpeg.exe")],
		["ffprobe.exe", path.join(dir, "ffprobe.exe")],
		["ffplay.exe", path.join(dir, "ffplay.exe")],
	]);
	const found = await extractByBaseName(zip, wanted);
	assert.deepEqual(found, ["ffmpeg.exe", "ffprobe.exe"]);
	assert.ok(fs.readFileSync(path.join(dir, "ffmpeg.exe")).equals(big));
	assert.equal(fs.readFileSync(path.join(dir, "ffprobe.exe"), "utf8"), "probe");
	assert.ok(!fs.existsSync(path.join(dir, "ffplay.exe")));
	fs.rmSync(dir, { recursive: true, force: true });
});

test("corrupt CRC is detected and the output removed", async () => {
	const dir = tmp();
	const zip = path.join(dir, "b.zip");
	makeZip(zip, [{ name: "deno.exe", data: Buffer.from("hello deno"), deflate: true }], true);
	await assert.rejects(extractByBaseName(zip, new Map([["deno.exe", path.join(dir, "deno.exe")]])), /damaged/);
	assert.ok(!fs.existsSync(path.join(dir, "deno.exe")));
	fs.rmSync(dir, { recursive: true, force: true });
});

test("not a zip", async () => {
	const dir = tmp();
	const f = path.join(dir, "x.zip");
	fs.writeFileSync(f, "definitely not a zip file");
	await assert.rejects(listZip(f), /Not a zip/);
	fs.rmSync(dir, { recursive: true, force: true });
});
