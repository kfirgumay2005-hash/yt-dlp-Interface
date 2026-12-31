/**
 * Converts and cuts local files with ffmpeg, one after the other. The list and the choices live
 * here (not in the tab), so a conversion keeps running while the panel shows something else.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { Notice } from "obsidian";
import { convertArgs, commonTargets, isNoOp, mediaKind, outputDuration, outputName, parseConvertProgress, parseProbe, type ConvertFormat, type ConvertOptions, type ProbeInfo, type Quality } from "../core/convert.ts";
import { newJobId, type ClipRange, type Destination } from "../core/jobs.ts";
import { log } from "../core/log.ts";
import { cutSrt } from "../core/srt.ts";
import { displayCommand } from "../core/shellwords.ts";
import { removeDirWithRetries } from "../download/files.ts";
import type YtDlpPlugin from "../main.ts";
import { describeFailure, run, startProcess } from "../process/run.ts";
import { pickDestination } from "../ui/destinationPicker.ts";

export interface ConvertItem {
	id: string;
	/** Absolute path of the original (never changed). */
	file: string;
	info: ProbeInfo | null;
	state: "ready" | "running" | "done" | "failed" | "cancelled";
	/** 0-100, or null when unknown. */
	percent: number | null;
	/** The new file: vault path, or absolute when `external`. */
	output?: string;
	external?: boolean;
	error?: string;
}

export interface ConvertForm {
	target: string;
	quality: Quality;
	start: string;
	end: string;
	gifFps: number;
	gifWidth: number;
	/** "source": next to the original. "default": where downloads go. */
	destination: "source" | "default" | Destination;
}

export class ConvertService {
	private plugin: YtDlpPlugin;
	private listeners = new Set<() => void>();
	private abort: AbortController | null = null;
	items: ConvertItem[] = [];
	form: ConvertForm = { target: "", quality: "high", start: "", end: "", gifFps: 15, gifWidth: 480, destination: "source" };

	constructor(plugin: YtDlpPlugin) {
		this.plugin = plugin;
	}

	get running(): boolean {
		return this.abort !== null;
	}

	subscribe(l: () => void): () => void {
		this.listeners.add(l);
		return () => this.listeners.delete(l);
	}

	private changed(): void {
		for (const l of this.listeners) l();
	}

	targets(): ConvertFormat[] {
		return commonTargets(this.items.map((i) => i.file));
	}

	/** Add files (absolute paths). Files that can't be converted are reported and left out. */
	add(files: string[]): void {
		if (this.running) {
			new Notice("Wait for the current conversion to finish, or cancel it first.");
			return;
		}
		const bad = files.filter((f) => !mediaKind(f));
		if (bad.length) new Notice(`Can't convert: ${bad.map((f) => path.basename(f)).join(", ")}`);
		// Finished files make room for the new ones.
		this.items = this.items.filter((i) => i.state !== "done");
		for (const file of files) {
			if (!mediaKind(file) || this.items.some((i) => i.file === file)) continue;
			const item: ConvertItem = { id: newJobId(), file, info: null, state: "ready", percent: null };
			this.items.push(item);
			void this.probe(file).then((info) => {
				item.info = info;
				this.changed();
			});
		}
		this.changed();
	}

	remove(id: string): void {
		if (this.running) return;
		this.items = this.items.filter((i) => i.id !== id);
		this.changed();
	}

	clear(): void {
		if (this.running) return;
		this.items = [];
		this.changed();
	}

	cancel(): void {
		this.abort?.abort();
	}

	private async probe(file: string): Promise<ProbeInfo | null> {
		const cmd = this.plugin.tools.command("ffprobe");
		if (!cmd) return null;
		const r = await run(cmd.exe, [...cmd.prefixArgs, "-v", "error", "-show_streams", "-show_format", "-of", "json", file], { timeoutMs: 30_000 });
		if (r.code !== 0) return null;
		try {
			return parseProbe(JSON.parse(r.stdout));
		} catch {
			return null;
		}
	}

