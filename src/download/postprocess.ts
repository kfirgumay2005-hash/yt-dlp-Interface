/**
 * The plugin's own post-processing, run on the files in a job's temp folder:
 * 1. Subtitles: clean up rolling auto-captions, then embed as tracks (MP4: mov_text, MKV: srt)
 *    and remove the .srt — or keep it for WebM / when "Keep .srt next to video" is on.
 * 2. GIF: turn the downloaded section into an optimized GIF with ffmpeg.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { containerOf, embedSubtitlesArgs, gifArgs } from "../core/ffmpegArgs.ts";
import { log } from "../core/log.ts";
import { cleanupRollingSrt, cutSrt, srtLanguage } from "../core/srt.ts";
import { displayCommand } from "../core/shellwords.ts";
import { describeFailure, run } from "../process/run.ts";
import type YtDlpPlugin from "../main.ts";
import type { PostContext, PostProcessor } from "./engine.ts";
import { listResults } from "./files.ts";
import { JobCancelled } from "./queue.ts";

const VIDEO_EXT = /\.(mp4|m4v|mkv|webm|mov)$/i;

async function mainVideo(ctx: PostContext): Promise<string | null> {
	const fromYtDlp = ctx.mainFiles.find((f) => VIDEO_EXT.test(f) && fs.existsSync(f));
	if (fromYtDlp) return fromYtDlp;
	const all = await listResults(ctx.tempDir);
	return all.find((f) => VIDEO_EXT.test(f)) ?? null;
}

export function subtitlePostProcessor(plugin: YtDlpPlugin): PostProcessor {
	return async (ctx) => {
		const kind = ctx.preset.kind;
		if (kind !== "video" && kind !== "clip" && kind !== "subtitles") return;
		const s = plugin.settings;
		const srts = (await listResults(ctx.tempDir)).filter((f) => f.toLowerCase().endsWith(".srt"));
		if (srts.length === 0) return;

		// 1. Rolling-caption cleanup.
		if (s.subtitlesCleanup) {
			ctx.stage("Cleaning up subtitles");
			for (const f of srts) {
				try {
					const text = await fs.promises.readFile(f, "utf8");
					const cleaned = cleanupRollingSrt(text);
					if (cleaned !== null) {
						await fs.promises.writeFile(f, cleaned, "utf8");
						log.info(`Cleaned up rolling captions: ${path.basename(f)}`);
					} else log.debug(`Subtitles already clean: ${path.basename(f)}`);
				} catch (e) {
					log.warn(`Couldn't clean up ${path.basename(f)}`, e);
				}
			}
		}
		// The subtitles cover the whole video; match them to the part that was downloaded.
		const cut = kind === "subtitles" ? undefined : ctx.job.overrides.clip;
		if (cut) {
			for (const f of [...srts]) {
				const text = cutSrt(await fs.promises.readFile(f, "utf8"), cut.start, cut.end);
				if (text) await fs.promises.writeFile(f, text, "utf8");
				else {
					// Nobody speaks in this part.
					await fs.promises.rm(f, { force: true });
					srts.splice(srts.indexOf(f), 1);
				}
			}
			if (srts.length === 0) return;
		}
		if (kind === "subtitles" || !s.embedSubtitles) return;

		// 2. Embed into the video.
		const video = await mainVideo(ctx);
		const ffmpeg = plugin.tools.command("ffmpeg");
		if (!video) return;
		const container = containerOf(video);
		if (container === "webm" || container === "other") {
			log.info(`${container === "webm" ? "WebM" : "This container"} can't hold SRT subtitles; keeping them as .srt files.`);
			return;
		}
		if (!ffmpeg) {
			ctx.job.warnings.push("ffmpeg is missing, so the subtitles were kept as .srt files.");
			return;
		}
		ctx.stage("Embedding subtitles");
		let existing = 0;
		const probe = plugin.tools.command("ffprobe");
		if (probe) {
			const r = await run(probe.exe, [...probe.prefixArgs, "-v", "error", "-select_streams", "s", "-show_entries", "stream=index", "-of", "csv=p=0", video], { timeoutMs: 30_000 });
			if (r.code === 0) existing = r.stdout.split(/\r?\n/).filter((l) => l.trim()).length;
		}
		const ext = path.extname(video);
		const out = path.join(path.dirname(video), `.embed-${Date.now()}${ext}`);
		const tracks = srts.map((p) => ({ path: p, lang: srtLanguage(path.basename(p)) }));
		const args = [...ffmpeg.prefixArgs, ...embedSubtitlesArgs(video, tracks, out, container, existing)];
		log.debug("Embedding subtitles", displayCommand(ffmpeg.exe, args));
		const r = await run(ffmpeg.exe, args, { signal: ctx.signal, timeoutMs: 30 * 60_000 });
		if (r.cancelled) throw new JobCancelled();
		if (r.code !== 0 || !fs.existsSync(out)) {
			await fs.promises.rm(out, { force: true }).catch(() => {});
			log.warn("Embedding subtitles failed; keeping the .srt files", describeFailure("ffmpeg", r));
			ctx.job.warnings.push("Couldn't embed the subtitles, so they were kept as .srt files.");
			return;
		}
		await fs.promises.rm(video, { force: true });
		await fs.promises.rename(out, video);
		if (!s.keepSrt) for (const f of srts) await fs.promises.rm(f, { force: true }).catch(() => {});
		log.info(`Embedded ${tracks.length} subtitle track${tracks.length === 1 ? "" : "s"} into ${path.basename(video)}`);
	};
}

export function gifPostProcessor(plugin: YtDlpPlugin): PostProcessor {
	return async (ctx) => {
		if (ctx.preset.kind !== "gif") return;
		const ffmpeg = plugin.tools.command("ffmpeg");
		if (!ffmpeg) throw new Error("Making a GIF needs ffmpeg. Install it in Settings → yt-dlp interface → Tools.");
		const src = await mainVideo(ctx);
		if (!src) throw new Error("The clip for the GIF wasn't downloaded.");
		const gif = ctx.job.overrides.gif ?? { fps: 15, width: 480, keepSource: false };
		const out = src.replace(/\.[^.\\/]+$/, ".gif");
		ctx.stage("Making the GIF");
		const args = [...ffmpeg.prefixArgs, ...gifArgs(src, out, gif.fps, gif.width)];
		log.info("Making GIF", displayCommand(ffmpeg.exe, args));
		const r = await run(ffmpeg.exe, args, { signal: ctx.signal, timeoutMs: 30 * 60_000 });
		if (r.cancelled) throw new JobCancelled();
		if (r.code !== 0 || !fs.existsSync(out)) {
			log.error("GIF conversion failed", r.stderr.slice(-2000));
			throw new Error(`Making the GIF failed: ${describeFailure("ffmpeg", r)}`);
		}
		if (!gif.keepSource) await fs.promises.rm(src, { force: true });
		ctx.mainFiles = [out, ...(gif.keepSource ? [src] : [])];
	};
}
