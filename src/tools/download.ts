/**
 * Binary downloads with Node's https: follows redirects, streams to disk with progress,
 * computes SHA-256 on the fly, supports cancelling, optional HTTP(S) proxy (CONNECT tunnel),
 * and retries once with the operating system's certificate store on certificate errors
 * (corporate networks with TLS inspection).
 */

import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as http from "node:http";
import * as https from "node:https";
import * as net from "node:net";
import * as tls from "node:tls";
import { log } from "../core/log.ts";

export interface DownloadProgress {
	received: number;
	/** Total size when the server reports it. */
	total: number | null;
	/** Bytes per second (smoothed). */
	speed: number;
}

export interface DownloadOptions {
	onProgress?: (p: DownloadProgress) => void;
	signal?: AbortSignal;
	headers?: Record<string, string>;
	/** "http://host:port" or "http://user:pass@host:port". */
	proxy?: string;
	maxRedirects?: number;
	timeoutMs?: number;
}

export interface DownloadResult {
	sha256: string;
	bytes: number;
	finalUrl: string;
}

export class DownloadCancelledError extends Error {
	constructor() {
		super("Download cancelled");
		this.name = "DownloadCancelledError";
	}
}

const USER_AGENT = "ytdlpinterface";

function isCertError(e: unknown): boolean {
	const code = (e as NodeJS.ErrnoException)?.code ?? "";
	return /CERT|SELF_SIGNED|UNABLE_TO_VERIFY|UNABLE_TO_GET_ISSUER/i.test(code) || /certificate/i.test(String((e as Error)?.message));
}

/** System CA certificates where this Node version offers them (Node 22.15+/23.5+). */
function systemCa(): string[] | null {
	const get = (tls as unknown as { getCACertificates?: (kind: string) => string[] }).getCACertificates;
	if (!get) return null;
	try {
		return [...tls.rootCertificates, ...get("system")];
	} catch {
		return null;
	}
}

/** Open a CONNECT tunnel through an HTTP proxy. */
function connectTunnel(proxy: URL, host: string, port: number, signal?: AbortSignal): Promise<net.Socket> {
	return new Promise((resolve, reject) => {
		const headers: Record<string, string> = { Host: `${host}:${port}` };
		if (proxy.username) {
			const cred = `${decodeURIComponent(proxy.username)}:${decodeURIComponent(proxy.password)}`;
			headers["Proxy-Authorization"] = `Basic ${Buffer.from(cred).toString("base64")}`;
		}
		const req = http.request({
			host: proxy.hostname,
			port: Number(proxy.port) || 80,
			method: "CONNECT",
			path: `${host}:${port}`,
			headers,
			signal,
		});
		req.once("connect", (res, socket) => {
			if (res.statusCode === 200) resolve(socket);
			else {
				socket.destroy();
				reject(new Error(`Proxy refused the connection (HTTP ${res.statusCode})`));
			}
		});
		req.once("error", reject);
		req.end();
	});
}

async function requestOnce(url: URL, opts: DownloadOptions, ca: string[] | null): Promise<http.IncomingMessage> {
	const headers = { "User-Agent": USER_AGENT, Accept: "application/octet-stream", ...opts.headers };
	const isHttps = url.protocol === "https:";
	const port = Number(url.port) || (isHttps ? 443 : 80);
	let socket: net.Socket | undefined;
	if (opts.proxy && /^https?:\/\//i.test(opts.proxy)) {
		socket = await connectTunnel(new URL(opts.proxy), url.hostname, port, opts.signal);
	}
	return new Promise((resolve, reject) => {
		const reqOpts: https.RequestOptions = {
			method: "GET",
			host: url.hostname,
			port,
			path: url.pathname + url.search,
			headers,
			signal: opts.signal,
			timeout: opts.timeoutMs ?? 60_000,
		};
		if (ca) reqOpts.ca = ca;
		if (socket) {
			const s = socket;
			reqOpts.createConnection = () => (isHttps ? tls.connect({ socket: s, servername: url.hostname, ca: ca ?? undefined }) : s);
		}
		const req = (isHttps ? https : http).request(reqOpts, resolve);
		req.once("timeout", () => req.destroy(new Error("The connection timed out")));
		req.once("error", reject);
		req.end();
	});
}