	/** Convert every file that isn't done yet. */
	async start(target: ConvertFormat, range: ClipRange | null): Promise<void> {
		if (this.running) return;
		const todo = this.items.filter((i) => i.state !== "done");
		if (todo.length === 0) return;
		const abort = new AbortController();
		this.abort = abort;
		const { quality, destination: wanted, gifFps, gifWidth } = this.form;
		try {
			if (!(await this.plugin.ensureTools(["ffmpeg"], "Converting and cutting files needs ffmpeg."))) {
				new Notice("Nothing was converted: ffmpeg isn't installed.");
				return;
			}
			let destination: Destination | "source";
			if (wanted === "default") {
				const d = this.plugin.downloads.defaultDestination("");
				const chosen = d === "ask" ? await pickDestination(this.plugin, "", false) : d;
				if (!chosen) return;
				destination = chosen;
			} else destination = wanted;

			for (const i of todo) Object.assign(i, { state: "ready", percent: null, error: undefined });
			for (const item of todo) {
				if (abort.signal.aborted) break;
				item.state = "running";
				this.changed();
				try {
					item.info ??= await this.probe(item.file);
					await this.convert(item, { target, quality, range, info: item.info, gif: { fps: gifFps, width: gifWidth } }, destination, abort.signal);
					item.state = "done";
					item.percent = 100;
				} catch (e) {
					item.state = abort.signal.aborted ? "cancelled" : "failed";
					if (item.state === "failed") {
						item.error = (e as Error).message;
						log.error(`Converting ${path.basename(item.file)} failed`, e);
					}
				}
				this.changed();
			}
			const done = todo.filter((i) => i.state === "done").length;
			const failed = todo.filter((i) => i.state === "failed").length;
			if (abort.signal.aborted) new Notice("Conversion cancelled.");
			else new Notice(`${done} file${done === 1 ? "" : "s"} converted${failed ? `, ${failed} failed` : ""}.`);
		} finally {
			this.abort = null;
			this.changed();
		}
	}

	private async convert(item: ConvertItem, o: ConvertOptions, destination: Destination | "source", signal: AbortSignal): Promise<void> {
		const ffmpeg = this.plugin.tools.command("ffmpeg");
		if (!ffmpeg) throw new Error("ffmpeg isn't installed.");
		if (isNoOp(item.file, o)) throw new Error(`The file is already ${o.target.label}. Choose another format, a time range or a lower quality.`);
		if (o.range && item.info?.duration && o.range.start >= item.info.duration) throw new Error("The start time is after the end of the file.");
		if (o.target.kind === "audio" && item.info && !item.info.audioCodec) throw new Error("This file has no sound.");

		const tempDir = path.join(this.plugin.folderPath("tempFolder"), `convert-${item.id}`);
		await fs.promises.mkdir(tempDir, { recursive: true });
		try {
			const temp = path.join(tempDir, `out.${o.target.ext}`);
			let input = item.file;
			if (o.range && o.target.kind === "subtitle") {
				// ffmpeg shifts subtitles when it cuts them, so cut an SRT version first.
				input = path.join(tempDir, "cut.srt");
				const r = await run(ffmpeg.exe, [...ffmpeg.prefixArgs, ...convertArgs(item.file, input, { ...o, range: null })], { cwd: tempDir, signal });
				if (signal.aborted) throw new Error("Cancelled");
				if (r.code !== 0) throw new Error(describeFailure("ffmpeg", r));
				const text = cutSrt(await fs.promises.readFile(input, "utf8"), o.range.start, o.range.end);
				if (!text) throw new Error("There are no subtitles in this time range.");
				await fs.promises.writeFile(input, text, "utf8");
			}
			const args = [...ffmpeg.prefixArgs, ...convertArgs(input, temp, o)];
			log.info(`Converting ${path.basename(item.file)} to ${o.target.label}`, displayCommand(ffmpeg.exe, args));
			const total = outputDuration(item.info, o.range);
			let last = 0;
			const r = await startProcess(ffmpeg.exe, args, {
				cwd: tempDir,
				signal,
				onStdoutLine: (line) => {
					const s = parseConvertProgress(line);
					if (s === null || !total || Date.now() - last < 200) return;
					last = Date.now();
					item.percent = Math.min(99, (s / total) * 100);
					this.changed();
				},
			}).done;
			if (r.cancelled || signal.aborted) throw new Error("Cancelled");
			if (r.code !== 0) throw new Error(describeFailure("ffmpeg", r));
			const size = (await fs.promises.stat(temp).catch(() => null))?.size ?? 0;
			if (size === 0) throw new Error("ffmpeg made an empty file. Check the time range.");
			const named = path.join(tempDir, outputName(path.basename(item.file), o.target, o.range));
			if (named !== temp) await fs.promises.rename(temp, named);
			const dest: Destination = destination === "source" ? { kind: "external", path: path.dirname(item.file) } : destination;
			const [placed] = await this.plugin.downloads.engine.placeResults(dest, [named]);
			if (!placed) throw new Error("Skipped: a file with this name already exists.");
			const inVault = this.plugin.vaultRelative(placed);
			item.output = inVault ?? placed;
			item.external = inVault === null;
			if (inVault) await this.plugin.downloads.engine.waitForIndex([inVault]);
			this.plugin.library.recordFile({ id: item.id, path: item.output, external: item.external, presetName: `Converted to ${o.target.label}`, duration: total ?? undefined, size });
		} finally {
			void removeDirWithRetries(tempDir);
		}
	}
}
