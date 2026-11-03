/**
 * Minimal ZIP reader for the tool archives (ffmpeg, deno): reads the central directory
 * (ZIP64 aware), and extracts selected entries (stored or deflated) with CRC-32 verification.
 * No external programs, no dependencies.
 */

import * as fs from "node:fs";
import * as zlib from "node:zlib";
import { pipeline } from "node:stream/promises";
import { Transform } from "node:stream";

export interface ZipEntry {
	name: string;
	method: number;
	crc32: number;
	compressedSize: number;
	size: number;
	localHeaderOffset: number;
	isDirectory: boolean;
}

const SIG_EOCD = 0x06054b50;
const SIG_EOCD64_LOCATOR = 0x07064b50;
const SIG_EOCD64 = 0x06064b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_LOCAL = 0x04034b50;

let CRC_TABLE: Uint32Array | null = null;
function crcTable(): Uint32Array {
	if (CRC_TABLE) return CRC_TABLE;
	const t = new Uint32Array(256);
	for (let n = 0; n < 256; n++) {
		let c = n;
		for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
		t[n] = c >>> 0;
	}
	CRC_TABLE = t;
	return t;
}

export function crc32Update(crc: number, buf: Uint8Array): number {
	const t = crcTable();
	let c = crc ^ 0xffffffff;
	for (let i = 0; i < buf.length; i++) c = t[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
	return (c ^ 0xffffffff) >>> 0;
}

async function readAt(fd: fs.promises.FileHandle, pos: number, len: number): Promise<Buffer> {
	const buf = Buffer.alloc(len);
	const { bytesRead } = await fd.read(buf, 0, len, pos);
	return buf.subarray(0, bytesRead);
}

function u64(buf: Buffer, off: number): number {
	return Number(buf.readBigUInt64LE(off));
}

export async function listZip(file: string): Promise<ZipEntry[]> {
	const fd = await fs.promises.open(file, "r");
	try {
		const size = (await fd.stat()).size;
		const tailLen = Math.min(size, 65_557);
		const tail = await readAt(fd, size - tailLen, tailLen);
		let eocd = -1;
		for (let i = tail.length - 22; i >= 0; i--) {
			if (tail.readUInt32LE(i) === SIG_EOCD) {
				eocd = i;
				break;
			}
		}
		if (eocd < 0) throw new Error("Not a zip file (no end of central directory)");
		let count = tail.readUInt16LE(eocd + 10);
		let cdSize = tail.readUInt32LE(eocd + 12);
		let cdOffset = tail.readUInt32LE(eocd + 16);
		if (count === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
			const loc = eocd - 20;
			if (loc < 0 || tail.readUInt32LE(loc) !== SIG_EOCD64_LOCATOR) throw new Error("Broken ZIP64 archive");
			const eocd64Pos = u64(tail, loc + 8);
			const rec = await readAt(fd, eocd64Pos, 56);
			if (rec.readUInt32LE(0) !== SIG_EOCD64) throw new Error("Broken ZIP64 record");
			count = u64(rec, 32);
			cdSize = u64(rec, 40);
			cdOffset = u64(rec, 48);
		}
		const cd = await readAt(fd, cdOffset, cdSize);
		const entries: ZipEntry[] = [];
		let p = 0;
		for (let i = 0; i < count; i++) {
			if (cd.readUInt32LE(p) !== SIG_CENTRAL) throw new Error("Corrupt central directory");
			const flags = cd.readUInt16LE(p + 8);
			const method = cd.readUInt16LE(p + 10);
			const crc = cd.readUInt32LE(p + 16);
			let csize = cd.readUInt32LE(p + 20);
			let usize = cd.readUInt32LE(p + 24);
			const nameLen = cd.readUInt16LE(p + 28);
			const extraLen = cd.readUInt16LE(p + 30);
			const commentLen = cd.readUInt16LE(p + 32);
			let offset = cd.readUInt32LE(p + 42);
			const nameBuf = cd.subarray(p + 46, p + 46 + nameLen);
			const name = flags & 0x800 ? nameBuf.toString("utf8") : nameBuf.toString("latin1");
			const extra = cd.subarray(p + 46 + nameLen, p + 46 + nameLen + extraLen);
			// ZIP64 extended information: only the fields that overflowed are present, in order.
			let e = 0;
			while (e + 4 <= extra.length) {
				const id = extra.readUInt16LE(e);
				const len = extra.readUInt16LE(e + 2);
				if (id === 0x0001) {
					let q = e + 4;
					if (usize === 0xffffffff) {
						usize = u64(extra, q);
						q += 8;
					}
					if (csize === 0xffffffff) {
						csize = u64(extra, q);
						q += 8;
					}
					if (offset === 0xffffffff) offset = u64(extra, q);
				}
				e += 4 + len;
			}
			entries.push({
				name: name.replace(/\\/g, "/"),
				method,
				crc32: crc,
				compressedSize: csize,
				size: usize,
				localHeaderOffset: offset,
				isDirectory: name.endsWith("/"),
			});
			p += 46 + nameLen + extraLen + commentLen;
		}
		return entries;
	} finally {
		await fd.close();
	}
}

/** Extract one entry to `dest`, verifying size and CRC-32. */
export async function extractEntry(file: string, entry: ZipEntry, dest: string, signal?: AbortSignal): Promise<void> {
	if (entry.method !== 0 && entry.method !== 8) throw new Error(`Unsupported compression method ${entry.method} for ${entry.name}`);
	const fd = await fs.promises.open(file, "r");
	let dataStart: number;
	try {
		const lh = await readAt(fd, entry.localHeaderOffset, 30);
		if (lh.readUInt32LE(0) !== SIG_LOCAL) throw new Error(`Corrupt local header for ${entry.name}`);
		dataStart = entry.localHeaderOffset + 30 + lh.readUInt16LE(26) + lh.readUInt16LE(28);
	} finally {
		await fd.close();
	}
	let crc = 0;
	let written = 0;
	const check = new Transform({
		transform(chunk: Buffer, _enc, cb) {
			crc = crc32Update(crc, chunk);
			written += chunk.length;
			cb(null, chunk);
		},
	});
	if (entry.compressedSize === 0) {
		if (entry.size !== 0) throw new Error(`Archive entry ${entry.name} is damaged`);
		await fs.promises.writeFile(dest, Buffer.alloc(0));
		return;
	}
	const source = fs.createReadStream(file, { start: dataStart, end: dataStart + entry.compressedSize - 1 });
	const stages: NodeJS.ReadWriteStream[] = entry.method === 8 ? [zlib.createInflateRaw(), check] : [check];
	try {
		await pipeline([source, ...stages, fs.createWriteStream(dest)], { signal });
	} catch (e) {
		await fs.promises.rm(dest, { force: true }).catch(() => {});
		throw e;
	}
	if (written !== entry.size || crc !== entry.crc32) {
		await fs.promises.rm(dest, { force: true }).catch(() => {});
		throw new Error(`Archive entry ${entry.name} is damaged (size or CRC mismatch)`);
	}
}

/**
 * Extract the entries whose base name is in `wanted` (base name -> destination path).
 * Returns the base names that were found. The shortest path wins when a name occurs twice.
 */
export async function extractByBaseName(file: string, wanted: Map<string, string>, signal?: AbortSignal): Promise<string[]> {
	const entries = (await listZip(file)).filter((e) => !e.isDirectory);
	const found: string[] = [];
	for (const [base, dest] of wanted) {
		const matches = entries
			.filter((e) => (e.name.split("/").pop() ?? "").toLowerCase() === base.toLowerCase())
			.sort((a, b) => a.name.length - b.name.length);
		if (matches.length === 0) continue;
		await extractEntry(file, matches[0], dest, signal);
		found.push(base);
	}
	return found;
}
