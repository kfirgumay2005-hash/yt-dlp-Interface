/**
 * Resolve direct stream URLs for the in-note player:
 *   yt-dlp -f "bv*[height<=Q]+ba/b" --print urls -- <url>
 * (-g is deprecated in favour of --print urls.) Only plain HTTPS formats the browser engine can
 * play are chosen. Results are cached briefly (the URLs expire after a few hours).
 */

import { networkArgs, toolArgs } from "../core/args.ts";
import { log } from "../core/log.ts";
import { describeFailure, run, utf8Env } from "../process/run.ts";
import type YtDlpPlugin from "../main.ts";

export interface Streams {
	title?: string;
	/** Video (or combined) stream. */
	video: string;
	/** Separate audio stream, when the video has none. */
	audio?: string;
	height?: number;
	heights: number[];
}

const cache = new Map<string, { at: number; until: number; streams: Streams }>();
const TTL = 30 * 60_000;

/** The format selector for a maximum height. */
export function playerFormat(height: number): string {
	const h = height > 0 ? `[height<=${height}]` : "";
	return `bv*${h}[protocol=https][vcodec!*=av01]+ba[protocol=https][acodec!*=ec-3]/b${h}[protocol=https]/b[protocol=https]`;
}

/** Parse --print output: optional title line, then one or two URLs, then "heights" JSON line. */
export function parseStreamOutput(out: string): { title?: string; urls: string[]; height?: number; heights: number[] } {
	const lines = out.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
	const urls = lines.filter((l) => /^https?:\/\//.test(l));
	const titleLine = lines.find((l) => l.startsWith("TITLE:"));
	const hLine = lines.find((l) => l.startsWith("HEIGHT:"));
	const hsLine = lines.find((l) => l.startsWith("HEIGHTS:"));
	const height = hLine ? Number(hLine.slice(7)) || undefined : undefined;
	let heights: number[] = [];
	if (hsLine) {
		heights = [...new Set(hsLine.slice(8).split(",").map(Number).filter((n) => Number.isFinite(n) && n > 0))].sort((a, b) => b - a);
	}
	return { title: titleLine?.slice(6), urls, height, heights };
}

/** Expiry encoded in googlevideo URLs (expire=<epoch seconds>). */
function expiry(url: string): number {
	const m = url.match(/[?&]expire=(\d+)/);
	return m ? Number(m[1]) * 1000 : Date.now() + TTL;
}

export async function resolveStreams(plugin: YtDlpPlugin, url: string, height: number, signal?: AbortSignal): Promise<Streams> {
	const key = `${url}|${height}`;
	const hit = cache.get(key);
	if (hit && Date.now() < Math.min(hit.at + TTL, hit.until - 5 * 60_000)) return hit.streams;
	const cmd = plugin.tools.command("yt-dlp");
	if (!cmd) throw new Error("yt-dlp isn't installed.");
	const args = [
		"--no-warnings",
		"--no-playlist",
		"--color",
		"no_color",
		"-f",
		playerFormat(height),
		"--print",
		"TITLE:%(title)s",
		"--print",
		"HEIGHT:%(height)s",
		"--print",
		"HEIGHTS:%(formats.:.height)s",
		"--print",
		"urls",
		...toolArgs(undefined, plugin.tools.command("deno")?.exe),
		...networkArgs(plugin.networkOptions()),
		"--",
		url,
	];
	const r = await run(cmd.exe, [...cmd.prefixArgs, ...args], { env: utf8Env(), timeoutMs: 90_000, signal });
	if (r.cancelled) throw new Error("Cancelled");
	if (r.code !== 0) {
		const msg = (r.stderr.match(/ERROR:.*$/m)?.[0] ?? describeFailure(cmd.exe, r)).replace(/^ERROR:\s*/, "");
		log.warn("Couldn't get the video streams", r.stderr.slice(-1500));
		throw new Error(msg);
	}
	const p = parseStreamOutput(r.stdout.replace(/HEIGHTS:\[([^\]]*)\]/, (_m, inner: string) => `HEIGHTS:${inner.replace(/\s|None|null/g, "")}`));
	if (p.urls.length === 0) throw new Error("No playable stream was found for this video.");
	const streams: Streams = { title: p.title, video: p.urls[0], audio: p.urls[1], height: p.height, heights: p.heights };
	cache.set(key, { at: Date.now(), until: expiry(p.urls[0]), streams });
	return streams;
}

export function clearStreamCache(): void {
	cache.clear();
}
