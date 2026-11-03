/**
 * Turn yt-dlp output lines into a progress model. Understands the machine-readable lines the
 * plugin asks for (--progress-template / --print) and, as a fallback, yt-dlp's normal
 * "[download]  42.3% of ~120.50MiB at 3.21MiB/s ETA 00:31" lines. Pure.
 */

import { FILE_MARK, FORMAT_MARK, PP_MARK, PROGRESS_MARK } from "./args.ts";
import { countFormatParts } from "./format.ts";
import { emptyProgress, type JobProgress, type JobState } from "./jobs.ts";

export type OutputEvent =
	| { type: "progress"; status: string; downloaded: number | null; total: number | null; speed: number | null; eta: number | null; fragIndex: number | null; fragCount: number | null; percent: number | null }
	| { type: "format"; formatId: string }
	| { type: "file"; path: string }
	| { type: "stage"; state: JobState; text: string }
	| { type: "pp"; status: string; name: string }
	| { type: "error"; text: string }
	| { type: "warning"; text: string }
	| { type: "other"; text: string };

const UNITS: Record<string, number> = {
	B: 1,
	KIB: 1024,
	MIB: 1024 ** 2,
	GIB: 1024 ** 3,
	TIB: 1024 ** 4,
	KB: 1000,
	MB: 1000 ** 2,
	GB: 1000 ** 3,
	TB: 1000 ** 4,
};

export function parseSize(s: string): number | null {
	const m = s.trim().match(/^~?\s*([\d.]+)\s*([KMGT]?i?B)$/i);
	if (!m) return null;
	const unit = UNITS[m[2].toUpperCase()];
	return unit ? Math.round(Number(m[1]) * unit) : null;
}

/** "00:31", "1:02:03", "Unknown" -> seconds | null */
export function parseEta(s: string): number | null {
	const parts = s.trim().split(":");
	if (parts.some((p) => !/^\d+$/.test(p))) return null;
	return parts.reduce((acc, p) => acc * 60 + Number(p), 0);
}

function num(s: string | undefined): number | null {
	if (s === undefined) return null;
	const t = s.trim();
	if (!t || t === "NA" || t === "None") return null;
	const n = Number(t);
	return Number.isFinite(n) ? n : null;
}

const PP_STAGES: Array<[RegExp, JobState, string]> = [
	[/^\[Merger\]/, "merging", "Merging video and audio"],
	[/^\[ExtractAudio\]/, "postprocessing", "Converting audio"],
	[/^\[VideoConvertor\]|^\[VideoRemuxer\]/, "postprocessing", "Converting video"],
	[/^\[EmbedThumbnail\]/, "postprocessing", "Embedding thumbnail"],
	[/^\[EmbedSubtitle\]/, "postprocessing", "Embedding subtitles"],
	[/^\[Metadata\]/, "postprocessing", "Adding metadata"],
	[/^\[ThumbnailsConvertor\]/, "postprocessing", "Converting thumbnail"],
	[/^\[SubtitlesConvertor\]/, "postprocessing", "Converting subtitles"],
	[/^\[Fixup\w*\]/, "postprocessing", "Fixing up the file"],
	[/^\[ModifyChapters\]|^\[SponsorBlock\]/, "postprocessing", "Editing chapters"],
	[/^\[MoveFiles\]/, "postprocessing", "Moving files"],
];

const PP_NAMES: Record<string, string> = {
	Merger: "Merging video and audio",
	FFmpegMerger: "Merging video and audio",
	ExtractAudio: "Converting audio",
	FFmpegExtractAudio: "Converting audio",
	EmbedThumbnail: "Embedding thumbnail",
	FFmpegMetadata: "Adding metadata",
	Metadata: "Adding metadata",
	EmbedSubtitle: "Embedding subtitles",
	FFmpegEmbedSubtitle: "Embedding subtitles",
	MoveFiles: "Moving files",
	MoveFilesAfterDownload: "Moving files",
	FFmpegSubtitlesConvertor: "Converting subtitles",
	FFmpegThumbnailsConvertor: "Converting thumbnail",
};