async function follow(urlStr: string, opts: DownloadOptions, ca: string[] | null): Promise<{ res: http.IncomingMessage; finalUrl: string }> {
	let url = new URL(urlStr);
	const max = opts.maxRedirects ?? 10;
	for (let i = 0; i <= max; i++) {
		const res = await requestOnce(url, opts, ca);
		const status = res.statusCode ?? 0;
		if (status >= 300 && status < 400 && res.headers.location) {
			res.resume();
			url = new URL(res.headers.location, url);
			if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error(`Unsupported redirect to ${url.protocol}`);
			continue;
		}
		if (status !== 200) {
			res.resume();
			throw new Error(`Download failed: HTTP ${status} from ${url.host}`);
		}
		return { res, finalUrl: url.toString() };
	}
	throw new Error("Too many redirects");
}

/** Download `url` to `dest`. The file is removed again on any failure. */
export async function downloadFile(url: string, dest: string, opts: DownloadOptions = {}): Promise<DownloadResult> {
	try {
		return await downloadAttempt(url, dest, opts, null);
	} catch (e) {
		if (opts.signal?.aborted) throw new DownloadCancelledError();
		const ca = isCertError(e) ? systemCa() : null;
		if (ca) {
			log.warn("Certificate error; retrying with the system certificate store", (e as Error).message);
			return downloadAttempt(url, dest, opts, ca);
		}
		throw e;
	}
}

async function downloadAttempt(url: string, dest: string, opts: DownloadOptions, ca: string[] | null): Promise<DownloadResult> {
	const { res, finalUrl } = await follow(url, opts, ca);
	const totalHeader = Number(res.headers["content-length"]);
	const total = Number.isFinite(totalHeader) && totalHeader > 0 ? totalHeader : null;
	const hash = crypto.createHash("sha256");
	const out = fs.createWriteStream(dest);
	let received = 0;
	let lastTick = Date.now();
	let lastBytes = 0;
	let speed = 0;

	try {
		await new Promise<void>((resolve, reject) => {
			const fail = (err: unknown) => {
				res.destroy();
				out.destroy();
				reject(opts.signal?.aborted ? new DownloadCancelledError() : err instanceof Error ? err : new Error(String(err)));
			};
			opts.signal?.addEventListener("abort", () => fail(new DownloadCancelledError()), { once: true });
			res.on("data", (chunk: Buffer) => {
				hash.update(chunk);
				received += chunk.length;
				if (!out.write(chunk)) {
					res.pause();
					out.once("drain", () => res.resume());
				}
				const now = Date.now();
				if (now - lastTick >= 250) {
					const inst = ((received - lastBytes) * 1000) / (now - lastTick);
					speed = speed === 0 ? inst : speed * 0.7 + inst * 0.3;
					lastTick = now;
					lastBytes = received;
					opts.onProgress?.({ received, total, speed });
				}
			});
			res.on("error", fail);
			out.on("error", fail);
			res.on("end", () => {
				out.end(() => resolve());
			});
		});
	} catch (e) {
		await fs.promises.rm(dest, { force: true }).catch(() => {});
		throw e;
	}
	if (total !== null && received !== total) {
		await fs.promises.rm(dest, { force: true }).catch(() => {});
		throw new Error(`Download incomplete: got ${received} of ${total} bytes`);
	}
	opts.onProgress?.({ received, total, speed });
	return { sha256: hash.digest("hex"), bytes: received, finalUrl };
}

/** Small text download (checksum files) over the same code path. */
export async function downloadText(url: string, opts: DownloadOptions = {}): Promise<string> {
	const attempt = async (ca: string[] | null) => {
		const { res } = await follow(url, opts, ca);
		const chunks: Buffer[] = [];
		for await (const c of res) {
			chunks.push(c as Buffer);
			if (chunks.reduce((n, b) => n + b.length, 0) > 2 * 1024 * 1024) throw new Error("Checksum file too large");
		}
		return Buffer.concat(chunks).toString("utf8");
	};
	try {
		return await attempt(null);
	} catch (e) {
		const ca = isCertError(e) ? systemCa() : null;
		if (ca) return attempt(ca);
		throw e;
	}
}

export async function sha256File(p: string): Promise<string> {
	const hash = crypto.createHash("sha256");
	for await (const chunk of fs.createReadStream(p)) hash.update(chunk as Buffer);
	return hash.digest("hex");
}

export function formatBytes(n: number): string {
	if (n < 1024) return `${n} B`;
	const units = ["KB", "MB", "GB"];
	let v = n / 1024;
	let i = 0;
	while (v >= 1024 && i < units.length - 1) {
		v /= 1024;
		i++;
	}
	return `${v.toFixed(v >= 100 ? 0 : 1)} ${units[i]}`;
}
