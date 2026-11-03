/**
 * YouTube search through yt-dlp:
 *   relevance:   yt-dlp "ytsearchN:<query>" --flat-playlist -J
 *   recent ones: yt-dlp "https://www.youtube.com/results?search_query=<query>&sp=<filter>" …
 *                with YouTube's upload-date filters (today / this week / month / year).
 *                The old "ytsearchdate:" prefix no longer exists in yt-dlp, and YouTube no longer
 *                sorts by upload date, so recent videos are found with these filters instead.
 * Paging uses --playlist-items start:end.
 */

import { buildInfoArgs } from "../core/args.ts";
import { log } from "../core/log.ts";
import { displayCommand } from "../core/shellwords.ts";
import { describeFailure, run, utf8Env } from "../process/run.ts";
import type YtDlpPlugin from "../main.ts";
import { parseInfo, type MediaInfo } from "./engine.ts";

export type SearchOrder = "relevance" | "today" | "week" | "month" | "year";

/** YouTube's "Upload date" filter values (sp=…). */
const UPLOAD_FILTER: Record<Exclude<SearchOrder, "relevance">, string> = {
	today: "EgIIAg%3D%3D",
	week: "EgIIAw%3D%3D",
	month: "EgIIBA%3D%3D",
	year: "EgIIBQ%3D%3D",
};

export const SEARCH_ORDERS: Array<[SearchOrder, string]> = [
	["relevance", "Relevance"],
	["today", "Uploaded today"],
	["week", "This week"],
	["month", "This month"],
	["year", "This year"],
];

export type SearchResult = MediaInfo["entries"][number];

export function searchTarget(query: string, order: SearchOrder, end: number): string {
	const q = query.trim();
	if (order !== "relevance") return `https://www.youtube.com/results?search_query=${encodeURIComponent(q).replace(/%20/g, "+")}&sp=${UPLOAD_FILTER[order]}`;
	return `ytsearch${end}:${q}`;
}

export async function searchYouTube(plugin: YtDlpPlugin, query: string, order: SearchOrder, start: number, count: number, signal?: AbortSignal): Promise<SearchResult[]> {
	const cmd = plugin.tools.command("yt-dlp");
	if (!cmd) throw new Error("yt-dlp isn't installed.");
	const end = start + count - 1;
	const args = buildInfoArgs(searchTarget(query, order, end), { network: plugin.networkOptions(), ffmpegPath: undefined, denoPath: plugin.tools.command("deno")?.exe });
	args.splice(args.indexOf("--"), 0, "--playlist-items", `${start}:${end}`);
	log.debug("Search", displayCommand(cmd.exe, [...cmd.prefixArgs, ...args]));
	const r = await run(cmd.exe, [...cmd.prefixArgs, ...args], { env: utf8Env(), signal, timeoutMs: 90_000, maxCapture: 32 * 1024 * 1024 });
	if (r.cancelled) return [];
	if (r.code !== 0) throw new Error((r.stderr.match(/ERROR:.*$/m)?.[0] ?? describeFailure(cmd.exe, r)).replace(/^ERROR:\s*/, ""));
	const info = parseInfo(JSON.parse(r.stdout));
	return info.entries.filter((e) => /^https?:\/\//.test(e.url));
}