export function parseLine(raw: string): OutputEvent {
	const line = raw.replace(/\r$/, "");
	if (line.startsWith(PROGRESS_MARK)) {
		const f = line.slice(PROGRESS_MARK.length).split("|");
		const downloaded = num(f[1]);
		const total = num(f[2]) ?? num(f[3]);
		return {
			type: "progress",
			status: f[0] ?? "",
			downloaded,
			total,
			speed: num(f[4]),
			eta: num(f[5]),
			fragIndex: num(f[6]),
			fragCount: num(f[7]),
			percent: downloaded !== null && total ? Math.min(100, (downloaded / total) * 100) : null,
		};
	}
	if (line.startsWith(PP_MARK)) {
		const f = line.slice(PP_MARK.length).split("|");
		return { type: "pp", status: f[0] ?? "", name: f[1] ?? "" };
	}
	if (line.startsWith(FILE_MARK)) return { type: "file", path: line.slice(FILE_MARK.length).trim() };
	if (line.startsWith(FORMAT_MARK)) return { type: "format", formatId: line.slice(FORMAT_MARK.length).trim() };
	if (/^ERROR:/.test(line)) return { type: "error", text: line.replace(/^ERROR:\s*/, "") };
	if (/^WARNING:/.test(line)) return { type: "warning", text: line.replace(/^WARNING:\s*/, "") };

	// Human-readable fallback.
	const dl = line.match(
		/^\[download\]\s+([\d.]+)%\s+of\s+(~?\s*[\d.]+\s*[KMGT]?i?B|Unknown total size)(?:\s+at\s+(\S+(?:\s*[KMGT]?i?B\/s)?|Unknown speed))?(?:\s+ETA\s+(\S+))?(?:\s+\(frag\s+(\d+)\/(\d+)\))?/,
	);
	if (dl) {
		const total = parseSize(dl[2]);
		const percent = Number(dl[1]);
		const speedStr = dl[3]?.replace(/\/s$/, "");
		return {
			type: "progress",
			status: percent >= 100 ? "finished" : "downloading",
			downloaded: total !== null ? Math.round((total * percent) / 100) : null,
			total,
			speed: speedStr ? parseSize(speedStr) : null,
			eta: dl[4] ? parseEta(dl[4]) : null,
			fragIndex: dl[5] ? Number(dl[5]) : null,
			fragCount: dl[6] ? Number(dl[6]) : null,
			percent,
		};
	}
	if (/^\[download\] Destination:/.test(line)) return { type: "stage", state: "downloading", text: "Downloading" };
	for (const [re, state, text] of PP_STAGES) if (re.test(line)) return { type: "stage", state, text };
	return { type: "other", text: line };
}

/** Accumulates events into the job's progress and state. */
export class ProgressTracker {
	progress: JobProgress = emptyProgress();
	state: JobState = "downloading";
	files: string[] = [];
	errors: string[] = [];
	warnings: string[] = [];
	private lastDownloaded = 0;
	private formatsSeen = 0;

	apply(ev: OutputEvent): boolean {
		const p = this.progress;
		switch (ev.type) {
			case "progress": {
				if (ev.downloaded !== null && ev.downloaded < this.lastDownloaded * 0.5 && p.part < p.parts) p.part++;
				this.lastDownloaded = ev.downloaded ?? this.lastDownloaded;
				this.state = "downloading";
				p.percent = ev.percent;
				p.downloadedBytes = ev.downloaded;
				p.totalBytes = ev.total;
				p.speed = ev.speed;
				p.eta = ev.eta;
				p.fragmentIndex = ev.fragIndex;
				p.fragmentCount = ev.fragCount;
				p.stage = p.parts > 1 ? `Downloading ${p.part === 1 ? "video" : "audio"} (${p.part} of ${p.parts})` : "Downloading";
				return true;
			}
			case "format": {
				const parts = countFormatParts(ev.formatId);
				this.formatsSeen++;
				if (this.formatsSeen === 1) {
					p.parts = parts;
					p.part = 1;
				}
				this.lastDownloaded = 0;
				return true;
			}
			case "file":
				if (ev.path && !this.files.includes(ev.path)) this.files.push(ev.path);
				return false;
			case "stage":
				this.state = ev.state;
				p.stage = ev.text;
				if (ev.state !== "downloading") {
					p.speed = null;
					p.eta = null;
				}
				return true;
			case "pp": {
				if (ev.status !== "started" && ev.status !== "processing") return false;
				const label = PP_NAMES[ev.name] ?? `Post-processing (${ev.name})`;
				this.state = /Merger/.test(ev.name) ? "merging" : "postprocessing";
				p.stage = label;
				p.speed = null;
				p.eta = null;
				return true;
			}
			case "error":
				this.errors.push(ev.text);
				return false;
			case "warning":
				if (!this.warnings.includes(ev.text)) this.warnings.push(ev.text);
				return false;
			default:
				return false;
		}
	}

	/** Overall percent across parts (video + audio counted as halves). */
	overallPercent(): number | null {
		const p = this.progress;
		if (p.percent === null) return null;
		return ((p.part - 1) * 100 + p.percent) / Math.max(1, p.parts);
	}
}
